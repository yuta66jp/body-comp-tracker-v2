"""Damped daily trend with bounded updates and transient event effects."""
from dataclasses import dataclass
from datetime import date
from math import sqrt
from statistics import fmean

from weekly import HORIZONS
from weekly_inputs import Calendar, DAY

KALMAN = {"version": "k1", "decay": .96, "level_sd": .14, "slope_sd": .012,
          "noise": .50, "clip": 2.5, "multipliers": [9, 5, 2]}


@dataclass(frozen=True)
class State:
    level: float
    slope: float = 0
    variance: float = .25
    covariance: float = 0
    trend_variance: float = .0025

    def step(self, value: float | None, multiplier: int = 1) -> "State":
        decay = KALMAN["decay"]
        slope = decay * self.slope
        level = self.level + slope
        # Propagate F P F' + Q before adding observation noise.
        trend = decay ** 2 * self.trend_variance
        cross = decay * self.covariance + trend
        var = self.variance + 2 * decay * self.covariance + trend + KALMAN["level_sd"] ** 2
        trend += KALMAN["slope_sd"] ** 2
        if value is None:
            return State(level, slope, var, cross, trend)
        noise = KALMAN["noise"] ** 2
        limit = KALMAN["clip"] * sqrt(var + noise)
        error = max(-limit, min(limit, value - level))
        gain = var / (var + noise * multiplier)
        drift = cross / (var + noise * multiplier)
        return State(level + gain * error, slope + drift * error, var * (1 - gain),
                     cross * (1 - gain), trend - drift * cross)


def event_noise(data: Calendar, day: date) -> int:
    for days, multiplier in enumerate(KALMAN["multipliers"], 1):
        if day - days * DAY in data.events:
            return multiplier
    return 1


def kalman(data: Calendar) -> dict[int, float]:
    if not data.weights:
        return {}
    day = min(data.weights)
    state = State(data.weights[day])
    while day < data.day:
        day += DAY
        state = state.step(data.weights.get(day), event_noise(data, day))
    levels = []
    for _ in range(max(HORIZONS)):
        state = state.step(None)
        levels.append(state.level)
    return {h: fmean(levels[h-7:h]) for h in HORIZONS}
