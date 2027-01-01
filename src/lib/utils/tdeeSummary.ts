import type { Season } from "@/lib/domain/season";
import type { EnrichedLogPayloadRow, TdeeDailyLog } from "@/lib/supabase/types";
import { addDaysStr } from "./date";
import { weeklyNutrition } from "./nutritionRecord";
import { exclusion as nutritionExclusion } from "./calcMacro";
import { calcTdeeConfidence, calcEnergyBalance, invalidTdee, invalidTdeeNotice } from "./calcTdee";

export type IntakeSeason = Pick<Season, "id" | "phase" | "startDate" | "monthlyPlanStartDate">;

/** 食事の対象と体重の対象を分離。シーズンの取得失敗は、該当なし(null)と分ける。 */
export function tdeeWeek(logs: TdeeDailyLog[], end: string, season: IntakeSeason | null | undefined) {
  const start = addDaysStr(end, -6) ?? end;
  const days = logs.filter(r => r.log_date >= start && r.log_date <= end);
  const meals = season === undefined ? [] : days.filter(r => !nutritionExclusion(r, season));
  const { nutritionLogs, mealDays } = weeklyNutrition(meals, end);
  const intake = nutritionLogs.length
    ? nutritionLogs.reduce((sum, r) => sum + r.calories!, 0) / nutritionLogs.length
    : null;
  return { start, end, days, nutritionLogs, mealDays, intake };
}

/** 更新待ちには新しい摂取と前回の推定の差を表示しない。 */
export function currentBalance(intake: number | null, avg14: number | null, aligned: boolean) {
  return aligned ? calcEnergyBalance(intake, avg14) : null;
}

/** 保存された組の摂取も同じ対象条件で再現できる場合だけ、前回値を併記できる。 */
export function summaryAmounts(
  logs: TdeeDailyLog[], today: string, season: IntakeSeason | null | undefined,
  estimate: { date: string | null; avg14: number | null; invalid?: boolean; rows: { avg_calories_7d?: number | null }[] },
  fresh: boolean,
) {
  const week = tdeeWeek(logs, today, season);
  if (estimate.invalid) return { week, intake: week.intake, balance: null, previous: false };
  const current = fresh && estimate.date === today;
  const cached = estimate.rows.at(-1)?.avg_calories_7d;
  if (!current && estimate.date && estimate.avg14 !== null && cached != null && cached > 0) {
    const previous = tdeeWeek(logs, estimate.date, season);
    if (previous.intake !== null && Math.abs(cached - previous.intake) < 0.0001) {
      return { week, intake: cached, balance: calcEnergyBalance(cached, estimate.avg14), previous: true };
    }
  }
  return { week, intake: week.intake, balance: currentBalance(week.intake, estimate.avg14, current), previous: false };
}

function deviation(values: number[]) {
  if (values.length < 2) return undefined;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
}

export function tdeeEvidence(
  week: ReturnType<typeof tdeeWeek>, rows: EnrichedLogPayloadRow[],
  estimateDate: string | null, hasEstimate: boolean, current: boolean,
) {
  const weights = new Map<string, number>();
  for (const row of week.days) {
    if (row.weight !== null && Number.isFinite(row.weight) && row.weight > 0) weights.set(row.log_date, row.weight);
  }
  const foods = new Set(week.nutritionLogs.map(row => row.log_date));
  const pairedDays = [...foods].filter(day => weights.has(day)).length;
  const end = estimateDate ?? week.end;
  const start = addDaysStr(end, -13) ?? end;
  const estimates = new Map<string, number>();
  let invalid = false;
  for (const row of rows) {
    if (row.log_date < start || row.log_date > end) continue;
    if (invalidTdee(row)) invalid = true;
    else if (row.tdee_estimated !== null) estimates.set(row.log_date, row.tdee_estimated);
  }
  const recent = [...estimates].filter(([date]) => date >= week.start && date <= week.end);
  const confidence = invalid ? { level: "pending" as const, reason: invalidTdeeNotice } : calcTdeeConfidence({
    pairedDays, hasTdeeEstimate: hasEstimate, current,
    weightStdDev: deviation([...weights.values()]),
    tdeeStdDev: deviation(recent.map(([, v]) => v)),
  });
  return { start, end, estimatedDays: estimates.size, weightDays: weights.size,
    foodDays: foods.size, pairedDays, confidence, ...week.mealDays };
}
