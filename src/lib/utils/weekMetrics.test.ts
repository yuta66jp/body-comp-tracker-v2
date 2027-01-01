import type { Week, WeekModel } from "@/lib/queries/weeklyForecasts";
import { comparisonFor, reviewAgainst } from "./weekComparison";
import { performanceFor, stageOf, weekStatus, kg, unscoredPhase } from "./weekMetrics";
import type { Season } from "@/lib/domain/season";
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

const season = { id: 1, name: "前季", phase: "Bulk", startDate: "2029-12-01", endDate: null } as Season;

function attempt(offset: number, h: Horizon, status: "held" | "failed") {
  const w = sample(offset, 0, h);
  w.mode = "attempt";
  w.score = null;
  w.primary.status = status;
  w.targetPhase = unscoredPhase(w, [season], w.week_end);
  return w;
}

test.each(["held", "failed"] as const)("未採点の%sも対象週の提供率に残し、誤差は採点済みだけ", status => {
  for (const h of [7, 14, 30] as const) {
    const missing = attempt(7, h, status);
    missing.models.np!.status = "ineligible";
    const rows = [sample(0, 0.5, h), missing, { ...missing }];
    for (const seasonId of [null, 1]) {
      for (const stage of ["all", "normal"] as const) {
        const report = comparisonFor(rows, h, seasonId, stage);
        expect(report.items[0]).toMatchObject({ offered: 1, opportunities: 2, coverage: 0.5,
          individual: { count: 1, mae: 0.5, bias: 0.5 }, common: { count: 1 } });
        expect(report.items.find(m => m.id === "np")?.opportunities).toBe(1);
      }
    }
    expect(missing.score).toBeNull();
  }
  const spaced = comparisonFor([sample(0, 0.5, 30), attempt(30, 30, status)], 30, 1, "normal", true);
  expect(spaced.items[0]).toMatchObject({ offered: 1, opportunities: 2, coverage: 0.5, individual: { count: 1 } });
});

test("対象週初日の所属、移行期、未到来、未所属を予測起点と区別する", () => {
  const seasons = [{ ...season, endDate: "2030-01-07" },
    { ...season, id: 2, name: "次季", startDate: "2030-01-08" }];
  const w = attempt(0, 7, "held");
  w.targetPhase = unscoredPhase(w, seasons, w.week_end);
  expect(w.targetPhase).toMatchObject({ season_id: 1, crosses: true, transition: true });
  expect(comparisonFor([w], 7, 1, "transition").items[0]?.opportunities).toBe(1);
  const next = attempt(0, 14, "held");
  expect(unscoredPhase(next, seasons, next.week_end)).toMatchObject({ season_id: 2, crosses: true, transition: true });
  expect(unscoredPhase(next, seasons, next.origin)).toEqual({ unknown: true });
  next.targetPhase = unscoredPhase(next, [], next.week_end);
  expect(comparisonFor([next], 14, null, "normal")).toMatchObject({ unresolved: 1, items: [] });
  expect(comparisonFor([next], 14, null, "all").items[0]?.opportunities).toBe(1);
  const later = attempt(21, 7, "held");
  later.targetPhase = unscoredPhase(later, seasons, later.week_end);
  expect(stageOf(later)).toBe("normal");
});

test("最新保留の例外と提供済みの例外を区別し、標準の配合・成績は変えない", () => {
  const regular = sample(0, 0.5);
  const alternate = sample(7, -0.5);
  const held = attempt(14, 7, "held");
  const standard = { theta: 0.5, kalman: 0.5 };
  const fallback = { kalman: 0.5, mean: 0.5 };
  regular.primary.config = { branch: "normal", weights: standard };
  alternate.primary.config = { branch: "jump", weights: fallback };
  held.primary.config = { branch: "gap", weights: fallback };
  for (const rows of [[held, regular, alternate], [regular, alternate, held]]) {
    const item = comparisonFor(rows, 7, 1, "all").items[0]!;
    expect(item.standard).toEqual(standard);
    expect(item.exceptions).toEqual(expect.arrayContaining([
      { branch: "jump", weights: fallback, served: 1, withheld: 0 },
      { branch: "gap", weights: fallback, served: 0, withheld: 1 },
    ]));
    expect(item).toMatchObject({ coverage: 2 / 3, common: { count: 2, mae: 0.5, bias: 0 } });
  }
  expect(comparisonFor([held, alternate], 7, null, "all").items[0]!.standard).toBeUndefined();
  regular.primary.version = "v2";
  const different = comparisonFor([held, regular], 7, null, "all").items;
  expect(different.find(item => item.id === "theta_k" && item.model.version === "v1")!.standard).toBeUndefined();
  const later = sample(0, 0, 14);
  later.primary.config = { branch: "normal", weights: fallback };
  expect(comparisonFor([held, regular, later], 14, null, "all").items[0]).toMatchObject({
    id: "k_mean", standard: fallback, exceptions: [],
  });
});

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
