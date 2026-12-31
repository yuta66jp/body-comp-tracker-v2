import type { Week } from "@/lib/queries/weeklyForecasts";
import { dateRangeStr } from "./date";
import { buildBulkDailyPlanWeightMap } from "./bulkWeeklyPlanPace";
import { buildMonthlyGoalPlan, type MonthlyGoalOverride } from "./monthlyGoalPlan";

export function forecastPlan(week: Week) {
  const s = week.context.season;
  if (!s?.target_date || !s.target_weight || !s.monthly_plan_start_weight || !s.monthly_plan_start_month ||
    !Array.isArray(s.monthly_plan_overrides) || s.target_date < week.week_end ||
    (s.end_date && s.end_date < week.week_end)) return null;
  const startDate = s.monthly_plan_start_date ?? s.start_date;
  if (week.week_start < startDate || startDate < s.start_date) return null;
  const overrides: MonthlyGoalOverride[] = [];
  for (const item of s.monthly_plan_overrides) {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
      typeof item.month !== "string" || typeof item.targetWeight !== "number") return null;
    overrides.push({ month: item.month, targetWeight: item.targetWeight });
  }
  const plan = buildMonthlyGoalPlan({
    today: week.origin, phase: s.phase, currentWeight: s.monthly_plan_start_weight,
    planStartMonth: s.monthly_plan_start_month, planStartDate: startDate,
    finalGoalWeight: s.target_weight, goalDeadlineDate: s.target_date, monthlyActuals: [], overrides,
  });
  if (!plan.isValid) return null;
  const daily = buildBulkDailyPlanWeightMap({ startDate, startWeight: s.monthly_plan_start_weight,
    targetDate: s.target_date, entries: plan.entries });
  const values = dateRangeStr(week.week_start, week.week_end).map(day => daily.get(day));
  if (values.length !== 7 || !values.every(Number.isFinite)) return null;
  return values.reduce<number>((sum, x) => sum + x!, 0) / values.length;
}
