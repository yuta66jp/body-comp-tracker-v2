"""必須チェックの判定を一時リポジトリと架空のジョブ結果で検証する。"""
import os
import subprocess
from pathlib import Path

import pytest
import yaml


def workflow(name):
    path = Path(__file__).resolve().parents[1] / "workflows" / name
    return yaml.load(path.read_text(encoding="utf-8"), Loader=yaml.BaseLoader)


AUDIT = workflow("dependency-audit.yml")
E2E = workflow("e2e.yml")
JOBS = AUDIT["jobs"]
SCOPE = JOBS["audit-scope"]["steps"][-1]
GATE = JOBS["dependency-audit-required"]
ISOLATED = E2E["jobs"]["isolated-tests-required"]


def run(directory, *args, **variables):
    env = {"PATH": os.environ["PATH"], "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}
    return subprocess.run(args, cwd=directory, env={**env, **variables}, capture_output=True, text=True)


def git(directory, *args):
    result = run(directory, "git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", *args)
    result.check_returncode()
    return result.stdout.strip()


def commit(directory):
    git(directory, "add", "--all")
    git(directory, "commit", "--allow-empty", "-qm", "fixture")
    return git(directory, "rev-parse", "HEAD")


def scope(directory, event="pull_request", base="", head=""):
    output = directory / "output"
    result = run(directory, "bash", "-eo", "pipefail", "-c", SCOPE["run"],
                 GITHUB_EVENT_NAME=event, BASE_SHA=base, HEAD_SHA=head, GITHUB_OUTPUT=str(output))
    assert result.returncode == 0
    return output.read_text().strip()


def test_required_jobs_are_always_evaluated():
    for config in (AUDIT, E2E):
        assert config["on"]["pull_request"] == {"branches": ["main"]}
    assert JOBS["audit-scope"]["outputs"]["required"] == "${{ steps.scope.outputs.required }}"
    assert SCOPE["id"] == "scope"
    assert SCOPE["env"] == {"BASE_SHA": "${{ github.event.pull_request.base.sha }}",
                            "HEAD_SHA": "${{ github.event.pull_request.head.sha }}"}
    assert JOBS["audit-scope"]["steps"][0]["with"]["fetch-depth"] == "0"
    for job in ("audit-tests", "audit"):
        assert JOBS[job]["needs"] == "audit-scope"
        assert JOBS[job]["if"] == "needs.audit-scope.outputs.required == 'true'"
        assert "continue-on-error" not in JOBS[job]
    assert sorted(JOBS["audit"]["strategy"]["matrix"]["target"]) == [
        "npm-all", "npm-production", "python-ml", "python-test",
    ]
    assert GATE["needs"] == ["audit-scope", "audit-tests", "audit"]
    assert GATE["steps"][0]["env"] == {
        "SCOPE": "${{ needs.audit-scope.result }}", "REQUIRED": "${{ needs.audit-scope.outputs.required }}",
        "TESTS": "${{ needs.audit-tests.result }}", "AUDIT": "${{ needs.audit.result }}",
    }
    assert ISOLATED["needs"] == "e2e-smoke"
    assert ISOLATED["steps"][0]["env"] == {"RESULT": "${{ needs.e2e-smoke.result }}"}
    assert "if" not in E2E["jobs"]["e2e-smoke"]
    for job in (GATE, ISOLATED):
        assert job["if"] == "always()"
        assert job["permissions"] == {}
        assert "if" not in job["steps"][0]


@pytest.mark.parametrize("path,required", [
    ("docs/guide.md", False), ("src/app/page.tsx", False), ("supabase/tests/example.sql", False),
    ("package.json", True), ("package-lock.json", True), ("ml-pipeline/requirements.txt", True),
    ("ml-pipeline/requirements-torch.txt", True), (".github/workflows/e2e.yml", True),
    (".github/scripts/dependency_audit.py", True),
])
def test_scope_uses_the_pr_diff(tmp_path, path, required):
    git(tmp_path, "init", "-q")
    base = commit(tmp_path)
    target = tmp_path / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text("fixture")
    head = commit(tmp_path)
    assert scope(tmp_path, base=base, head=head) == f"required={str(required).lower()}"


def test_scope_includes_renamed_source_after_many_other_changes(tmp_path):
    git(tmp_path, "init", "-q")
    manifest = tmp_path / "package.json"
    manifest.write_text("{}")
    base = commit(tmp_path)
    manifest.rename(tmp_path / "example.json")
    for i in range(301):
        (tmp_path / f"doc-{i}.md").touch()
    assert scope(tmp_path, base=base, head=commit(tmp_path)) == "required=true"


def test_scope_ignores_changes_only_on_base_branch(tmp_path):
    git(tmp_path, "init", "-q")
    common = commit(tmp_path)
    (tmp_path / "package.json").write_text("{}")
    base = commit(tmp_path)
    git(tmp_path, "checkout", "-qb", "topic", common)
    (tmp_path / "guide.md").write_text("fixture")
    assert scope(tmp_path, base=base, head=commit(tmp_path)) == "required=false"


@pytest.mark.parametrize("event", ["schedule", "workflow_dispatch"])
def test_non_pr_runs_always_audit(tmp_path, event):
    assert scope(tmp_path, event) == "required=true"


@pytest.mark.parametrize("base", ["", "0" * 40])
def test_missing_or_unavailable_diff_is_not_exempt(tmp_path, base):
    output = tmp_path / "output"
    result = run(tmp_path, "bash", "-eo", "pipefail", "-c", SCOPE["run"], GITHUB_EVENT_NAME="pull_request",
                 BASE_SHA=base, HEAD_SHA="1" * 40, GITHUB_OUTPUT=str(output))
    assert result.returncode != 0
    assert not output.exists()


@pytest.mark.parametrize("scope_result,required,tests,audit,ok", [
    ("success", "true", "success", "success", True),
    ("success", "false", "skipped", "skipped", True),
    ("success", "false", "skipped", "failure", False),
    ("success", "true", "skipped", "skipped", False),
    ("success", "", "skipped", "skipped", False),
    ("failure", "false", "skipped", "skipped", False),
    ("cancelled", "true", "success", "success", False),
    ("skipped", "", "skipped", "skipped", False),
    ("success", "true", "failure", "success", False),
    ("success", "true", "cancelled", "success", False),
    ("success", "true", "success", "failure", False),
    ("success", "true", "success", "cancelled", False),
    ("success", "true", "success", "skipped", False),
    ("success", "true", "success", "", False),
])
def test_audit_gate(tmp_path, scope_result, required, tests, audit, ok):
    result = run(tmp_path, "bash", "-eo", "pipefail", "-c", GATE["steps"][0]["run"],
                 SCOPE=scope_result, REQUIRED=required, TESTS=tests, AUDIT=audit)
    assert result.returncode == (0 if ok else 1)
    if ok and required == "false":
        assert "not required" in result.stdout


@pytest.mark.parametrize("status", ["success", "failure", "cancelled", "skipped", ""])
def test_isolated_gate(tmp_path, status):
    result = run(tmp_path, "bash", "-eo", "pipefail", "-c", ISOLATED["steps"][0]["run"], RESULT=status)
    assert result.returncode == (0 if status == "success" else 1)
