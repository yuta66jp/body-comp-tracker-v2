import type { Week, WeekModel } from "@/lib/queries/weeklyForecasts";
import { comparisonFor, reviewAgainst } from "./weekComparison";
import { performanceFor, stageOf, weekStatus, kg } from "./weekMetrics";
import { addDaysStr } from "./date";
import { targetWeek, type Horizon } from "./weeklyForecast";

function sample(offset: number, diff: number, h: Horizon = 7): Week {
  const origin = addDaysStr("2030-01-06", offset)!;
  const { start, end, representative } = targetWeek(origin, h)!;
  const primary: WeekModel = { role: "primary", status: "ready", version: "v1", config: {}, value: 70 + diff };
  const primaryId = h === 7 ? "theta_k" : "k_mean";
  const models = { [primaryId]: primary,
    mean: { ...primary, role: "baseline" as const, value: 70.5 },
    np: { ...primary, role: "candidate" as const, value: 70.1 } };
  return {
    id: origin, origin, context: {}, models, primaryId, primary,
    cutoff: origin, horizon: h, week_start: start, week_end: end, representative,
    observed_until: null, trained_until: null, input_version: "a", created_at: origin, definition: "v1",
    mode: "served", score: { forecast_id: origin, actual: 70, actual_version: "a", scored_at: end, valid_days: 7,
      phase: { season_id: 1 }, week_start: start, week_end: end, revision: 1, events: [], missing: [], status: "scored" },
  };
}
const example = () => [-.3, .6, .2, -.1].map((d, i) => sample(i * 7, d));

test("例B、未確定、同日の訂正、対象外の起点・シーズン", () => {
  const rows = example();
  const older = sample(0, 2);
  rows[0]!.score!.revision = 2;
  const short = sample(28, 5);
  Object.assign(short.score!, { valid_days: 5, status: "insufficient", actual: null });
  const pending = { ...sample(35, 0), score: null };
  const result = performanceFor([older, ...rows, short, pending, sample(1, 9), sample(7, 1, 14)], 7, null);
  expect(result.count).toBe(4);
  expect(result.mae).toBeCloseTo(.3);
  expect(result.bias).toBeCloseTo(.1);
  expect(result.latest?.week_end).toBe("2030-02-03");
  expect(performanceFor(rows, 7, 2).mae).toBeNull();
  expect(performanceFor([sample(0, 0)], 7, 1).mae).toBe(0);
  expect(weekStatus(short)).toBe("記録不足");
  expect(weekStatus(pending)).toBe("結果待ち");
  expect(kg(-.003, true)).toBe("0.00");
  expect(kg(.1, true)).toBe("＋0.10");
});

test("実際の所属を使い、切替直後と跨ぎを二重計上しない", () => {
  const week = sample(0, 0);
  expect(stageOf(week)).toBe("normal");
  week.score!.phase = { transition: true, crosses: true, season_id: 2 };
  expect(stageOf(week)).toBe("transition");
  expect(performanceFor([week], 7, 2).count).toBe(1);
  week.score!.phase = { unknown: true };
  expect(stageOf(week)).toBe("unknown");
});

test("同日・同じ実測版の共通集合と提供機会を分ける", () => {
  const rows = example();
  rows[0]!.models.np!.status = "failed";
  const report = comparisonFor(rows, 7, null, "all");
  expect(report.common).toHaveLength(3);
  expect(report.items[0]?.individual.count).toBe(4);
  expect(report.items[0]?.individual.p90).toBeCloseTo(.6);
  expect(report.items.find(m => m.id === "np")?.coverage).toBe(.75);
  rows.forEach(r => { r.models.np!.status = "failed"; });
  expect(comparisonFor(rows, 7, null, "all").minimum).toBeNull();
  rows[0]!.models.np!.status = "ineligible";
  expect(comparisonFor(rows, 7, null, "all").common).toHaveLength(4);
  rows[0]!.primary.version = "v2";
  expect(comparisonFor(rows, 7, null, "all").common).toHaveLength(0);
});

test("12週の目安・10%と0.05kg・ゼロ・同率・30日間隔", () => {
  const rows = Array.from({ length: 12 }, (_, i) => sample(i * 7, .5));
  for (const w of rows) w.models.np!.value = 70.45;
  const report = comparisonFor(rows, 7, 1, "normal");
  expect(report.reviewDue).toBe(true);
  const [used, candidate, baseline] = report.items;
  expect(reviewAgainst(candidate!, used, baseline)?.meets).toBe(true);
  expect(comparisonFor(rows.slice(1), 7, null, "all").reviewDue).toBe(false);
  used!.common.mae = 0;
  expect(reviewAgainst(candidate!, used, baseline)?.ratio).toBeNull();
  const tie = comparisonFor([sample(0, .5), sample(7, .5)], 7, null, "all");
  expect(tie.items[0]?.common.mae).toBe(tie.items.at(-1)?.common.mae);
  expect(comparisonFor([0, 7, 30, 35, 60].map(d => sample(d, 1, 30)), 30, null, "all", true).common).toHaveLength(3);
});
