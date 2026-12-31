"""Build the complete set before one atomic write. No UPDATEs to served history."""
from datetime import date

from ml_owner import require_ml_owner
from weekly import DEFINITION, HORIZONS, VERSION, representative, target_week
from weekly_context import Snapshot
from weekly_kalman import KALMAN, kalman
from weekly_models import Estimate, THETA, comparisons, primary, theta, trends


def attempts(snap: Snapshot, daily: list[tuple[date, float]], daily_version: str,
             trained: date | None, *, publish: bool) -> list[dict]:
    data = snap.data
    ks = kalman(data) if not data.hold else {}
    t = theta(data) if not data.hold else Estimate()
    result = []
    for h in HORIZONS:
        k = Estimate(ks.get(h))
        main = primary(data, h, k, t)
        models = {DEFINITION["primary"][str(h)]: main,
                  **comparisons(data, h, k, t, daily, daily_version),
                  **trends(data, h, k, snap.context["stage"])}
        start, end = target_week(data.day, h)
        mode = "served" if main["status"] == "ready" else "attempt"
        result.append(dict(
            user_id=snap.owner, origin=str(data.day), horizon=h, cutoff=snap.cutoff.isoformat(),
            input_version=snap.input_version, observed_until=str(data.last) if data.last else None,
            trained_until=str(trained) if trained else None, representative=representative(data.day),
            week_start=str(start), week_end=str(end), definition=VERSION, models=models,
            context={**snap.context, "kalman": KALMAN, "theta": THETA, "statsmodels": "0.14.6"},
            mode=mode if publish else "preview"))
    return result


def save_attempts(client, snap: Snapshot, rows: list[dict]) -> None:
    if sorted(r["horizon"] for r in rows) != list(HORIZONS) or any(
        r["user_id"] != snap.owner or r["input_version"] != snap.input_version for r in rows
    ):
        raise ValueError("inconsistent weekly attempts")
    require_ml_owner(client, expected=snap.owner)
    client.rpc("append_forecast_weeks", {"batch": rows}).execute()
