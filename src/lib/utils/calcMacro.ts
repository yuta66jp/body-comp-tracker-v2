import type { MacroDailyLog } from "@/lib/supabase/types";
import type { Season } from "@/lib/domain/season";
import { addDaysStr, dateRangeStr } from "./date";
import { isRecordedCalories, weeklyNutrition, type MealDays } from "./nutritionRecord";

/** Macro 画面用の目標値（settings から取得）*/
export interface MacroTargets {
  calories: number | null;
  protein:  number | null;
  fat:      number | null;
  carbs:    number | null;
}

/** 差分 = 実績 - 目標 */
export interface MacroDiff {
  calories: number | null;
  protein:  number | null;
  fat:      number | null;
  carbs:    number | null;
}

/** PFC 由来の熱量とその構成比。記録カロリーとは独立。 */
export interface PfcKcalRatio {
  proteinKcal: number;
  fatKcal:     number;
  carbsKcal:   number;
  totalKcal:   number;
  proteinPct:  number;
  fatPct:      number;
  carbsPct:    number;
}

/**
 * 実績 - 目標 の差分を返す。どちらかが null なら null。
 * calories: kcal (整数), protein/fat/carbs: g (整数)
 */
export function calcMacroDiff(
  actual: MacroPeriodStats,
  targets: MacroTargets
): MacroDiff {
  const d = (a: number | null, t: number | null) =>
    a !== null && t !== null ? Math.round(a) - t : null;
  return {
    calories: d(actual.avgCalories, targets.calories),
    protein:  d(actual.avgProtein,  targets.protein),
    fat:      d(actual.avgFat,      targets.fat),
    carbs:    d(actual.avgCarbs,    targets.carbs),
  };
}

/** 最大剰余法で端数の大きい順に配る。同率なら P → F → C の順。 */
export function roundPfcPercentages(p: number, f: number, c: number): [number, number, number] | null {
  const amounts = [p, f, c];
  const total = p + f + c;
  if (total <= 0 || !Number.isFinite(total) || amounts.some((value) => value < 0)) return null;

  const percentages = amounts.map((value) => Math.floor(value * 100 / total));
  const order = amounts.map((value, i) => ({ i, remainder: value * 100 - percentages[i]! * total }))
    .sort((a, b) => b.remainder - a.remainder);
  const remaining = 100 - percentages.reduce((sum, value) => sum + value, 0);
  for (const { i } of order.slice(0, remaining)) percentages[i]!++;
  return [percentages[0]!, percentages[1]!, percentages[2]!];
}

/**
 * 今週の P/F/C 平均グラム値から kcal 換算比率を返す。
 * P×4 + C×4 + F×9 を 100% とする。
 * P/F/C いずれかが null、または合計 0 の場合は null。
 */
export function calcPfcKcalRatio(stats: MacroPeriodStats): PfcKcalRatio | null {
  const { avgProtein: p, avgFat: f, avgCarbs: c } = stats;
  return pfcEnergyShare(p, f, c);
}

export function pfcEnergyShare(p: number | null, f: number | null, c: number | null): PfcKcalRatio | null {
  if (p === null || f === null || c === null) return null;
  const pKcal = p * 4;
  const fKcal = f * 9;
  const cKcal = c * 4;
  const total = pKcal + fKcal + cKcal;
  const percentages = roundPfcPercentages(pKcal, fKcal, cKcal);
  if (!percentages) return null;
  const [proteinPct, fatPct, carbsPct] = percentages;
  return {
    proteinKcal: Math.round(pKcal),
    fatKcal:     Math.round(fKcal),
    carbsKcal:   Math.round(cKcal),
    totalKcal:   Math.round(total),
    proteinPct,
    fatPct,
    carbsPct,
  };
}

export interface MacroPeriodStats {
  avgCalories: number | null;
  avgProtein: number | null;
  avgFat: number | null;
  avgCarbs: number | null;
  days: number;
  mealDays?: MealDays;
}

export interface MacroKpiData {
  period: {
    start: string;
    end: string;
    prevStart: string;
    prevEnd: string;
    bulkStart: string | null;
  };
  weekly: MacroPeriodStats;
  prevWeekly: MacroPeriodStats;
  monthly: MacroPeriodStats;
  weightChangeRate: number | null; // %/週
  proteinRatio: number | null;     // %
}

