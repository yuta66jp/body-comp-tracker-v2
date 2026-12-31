"""Weekly components. Optional models are imported only for a forecast."""
from dataclasses import dataclass
from datetime import date
from math import isfinite
from statistics import fmean, median

from weekly import Role, VERSION, target_week
from weekly_inputs import Calendar, DAY

THETA = {"period": 7, "deseasonalize": True, "use_test": True, "method": "additive"}


@dataclass(frozen=True)
class Estimate:
    value: float | None = None
    reason: str | None = None


def carry_forward(data: Calendar) -> list[float]:
    if not data.weights:
        return []
    day = min(data.weights)
    result = []
    value = data.weights[day]
    while day <= data.day:
        value = data.weights.get(day, value)
        result.append(value)
        day += DAY
    return result


def full_week(values) -> Estimate:
    points = list(values)
    if len(points) != 7:
        return Estimate(reason="incomplete")
    if not all(isinstance(v, (int, float)) and isfinite(v) and 0 < v <= 10000 for v in points):
        return Estimate(reason="invalid")
    return Estimate(fmean(points))


def theta(data: Calendar) -> Estimate:
    series = carry_forward(data)
    if len(series) < 2 * THETA["period"]:
        return Estimate(reason="short_history")
    # A perfectly repeating week has a constant deseasonalized level. Solve
    # it directly: statsmodels 0.14.6 can omit the intercept in this case.
    if series[:-7] == series[7:]:
        return full_week(series[-7:])
    try:
        import numpy as np
        from statsmodels.tsa.forecasting.theta import ThetaModel

        fitted = ThetaModel(np.asarray(series), **THETA).fit()
        return full_week(fitted.forecast(7))
    except Exception:
        return Estimate(reason="theta_failed")

def switch_reason(data: Calendar) -> str:
    if data.gap is not None and data.gap >= 2:
        return "gap"
    if len(data.weights) < 8:
        return "unknown"
    if any(data.last - days * DAY in data.events for days in (1, 2, 3)):
        return "event"
    past = list(data.weights.values())[-8:-1]
    center = median(past)
    mad = median(abs(y - center) for y in past)
    if abs(data.weights[data.last] - center) > max(1.5, 3 * 1.4826 * mad):
        return "jump"
    return "normal"


def blend(role: Role, parts: dict[str, tuple[float, Estimate]], *, branch="normal",
          hold: str | None = None, eligible=True) -> dict:
    config = {"weights": {k: w for k, (w, _) in parts.items()}, "branch": branch}
    row = dict(role=role, version=VERSION, config=config)
    if not eligible:
        return dict(row, status="ineligible", reason=branch)
    if hold:
        return dict(row, status="held", reason=hold)
    for name, (_, part) in parts.items():
        if part.reason or part.value is None:
            reason = part.reason or "unavailable"
            status = "held" if reason == "short_history" else "failed"
            return dict(row, status=status, reason=f"{name}:{reason}")
        if not isfinite(part.value) or not 0 < part.value <= 10000:
            return dict(row, status="failed", reason=f"{name}:invalid")
    return dict(row, status="ready", value=sum(w * part.value for w, part in parts.values()))


def primary(data: Calendar, h: int, k: Estimate, t: Estimate) -> dict:
    branch = switch_reason(data) if h == 7 else "normal"
    other = ("theta", t) if h == 7 and branch not in ("gap", "jump") else ("mean", Estimate(data.mean))
    return blend("primary", {"kalman": (.5, k), other[0]: (.5, other[1])},
                 branch=branch, hold=data.hold)

def daily_average(data: Calendar, h: int, daily: list[tuple[date, float]]) -> Estimate:
    start, end = target_week(data.day, h)
    selected = [(d, y) for d, y in daily if start <= d <= end]
    if len({d for d, _ in selected}) < len(selected):
        return Estimate(reason="duplicate_date")
    return full_week(y for _, y in selected)


def comparisons(data: Calendar, h: int, k: Estimate, t: Estimate,
                daily: list[tuple[date, float]], daily_version: str) -> dict:
    np = daily_average(data, h, daily) if daily else Estimate(reason="unavailable")
    rows = {"np": blend("candidate", {"np": (1, np)}, hold=data.hold),
            "mean": blend("baseline", {"mean": (1, Estimate(data.mean))}, hold=data.hold)}
    if h == 7:
        rows["hybrid"] = blend("candidate", {
            "theta": (.375, t), "kalman": (.375, k), "np": (.25, np)
        }, hold=data.hold)
    for row in rows.values():
        if "np" in row["config"]["weights"]:
            row["config"]["daily_version"] = daily_version
    return rows

def trend(data: Calendar, h: int, method: str) -> Estimate:
    values = carry_forward(data)
    if len(data.weights) < 14:
        return Estimate(reason="short_history")
    if min(values) == max(values):
        return full_week(values[-7:])
    try:
        if method == "holt":
            from statsmodels.tsa.holtwinters import Holt

            fit = Holt(values, damped_trend=True, initialization_method="estimated").fit()
            converged = fit.mle_retvals.success
        else:
            from statsmodels.tsa.statespace.structural import UnobservedComponents

            fit = UnobservedComponents(values, level="local linear trend").fit(disp=False)
            converged = fit.mle_retvals["converged"]
        if not converged:
            return Estimate(reason="not_converged")
        return full_week(fit.forecast(h)[-7:])
    except Exception:
        return Estimate(reason="fit_failed")


def trends(data: Calendar, h: int, k: Estimate, phase: str) -> dict:
    if h not in (14, 30):
        return {}
    rows = {}
    for name in (["holt"] if h == 14 else ["holt", "local"]):
        eligible = h == 30 or phase == "normal"
        estimate = trend(data, h, name) if eligible and not data.hold else Estimate()
        row = blend("candidate", {"kalman": (.5, k), name: (.5, estimate)},
                    branch=phase, eligible=eligible, hold=data.hold)
        row["config"].update(start=str(min(data.weights)) if data.weights else None,
                             end=str(data.day), fill="forward", damped=name == "holt",
                             statsmodels="0.14.6")
        rows["k_" + name] = row
    return rows
