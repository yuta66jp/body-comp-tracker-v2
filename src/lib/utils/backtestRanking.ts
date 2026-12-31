import type { ForecastBacktestMetric as Metric } from "@/lib/supabase/types";

const labels = new Map(Object.entries({
  NeuralProphet: "NeuralProphet", MovingAverage7d: "MA 7d", LinearTrend30d: "Linear Trend 30d",
  EWLinearTrend: "EW Linear Trend", Naive: "Naive",
}));
export function backtestLabel(key: string) {
  return labels.get(key) ?? key;
}

export function measured(m: Metric): m is Metric & { mae: number } {
  return m.n_predictions > 0 && m.mae != null && Number.isFinite(m.mae) && m.mae >= 0;
}

export function rankMetrics(metrics: Metric[], targets: Record<string, string[] | null>) {
  const valid = metrics.filter(measured);
  const first = valid[0];
  const dates = first && targets[first.id];
  const reason = !first ? "評価できる記録がありません" : valid.length === 1 ? "比較対象が1件です"
    : !dates?.length || !valid.every(m =>
      m.run_id === first.run_id && m.horizon_days === first.horizon_days &&
      m.eval_policy === first.eval_policy && targets[m.id]?.length === m.n_predictions &&
      targets[m.id]?.join() === dates.join()) ? "同じ対象日・条件での比較を確認できません" : null;
  const minimum = reason ? null : Math.min(...valid.map(m => m.mae));
  const rows = metrics.slice();
  if (!reason) rows.sort((a, b) => (measured(a) ? a.mae : Infinity) - (measured(b) ? b.mae : Infinity));
  return { rows, reason, minimum, tied: valid.filter(m => m.mae === minimum).length > 1 };
}
