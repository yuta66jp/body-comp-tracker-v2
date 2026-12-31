import type { Season } from "@/lib/domain/season";
import type { TdeeDailyLog } from "@/lib/supabase/types";
import { addDaysStr } from "./date";
import { weeklyNutrition } from "./nutritionRecord";
import { exclusion as nutritionExclusion } from "./calcMacro";
import { calcEnergyBalance } from "./calcTdee";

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
  estimate: { date: string | null; avg14: number | null; rows: { avg_calories_7d?: number | null }[] },
  fresh: boolean,
) {
  const week = tdeeWeek(logs, today, season);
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
