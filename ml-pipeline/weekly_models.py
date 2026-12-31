"""Weekly components. Optional models are imported only for a forecast."""
from dataclasses import dataclass
from math import isfinite
from statistics import fmean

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
    if not all(isfinite(v) and 0 < v <= 10000 for v in points):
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
