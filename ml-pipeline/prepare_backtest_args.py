"""GitHub Actions の手動入力を検証し、バックテスト両系列の共通引数を作る。"""
import json
import os
import re
from datetime import date
from pathlib import Path


def _days(value: str, field: str) -> int:
    # 日付として表現できない日数や、符号・小数などを受け付けない。
    if not re.fullmatch(r"[0-9]+", value):
        raise ValueError(f"{field} は整数で指定してください。")
    limit = (date.max - date.min).days
    value = value.lstrip("0") or "0"
    if len(value) > len(str(limit)) or int(value) > limit:
        raise ValueError(f"{field} が日付の範囲を超えています。")
    return int(value)


def _date(value: str, field: str) -> date:
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        raise ValueError(f"{field} は実在する日付を指定してください。") from None
    if parsed.isoformat() != value:
        raise ValueError(f"{field} は YYYY-MM-DD で指定してください。")
    return parsed


def build_args(inputs: dict) -> list[str]:
    def text(name: str) -> str:
        value = inputs.get(name, "")
        if not isinstance(value, str) or any(ord(c) < 32 for c in value):
            raise ValueError(f"{name} は1行の文字列で指定してください。")
        return value.strip()

    raw = text("horizons") or "7,14,30"
    horizons = [_days(item.strip(), "horizons") for item in raw.split(",")]
    if 0 in horizons or len(horizons) != len(set(horizons)):
        raise ValueError("horizons は重複のない正の整数を指定してください。")
    args = ["--horizons", *map(str, horizons)]

    recovery = _days(text("recovery_days") or "2", "recovery_days")
    if recovery != 2:
        args.extend(["--recovery-days", str(recovery)])

    enabled = inputs.get("enable_manual_event_period", "false")
    start, end, reason = text("start_date"), text("end_date"), text("reason")
    if enabled is False or enabled == "false":
        if start or end or reason:
            raise ValueError("日付やメモの指定には手動イベント期間を有効にしてください。")
        return args
    if enabled is not True and enabled != "true":
        raise ValueError("enable_manual_event_period は true または false を指定してください。")

    start_date, end_date = _date(start, "start_date"), _date(end, "end_date")
    if start_date > end_date:
        raise ValueError("終了日は開始日以降を指定してください。")
    # 除外日の列挙で終了日の翌日まで進む。長期イベントでは既定の5日間も必要。
    required = 5 if (end_date - start_date).days + 1 >= 5 else 1
    if (date.max - end_date).days < max(required, recovery):
        raise ValueError("終了日または回復期間が日付の範囲を超えています。")
    period = f"{start}:{end}"
    args.extend(["--event-periods", f"{period}:{reason}" if reason else period])
    return args


def main() -> None:
    event = os.environ["GITHUB_EVENT_NAME"]
    if event == "schedule":
        args = []  # 定期実行は backtest.py の既定値を使う。
    elif event == "workflow_dispatch":
        payload = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        if not isinstance(payload, dict) or not isinstance(payload.get("inputs"), dict):
            raise SystemExit("手動入力を読み取れません。")
        try:
            args = build_args(payload["inputs"])
        except ValueError as exc:
            raise SystemExit(str(exc)) from None
    else:
        raise SystemExit("未対応の実行イベントです。")

    # シェルに展開せず、空白や記号を含むメモも NUL 区切りで1引数として渡す。
    os.umask(0o077)
    with (Path(os.environ["RUNNER_TEMP"]) / "backtest-args").open("xb") as output:
        for arg in args:
            output.write(arg.encode("utf-8") + b"\0")


if __name__ == "__main__":
    main()