function avg(vals: (number | null)[]): number | null {
  const v = vals.filter((x): x is number => x !== null);
  return v.length > 0 ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

function periodStats(logs: MacroDailyLog[]): MacroPeriodStats {
  const nutritionLogs = logs.filter((log) => isRecordedCalories(log.calories));
  return {
    avgCalories: avg(nutritionLogs.map((d) => d.calories)),
    avgProtein: avg(nutritionLogs.map((d) => d.protein)),
    avgFat: avg(nutritionLogs.map((d) => d.fat)),
    avgCarbs: avg(nutritionLogs.map((d) => d.carbs)),
    days: nutritionLogs.length,
  };
}

function weeklyStats(logs: MacroDailyLog[], today: string) {
  const { nutritionLogs, mealDays } = weeklyNutrition(logs, today);
  return { ...periodStats(nutritionLogs), mealDays };
}

export function calcMacroKpi(
  logs: MacroDailyLog[],
  today: string,
  activeSeason: Pick<Season, "id" | "phase" | "startDate" | "monthlyPlanStartDate"> | null = null,
): MacroKpiData {
  const start = addDaysStr(today, -6) ?? today;
  const prevEnd = addDaysStr(today, -7) ?? today;
  const prevStart = addDaysStr(today, -13) ?? today;
  const bulk = activeSeason?.phase === "Bulk" ? activeSeason : null;
  const bulkStart = bulk
    ? (bulk.monthlyPlanStartDate && bulk.monthlyPlanStartDate > bulk.startDate
      ? bulk.monthlyPlanStartDate : bulk.startDate)
    : null;

  // ホームの週次レビューと同じ期間。欠測日を古い記録で補わない。
  const sorted = logs.filter(row => row.log_date <= today)
    .sort((a, b) => a.log_date.localeCompare(b.log_date));
  const twoWeeks = sorted.filter(row =>
    row.log_date >= prevStart &&
    (bulkStart === null || (row.season_id === bulk?.id && row.log_date >= bulkStart))
  );
  const last7 = twoWeeks.filter(row => row.log_date >= start);
  const prev7 = twoWeeks.filter(row => row.log_date <= prevEnd);
  const last30 = sorted.slice(-30);

  // 週次体重変化率
  const weightsLast7 = last7.filter((d) => d.weight !== null).map((d) => d.weight!);
  const weightsPrev7 = prev7.filter((d) => d.weight !== null).map((d) => d.weight!);
  let weightChangeRate: number | null = null;
  if (weightsLast7.length > 0 && weightsPrev7.length > 0) {
    const avgCurr = weightsLast7.reduce((a, b) => a + b, 0) / weightsLast7.length;
    const avgPrev = weightsPrev7.reduce((a, b) => a + b, 0) / weightsPrev7.length;
    weightChangeRate = avgPrev > 0 ? ((avgCurr - avgPrev) / avgPrev) * 100 : null;
  }

  // タンパク質比率
  const weekly = weeklyStats(last7, today);
  const proteinRatio = calcPfcKcalRatio(weekly)?.proteinPct ?? null;

  return {
    period: { start, end: today, prevStart, prevEnd, bulkStart },
    weekly,
    prevWeekly: weeklyStats(prev7, today),
    monthly: periodStats(last30),
    weightChangeRate,
    proteinRatio,
  };
}

/** 末日を含む N 暦日。表示用の欠測日は週次・月間集計に渡さない。 */
export function calcDailyMacro(logs: MacroDailyLog[], days: number, end: string) {
  const byDate = new Map(logs.map(log => [log.log_date, log]));
  return dateRangeStr(addDaysStr(end, 1 - days) ?? end, end).map(fullDate => {
    const log = byDate.get(fullDate);
    const meal = log && isRecordedCalories(log.calories) ? log : null;
    return {
      date: fullDate.slice(5),
      fullDate,
      ...(meal?.nutrition_status === "draft" ? { draft: true } : {}),
      calories: meal?.calories ?? null,
      protein: meal?.protein ?? null,
      fat: meal?.fat ?? null,
      carbs: meal?.carbs ?? null,
    };
  });
}
