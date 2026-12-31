"""Point-in-time season and plan. The UI reuses its existing plan builder."""
from copy import deepcopy
from dataclasses import dataclass
from datetime import date, datetime
import hashlib
import json

from ml_owner import fetch_owner_daily_logs
from weekly import VERSION
from weekly_inputs import Calendar, calendar

PLAN_KEYS = ("id", "name", "phase", "start_date", "end_date", "start_weight", "target_date",
             "target_weight", "monthly_plan_start_date", "monthly_plan_start_month",
             "monthly_plan_start_weight", "monthly_plan_overrides", "updated_at")


def version(*parts) -> str:
    encoded = json.dumps(parts, sort_keys=True, allow_nan=False, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode()).hexdigest()


def membership(seasons: list[dict], day: date) -> dict:
    matching = [s for s in seasons if s["start_date"] <= str(day)
                and (not s.get("end_date") or str(day) <= s["end_date"])]
    if len(matching) != 1:
        return {"kind": "unassigned" if not matching else "ambiguous", "stage": "unknown"}
    season = matching[0]
    start = date.fromisoformat(season["start_date"])
    days = (day - start).days
    previous = [s for s in seasons if s.get("end_date") and s["end_date"] < str(start)]
    switched = bool(previous)
    return {"kind": "matched", "season": {k: deepcopy(season.get(k)) for k in PLAN_KEYS},
            "elapsed": days, "switched": switched,
            "stage": "transition" if switched and days < 14 else "normal"}


@dataclass(frozen=True)
class Snapshot:
    owner: str
    cutoff: datetime
    data: Calendar
    seasons: list[dict]
    context: dict
    input_version: str


def snapshot(owner: str, cutoff: datetime, logs: list[dict], seasons: list[dict]) -> Snapshot:
    data = calendar(logs, owner, cutoff)
    known = []
    for row in seasons:
        if row["user_id"] != owner:
            raise ValueError("season owner mismatch")
        if row["start_date"] > str(data.day):
            continue
        if datetime.fromisoformat(row["updated_at"]) > cutoff:
            raise ValueError("season changed after cutoff")
        known.append({k: deepcopy(row.get(k)) for k in PLAN_KEYS})
    context = membership(known, data.day)
    context.update(plan_version=version("monthly-v1", context.get("season")),
                   recent_days=len(data.recent), gap=data.gap)
    key = version(VERSION, cutoff, list(data.weights.items()), list(data.events.items()), context)
    return Snapshot(owner, cutoff, data, known, context, key)


def read_snapshot(client, owner: str, cutoff: datetime) -> Snapshot:
    rows = fetch_owner_daily_logs(client, owner,
                                  "user_id,log_date,weight,is_cheat_day,is_travel_day,updated_at")
    result = (client.table("seasons").select("user_id," + ",".join(PLAN_KEYS), count="exact")
              .eq("user_id", owner).order("start_date").execute())
    if result.data is None or len(result.data) != result.count:
        raise ValueError("incomplete seasons")
    return snapshot(owner, cutoff, rows, result.data)
