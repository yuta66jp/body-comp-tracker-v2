"""ML ワークフローを実際の認証情報や外部接続なしで検証する。"""
import json
import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml

from ml_owner import get_client
from prepare_backtest_args import build_args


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


_PERIOD = {
    "enable_manual_event_period": "true",
    "start_date": "2028-02-29",
    "end_date": "2028-03-01",
}
_MEMO = "大会 前日 18:30 / '遠征' * (予定) --horizons"


@pytest.mark.parametrize("event, inputs, expected", [
    ("schedule", {}, []),
    ("workflow_dispatch", {}, ["--horizons", "7", "14", "30"]),
    ("workflow_dispatch", {"horizons": "7, 14,30,60,90", "recovery_days": "0"},
     ["--horizons", "7", "14", "30", "60", "90", "--recovery-days", "0"]),
    ("workflow_dispatch", _PERIOD,
     ["--horizons", "7", "14", "30", "--event-periods", "2028-02-29:2028-03-01"]),
    ("workflow_dispatch", dict(_PERIOD, reason=_MEMO, horizons="14", recovery_days="3"),
     ["--horizons", "14", "--recovery-days", "3", "--event-periods", "2028-02-29:2028-03-01:" + _MEMO]),
])
def test_backtest_step_arguments(tmp_path, event, inputs, expected):
    from backtest import parse_event_period

    workflow = load_workflow("ml-backtest.yml")
    defaults = workflow["on"]["workflow_dispatch"]["inputs"]
    payload = {key: field["default"] for key, field in defaults.items()}
    event_file = tmp_path / "event.json"
    event_file.write_text(json.dumps({"inputs": {**payload, **inputs}}), encoding="utf-8")
    env = {
        "GITHUB_EVENT_NAME": event, "GITHUB_EVENT_PATH": str(event_file),
        "RUNNER_TEMP": str(tmp_path), "PATH": str(Path(sys.executable).parent) + os.pathsep + os.defpath,
    }

    # 実際のステップを一時ディレクトリで実行し、バックテストは引数を返すだけにする。
    folder = tmp_path / "ml-pipeline"
    folder.mkdir()
    script = Path(__file__).with_name("prepare_backtest_args.py")
    (folder / script.name).write_bytes(script.read_bytes())
    (folder / "backtest.py").write_text("import json, sys\nprint(json.dumps(sys.argv[1:]))\n")
    steps = workflow["jobs"]["backtest"]["steps"]
    commands = {step["name"]: step["run"] for step in steps if "run" in step}
    assert next(iter(commands)) == "Prepare backtest arguments"

    def run(name):
        command = commands[name]
        assert "${{" not in command
        result = subprocess.run(
            ["bash", "-eo", "pipefail", "-c", command], cwd=tmp_path, env=env,
            capture_output=True, text=True, check=True,
        )
        assert not result.stderr
        return result.stdout

    assert run("Prepare backtest arguments") == ""
    daily = json.loads(run("Run forecast backtest (daily)"))
    assert daily == expected
    assert json.loads(run("Run forecast backtest (sma7)")) == ["--series-type", "sma7", *expected]
    if "--event-periods" in daily:
        assert parse_event_period(daily[-1]).reason == inputs.get("reason", "")


@pytest.mark.parametrize("inputs", [
    {"horizons": "7,,14"}, {"horizons": "0"}, {"horizons": "7,07"},
    {"horizons": "-7"}, {"horizons": "7 --np-epochs 1"}, {"horizons": "9999999999"},
    {"recovery_days": "-1"}, {"recovery_days": "1.5"},
    {"enable_manual_event_period": "yes"}, {"enable_manual_event_period": "true"},
    {"start_date": "2028-03-01"}, {"reason": _MEMO},
    dict(_PERIOD, end_date=""), dict(_PERIOD, start_date="2027-02-29"),
    dict(_PERIOD, start_date="20280229"), dict(_PERIOD, end_date="2028-02-28"),
    dict(_PERIOD, end_date="9999-12-31"),
    dict(_PERIOD, reason=_MEMO + "\n2行目"), dict(_PERIOD, reason="\0"),
])
def test_invalid_inputs_fail_without_echoing_values(inputs):
    with pytest.raises(ValueError) as error:
        build_args(inputs)
    assert _MEMO not in str(error.value)
    assert "2027-02-29" not in str(error.value)
