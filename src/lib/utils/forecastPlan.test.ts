import type { Week } from "@/lib/queries/weeklyForecasts";
import { forecastPlan } from "./forecastPlan";

test("週平均は当時の計画の同じ7日分のみ。計画外の日があれば差を出さない", () => {
  const season = { start_date: "2030-01-01", target_date: "2030-02-28", target_weight: 69,
    phase: "Cut", monthly_plan_start_month: "2030-01", monthly_plan_start_weight: 70.1,
    monthly_plan_overrides: [{ month: "2030-01", targetWeight: 70.1 }] };
  const week = { origin: "2030-01-06", week_start: "2030-01-07", week_end: "2030-01-13",
    context: { season } } as unknown as Week;
  expect(forecastPlan(week)).toBeCloseTo(70.1);
  expect(70.2 - forecastPlan(week)!).toBeCloseTo(.1);
  expect(forecastPlan({ ...week, week_start: "2030-01-30", week_end: "2030-02-05" })).toBeLessThan(70.1);
  expect(forecastPlan({ ...week, week_start: "2030-02-24", week_end: "2030-03-02" })).toBeNull();
  Object.assign(season, { phase: "Bulk", monthly_plan_start_date: "2030-01-10" });
  expect(forecastPlan(week)).toBeNull();
  expect(forecastPlan({ ...week, context: {} })).toBeNull();
});
