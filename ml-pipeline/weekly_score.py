"""Score frozen weekly means against seven distinct, unfilled calendar days."""
from datetime import date
from statistics import fmean

from ml_owner import require_ml_owner
from weekly import target_week
from weekly_context import Snapshot, version, membership
from weekly_inputs import DAY


def actual_phase(snap: Snapshot, origin: date, start: date, end: date) -> dict:
    known = min(snap.data.day, end)
    phase = membership(snap.seasons, start) if start <= known else {}
    season = phase.get("season") or {}
    previous = membership(snap.seasons, origin)
    crosses = False
    transition = False
    unknown = False
    day = origin
    while day <= known:
        current = membership(snap.seasons, day)
        if current["kind"] != "matched":
            unknown = True
        if current.get("switched") and current["elapsed"] == 0 and day > origin:
            crosses = True
        if day >= start and current["stage"] == "transition":
            transition = True
        day += DAY
    return dict(season_id=season.get("id"), name=season.get("name"), phase=season.get("phase"),
                origin_id=previous.get("season", {}).get("id"), crosses=crosses,
                transition=transition, unknown=unknown or end > known)


def errors(models: dict, actual: float | None) -> dict:
    if actual is None:
        return {}
    return {key: {"error": m["value"] - actual, "absolute": abs(m["value"] - actual)}
            for key, m in models.items() if m["status"] == "ready"}


def revision(snap: Snapshot, row: dict) -> dict | None:
    origin = date.fromisoformat(row["origin"])
    start, end = target_week(origin, row["horizon"])
    if (row["user_id"] != snap.owner or (str(start), str(end)) != (row["week_start"], row["week_end"])
            or row["mode"] != "served"):
        raise ValueError("invalid score target")
    days = [start + DAY * i for i in range(7)]
    values = [snap.data.weights.get(d) for d in days]
    missing = [str(d) for d, w in zip(days, values) if w is None]
    events = sorted({tag for d in days for tag in snap.data.events.get(d, ())})
    phase = actual_phase(snap, origin, start, end)
    status = "pending" if snap.data.day <= end else "insufficient" if missing else "scored"
    actual = fmean(values) if status == "scored" else None
    key = version(status, values, events, phase)
    last = row["forecast_week_scores"]
    if last and last[0]["actual_version"] == key:
        return None
    return dict(user_id=snap.owner, forecast_id=row["id"], actual_version=key,
                revision=last[0]["revision"] + 1 if last else 1, status=status,
                scored_at=snap.cutoff.isoformat(), week_start=str(start), week_end=str(end),
                valid_days=7-len(missing), missing=missing, actual=actual, events=events, phase=phase)


def score_history(client, snap: Snapshot) -> int:
    table = "forecast_week_scores"
    offset = changed = 0
    count = None
    while count is None or offset < count:
        page = (client.table("forecast_weeks")
                .select("id,user_id,origin,horizon,week_start,week_end,mode,"
                        "forecast_week_scores(revision,actual_version)", count="exact")
                .eq("user_id", snap.owner).eq("mode", "served").lte("origin", str(snap.data.day))
                .order("origin").order("horizon").order("revision", desc=True, foreign_table=table)
                .limit(1, foreign_table=table).range(offset, offset + 499).execute())
        if page.count is None or (count is not None and count != page.count) or (
                not page.data and offset != page.count):
            raise ValueError("incomplete score targets")
        count = page.count
        batch = [v for row in page.data if (v := revision(snap, row)) is not None]
        if batch:
            require_ml_owner(client, expected=snap.owner)
            client.table(table).insert(batch).execute()
        offset += len(page.data)
        changed += len(batch)
    return changed
