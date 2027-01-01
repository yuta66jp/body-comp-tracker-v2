import { inGoalBand } from "./calcReadiness";
import type { Season } from "@/lib/domain/season";

export type SeasonMetric = "weight" | "change" | "left";

export interface SeasonMetrics {
  weight: number | null;
  change: number | null;
  left: number | null;
  goalStatus: "remaining" | "reached" | "exceeded" | "unknown";
}

/** 3指標とも差の向きは基準−相手。欠測を0として比較しない。 */
export function metricDifference(base: number | null, peer: number | null): number | null {
  if (base === null || peer === null || !Number.isFinite(base) || !Number.isFinite(peer)) return null;
  return base - peer;
}

// 減算の誤差で 70.05 - 70 が表示上 0.0 にならないようにする。
function tenths(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value) * 10 + 1e-9);
}

/** 単位は列見出しなどで補う。符号の要否に関係なくゼロは 0.0。 */
export function formatMetric(value: number | null, signed = false): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const rounded = tenths(value);
  const prefix = rounded < 0 ? "−" : signed && rounded > 0 ? "+" : "";
  return prefix + (Math.abs(rounded) / 10).toFixed(1);
}

/** left は正なら残り、負なら目標を超えた距離。終了時の実測判定とは別に扱う。 */
export function seasonMetrics(
  season: Pick<Season, "phase" | "startWeight" | "targetWeight">,
  avgWeight: number | null
): SeasonMetrics {
  const weight = avgWeight !== null && Number.isFinite(avgWeight) ? avgWeight : null;
  const change = metricDifference(weight, season.startWeight);
  const left = season.phase === "Cut"
    ? metricDifference(weight, season.targetWeight)
    : metricDifference(season.targetWeight, weight);
  const goalStatus = left === null ? "unknown"
    : (season.phase === "Cut" ? inGoalBand(left) : tenths(left) === 0) ? "reached"
    : left > 0 ? "remaining" : "exceeded";
  return { weight, change, left, goalStatus };
}
