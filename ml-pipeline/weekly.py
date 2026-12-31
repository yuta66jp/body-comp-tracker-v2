"""Weekly forecasts use the job's JST calendar day, even when observations lag."""
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
from typing import Literal

JST = timezone(timedelta(hours=9))
DEFINITION = json.loads(Path(__file__).with_name("weekly.json").read_text(encoding="utf-8"))
VERSION = DEFINITION["version"]
HORIZONS = tuple(DEFINITION["horizons"])
Role = Literal["primary", "candidate", "baseline"]
Status = Literal["ready", "held", "failed", "ineligible"]


def forecast_day(cutoff: datetime) -> date:
    if cutoff.tzinfo is None:
        raise ValueError("missing time zone")
    return cutoff.astimezone(JST).date()


def target_week(origin: date, horizon: int) -> tuple[date, date]:
    if horizon not in HORIZONS:
        raise ValueError("unsupported weekly horizon")
    end = origin + timedelta(days=horizon)
    return end - timedelta(days=6), end


def representative(origin: date) -> bool:
    return origin.isoweekday() == DEFINITION["representativeIsoDay"]
