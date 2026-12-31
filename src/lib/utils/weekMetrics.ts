import type { Week, WeekModel } from "@/lib/queries/weeklyForecasts";
import type { Horizon } from "./weeklyForecast";
import { targetWeek } from "./weeklyForecast";

export type Stage = "all" | "normal" | "transition";
export type Evaluated = { week: Week; prediction: number; actual: number; error: number };

export function stageOf(w: Week) {
  const phase = w.score?.phase;
  if (phase?.transition || phase?.crosses) return "transition";
  if (!phase?.season_id || phase.unknown) return "unknown";
  return "normal";
}

export function weekStatus(w: Week) {
  if (w.mode !== "served") return w.primary.status === "failed" ? "算出失敗" : "提供保留";
  if (w.score?.status === "insufficient") return "記録不足";
  return w.score?.status === "scored" ? "評価済み" : "結果待ち";
}

export function evaluate(w: Week, m: WeekModel = w.primary): Evaluated | null {
  const actual = w.score?.actual;
  if (w.mode !== "served" || m.status !== "ready" || m.value == null ||
      w.score?.status !== "scored" || w.score.valid_days !== 7 || actual == null) return null;
  return { week: w, prediction: m.value, actual, error: m.value - actual };
}

export function accuracy(values: Evaluated[]) {
  const count = values.length;
  const mae = count ? values.reduce((s, v) => s + Math.abs(v.error), 0) / count : null;
  const bias = count ? values.reduce((s, v) => s + v.error, 0) / count : null;
  return { count, mae, bias };
}

export function historyFor(rows: Week[], h: Horizon, seasonId: number | null) {
  return rows.filter(w => w.horizon === h && (seasonId == null || w.score?.phase.season_id === seasonId));
}

export function representatives(rows: Week[], h: Horizon, seasonId: number | null) {
  const unique = new Map<string, Week>();
  for (const w of historyFor(rows, h, seasonId)) {
    const dates = targetWeek(w.origin, h);
    if (!dates?.representative || !w.representative || dates.start !== w.week_start || dates.end !== w.week_end) continue;
    const prior = unique.get(w.origin);
    if (!prior || (prior.mode !== "served" && w.mode === "served") ||
        (prior.id === w.id && (w.score?.revision ?? 0) > (prior.score?.revision ?? 0))) unique.set(w.origin, w);
  }
  return [...unique.values()].sort((a, b) => b.origin.localeCompare(a.origin));
}

export function performanceFor(rows: Week[], h: Horizon, seasonId: number | null) {
  const weeks = representatives(rows, h, seasonId)
    .map(w => evaluate(w)).filter((x): x is Evaluated => x != null);
  return { ...accuracy(weeks), latest: weeks[0]?.week ?? null, weeks };
}

export function kg(value: number | null, signed = false) {
  if (value == null || !Number.isFinite(value)) return "—";
  const digits = Math.abs(value).toFixed(2);
  if (digits === "0.00") return digits;
  return (value < 0 ? "−" : signed ? "＋" : "") + digits;
}
