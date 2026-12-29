"""ML ワークフローの設定を読み、実際の認証情報や外部接続なしで検証する。"""
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml

from ml_owner import get_client


def load_workflow(name):
    path = Path(__file__).resolve().parents[1] / ".github" / "workflows" / name
    # on や false を暗黙変換せず、GitHub Actions の式も文字列のまま扱う。
    return yaml.load(path.read_text(encoding="utf-8"), Loader=yaml.BaseLoader)


@pytest.mark.parametrize("filename, job_id, cron, db_steps", [
    ("ml-daily.yml", "predict", "0 18 * * *", ["Run enrich", "Run predict"]),
    ("ml-backtest.yml", "backtest", "0 19 * * 5",
     ["Run forecast backtest (daily)", "Run forecast backtest (sma7)"]),
])
def test_only_database_steps_receive_credentials(filename, job_id, cron, db_steps, monkeypatch):
    workflow = load_workflow(filename)
    assert workflow["on"]["schedule"] == [{"cron": cron}]
    assert "workflow_dispatch" in workflow["on"]
    assert workflow["permissions"] == {"contents": "read"}
    assert "env" not in workflow
    assert "permissions" not in workflow["jobs"][job_id]

    fake = {
        "${{ secrets.SUPABASE_URL }}": "https://example.invalid",
        "${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}": "synthetic",
    }
    client = SimpleNamespace(create_client=lambda url, key: (url, key))
    monkeypatch.setitem(sys.modules, "supabase", client)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    connected = []
    for name, job in workflow["jobs"].items():
        assert "env" not in job
        for step in job["steps"]:
            if step.get("uses", "").startswith("actions/checkout@"):
                assert step["with"]["persist-credentials"] == "false"
            if name == job_id and step.get("name") in db_steps:
                connected.append(step["name"])
                env = step.pop("env")
                assert set(env) == {"SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"}
                with monkeypatch.context() as scope:
                    for key, expression in env.items():
                        scope.setenv(key, fake[expression])
                    assert get_client() == ("https://example.invalid", "synthetic")
    assert connected == db_steps
    # 接続ステップの env 以外には、通知スクリプトを含めて参照を残さない。
    assert "secrets." not in str(workflow)
    assert "SUPABASE_" not in str(workflow)


def test_only_failure_notification_can_create_issues():
    jobs = load_workflow("ml-daily.yml")["jobs"]
    notify = jobs["notify-failure"]
    assert notify["needs"] == "predict"
    assert notify["if"] == "failure()"
    assert notify["permissions"] == {"issues": "write"}
    step, = notify["steps"]
    assert step["uses"].startswith("actions/github-script@")
    assert "github.rest.issues.create" in step["with"]["script"]
