import { backtestLabel, rankMetrics } from "./backtestRanking";
import type { ForecastBacktestMetric } from "@/lib/supabase/types";

function metric(id: string, mae: number, n = 1) {
  return { id, model_name: id, mae, n_predictions: n, run_id: "run", horizon_days: 7, eval_policy: "all_days" } as ForecastBacktestMetric;
}

test("未知のモデルと同率、評価なし、未照合の対象日", () => {
  const rows = [metric("Naive", 2), metric("extra", 0), metric("invalid", NaN), metric("zero", 0, 0)];
  const targets = { Naive: ["2030-01-01"], extra: ["2030-01-01"] };
  expect(backtestLabel(rankMetrics(rows, targets).rows[0]!.model_name)).toBe("extra");
  expect(rankMetrics(rows, targets).minimum).toBe(0);
  expect(rankMetrics(rows.slice(1), targets).minimum).toBeNull();
  expect(rankMetrics(rows.slice(2), targets).minimum).toBeNull();
  expect(rankMetrics(rows, { ...targets, Naive: ["2030-01-02"] }).minimum).toBeNull();
  expect(rankMetrics([metric("Naive", 0), metric("extra", 0)], targets).tied).toBe(true);
  expect(rankMetrics([{ ...rows[0]!, run_id: "previous" }, rows[1]!], targets).minimum).toBeNull();
});
