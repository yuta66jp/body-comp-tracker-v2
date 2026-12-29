import type { MacroDailyLog } from "@/lib/supabase/types";
import { isRecordedCalories } from "./nutritionRecord";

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

/** 今週の PFC kcal 比率 */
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
}

export interface MacroKpiData {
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

export function calcMacroKpi(logs: MacroDailyLog[]): MacroKpiData {
  const sorted = [...logs].sort((a, b) => a.log_date.localeCompare(b.log_date));

  const last7 = sorted.slice(-7);
  const prev7 = sorted.slice(-14, -7);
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
  const weekly = periodStats(last7);
  const proteinRatio =
    weekly.avgCalories && weekly.avgCalories > 0 && weekly.avgProtein !== null
      ? (weekly.avgProtein * 4 / weekly.avgCalories) * 100
      : null;

  return {
    weekly,
    prevWeekly: periodStats(prev7),
    monthly: periodStats(last30),
    weightChangeRate,
    proteinRatio,
  };
}

/** 直近 N 日分の日次 PFC データ（グラフ用） */
export function calcDailyMacro(logs: MacroDailyLog[], days = 60) {
  return [...logs]
    .sort((a, b) => a.log_date.localeCompare(b.log_date))
    .slice(-days)
    .map((d) => {
      const hasMealRecord = isRecordedCalories(d.calories);
      return {
        date: d.log_date.slice(5), // MM-DD
        fullDate: d.log_date,
        calories: hasMealRecord ? d.calories : null,
        protein: hasMealRecord ? d.protein : null,
        fat: hasMealRecord ? d.fat : null,
        carbs: hasMealRecord ? d.carbs : null,
      };
    });
}
