"""A point-in-time calendar. Unobserved days are never training targets or actuals."""
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from math import isfinite
from statistics import fmean

from weekly import forecast_day

DAY = timedelta(days=1)


def weight(value) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if not isinstance(value, bool) and isfinite(number) and number > 0 else None


@dataclass(frozen=True)
class Calendar:
    day: date
    weights: dict[date, float]
    events: dict[date, tuple[str, ...]]

    @property
    def last(self) -> date | None:
        return max(self.weights, default=None)

    @property
    def gap(self) -> int | None:
        last = self.last
        return (self.day - last).days if last else None

    @property
    def recent(self) -> list[float]:
        return [v for d, v in self.weights.items() if (self.day - d).days < 7]

    @property
    def mean(self) -> float | None:
        values = self.recent
        return fmean(values) if values else None

    @property
    def hold(self) -> str | None:
        if self.last is None:
            return "no_weight"
        if self.gap >= 7:
            return "stale"
        if len(self.recent) < 4:
            return "too_few"
        return None


def calendar(rows: list[dict], owner: str, cutoff: datetime) -> Calendar:
    day = forecast_day(cutoff)
    weights, events, seen = {}, {}, set()
    for row in rows:
        if row["user_id"] != owner:
            raise ValueError("weekly owner mismatch")
        d = date.fromisoformat(row["log_date"])
        if d > day:
            continue
        if row.get("updated_at") and datetime.fromisoformat(row["updated_at"]) > cutoff:
            raise ValueError("record changed after cutoff")
        if d in seen:
            raise ValueError("duplicate weekly day")
        seen.add(d)
        value = weight(row.get("weight"))
        if value is not None:
            weights[d] = value
        tags = tuple(t for t in ("cheat", "travel") if row.get(f"is_{t}_day") is True)
        if tags:
            events[d] = tags
    return Calendar(day, dict(sorted(weights.items())), dict(sorted(events.items())))
