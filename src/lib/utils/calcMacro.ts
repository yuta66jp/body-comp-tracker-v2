import { addDecimal, averageNutrition, sumProducts } from "@/lib/utils/nutritionPrecision";
import type { MacroDailyLog } from "@/lib/supabase/types";
import type { Season } from "@/lib/domain/season";
import { addDaysStr, dateRangeStr } from "./date";
import { getNutritionState, isRecordedCalories, nutritionUsage, weeklyNutrition, type MealDays } from "./nutritionRecord";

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
 * 平均・目標ともに丸めず、表示時にだけ桁をそろえる。
 */
export function calcMacroDiff(
  actual: MacroPeriodStats,
  targets: MacroTargets
): MacroDiff {
  const d = (a: number | null, t: number | null) =>
    a !== null && t !== null ? addDecimal(a, -t) : null;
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
  const total = sumProducts([[p], [f], [c]]);
  if (total <= 0 || !Number.isFinite(total) || amounts.some((value) => value < 0)) return null;

  const percentages = amounts.map((value) => Math.floor(value * 100 / total));
  const order = amounts.map((value, i) => ({ i, remainder: sumProducts([[value, 100], [-percentages[i]!, total]]) }))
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
  if (stats.pfcRatio !== undefined) return stats.pfcRatio;
  const { avgProtein: p, avgFat: f, avgCarbs: c } = stats;
  return pfcEnergyShare(p, f, c);
}

export function pfcEnergyShare(p: number | null, f: number | null, c: number | null, days = 1): PfcKcalRatio | null {
  if (p === null || f === null || c === null || !Number.isInteger(days) || days < 1) return null;
  const pKcal = sumProducts([[p, 4]]);
  const fKcal = sumProducts([[f, 9]]);
  const cKcal = sumProducts([[c, 4]]);
  const total = sumProducts([[pKcal], [fKcal], [cKcal]]);
  const percentages = roundPfcPercentages(pKcal, fKcal, cKcal);
  if (!percentages) return null;
  const [proteinPct, fatPct, carbsPct] = percentages;
  const daily = (amount: number) => days === 1 ? amount : sumProducts([[amount]], undefined, days);
  return {
    proteinKcal: daily(pKcal),
    fatKcal:     daily(fKcal),
    carbsKcal:   daily(cKcal),
    totalKcal:   daily(total),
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
  pfcRatio?: PfcKcalRatio | null;
}

export interface MacroKpiData {
  period: {
    start: string;
    end: string;
    prevStart: string;
    prevEnd: string;
    bulkStart: string | null;
  };
  weekly: MacroWeek;
  prevWeekly: MacroWeek;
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
    avgCalories: averageNutrition(nutritionLogs.map((d) => d.calories)),
    avgProtein: averageNutrition(nutritionLogs.map((d) => d.protein)),
    avgFat: averageNutrition(nutritionLogs.map((d) => d.fat)),
    avgCarbs: averageNutrition(nutritionLogs.map((d) => d.carbs)),
    days: nutritionLogs.length,
  };
}

type MacroSeason = Pick<Season, "id" | "phase" | "startDate" | "monthlyPlanStartDate">;

function bulkBoundary(season: MacroSeason | null) {
  if (season?.phase !== "Bulk") return null;
  return season.monthlyPlanStartDate && season.monthlyPlanStartDate > season.startDate
    ? season.monthlyPlanStartDate : season.startDate;
}

export function exclusion(log: Pick<MacroDailyLog, "log_date" | "season_id">, season: MacroSeason | null) {
  const start = bulkBoundary(season);
  if (!start) return null;
  if (log.log_date < start) return "増量開始前";
  return log.season_id !== season?.id ? "シーズン対象外" : null;
}

export interface MacroWeek extends MacroPeriodStats {
  mealDays: MealDays;
  samples: Record<keyof MacroTargets, number>;
  pfcDays: number;
  pfcRatio: PfcKcalRatio | null;
  weightDays: number;
  avgWeight: number | null;
}

export function weeklyPfc(logs: Pick<MacroDailyLog, "protein" | "fat" | "carbs">[]) {
  const complete = logs.filter(d => pfcEnergyShare(d.protein, d.fat, d.carbs) !== null);
  const sum = (key: "protein" | "fat" | "carbs") => sumProducts(complete.map(d => [d[key]!]));
  return {
    pfcDays: complete.length,
    pfcRatio: complete.length ? pfcEnergyShare(sum("protein"), sum("fat"), sum("carbs"), complete.length) : null,
  };
}

function weeklyStats(logs: MacroDailyLog[], today: string): MacroWeek {
  const { nutritionLogs, mealDays } = weeklyNutrition(logs, today);
  const count = (key: keyof MacroTargets) => nutritionLogs.filter(d => d[key] !== null).length;
  const weights = logs.map(d => d.weight).filter(w => w !== null);
  return {
    ...periodStats(nutritionLogs), mealDays,
    samples: { calories: nutritionLogs.length, protein: count("protein"), fat: count("fat"), carbs: count("carbs") },
    ...weeklyPfc(nutritionLogs),
    weightDays: weights.length,
    avgWeight: avg(weights),
  };
}

export function calcMacroKpi(
  logs: MacroDailyLog[],
  today: string,
  activeSeason: MacroSeason | null = null,
): MacroKpiData {
  const start = addDaysStr(today, -6) ?? today;
  const prevEnd = addDaysStr(today, -7) ?? today;
  const prevStart = addDaysStr(today, -13) ?? today;
  const bulkStart = bulkBoundary(activeSeason);

  // ホームの週次レビューと同じ期間。欠測日を古い記録で補わない。
  const sorted = logs.filter(row => row.log_date <= today)
    .sort((a, b) => a.log_date.localeCompare(b.log_date));
  const twoWeeks = sorted.filter(row =>
    row.log_date >= prevStart &&
    !exclusion(row, activeSeason)
  );
  const last7 = twoWeeks.filter(row => row.log_date >= start);
  const prev7 = twoWeeks.filter(row => row.log_date <= prevEnd);
  const last30 = sorted.slice(-30);

  const weekly = weeklyStats(last7, today);
  const prevWeekly = weeklyStats(prev7, today);
  const prev = prevWeekly.avgWeight;
  const weightChangeRate = weekly.avgWeight !== null && prev !== null && prev > 0
    ? (weekly.avgWeight - prev) / prev * 100 : null;
  const proteinRatio = weekly.pfcRatio?.proteinPct ?? null;

  return {
    period: { start, end: today, prevStart, prevEnd, bulkStart },
    weekly,
    prevWeekly,
    monthly: periodStats(last30),
    weightChangeRate,
    proteinRatio,
  };
}

/** 末日を含む N 暦日。表示用の欠測日は週次・月間集計に渡さない。 */
export function calcDailyMacro(logs: MacroDailyLog[], days: number, end: string, season: MacroSeason | null = null) {
  const byDate = new Map(logs.map(log => [log.log_date, log]));
  return dateRangeStr(addDaysStr(end, 1 - days) ?? end, end).map(fullDate => {
    const log = byDate.get(fullDate);
    const state = getNutritionState(log ?? null, end);
    const meal = log && nutritionUsage(state).daily ? log : null;
    const excluded = meal ? exclusion(meal, season) : null;
    return {
      date: fullDate.slice(5),
      fullDate,
      state,
      excluded,
      eligible: nutritionUsage(state).weekly && !excluded,
      draft: state === "draft",
      calories: meal?.calories ?? null,
      protein: meal?.protein ?? null,
      fat: meal?.fat ?? null,
      carbs: meal?.carbs ?? null,
    };
  });
}

export type MacroDay = ReturnType<typeof calcDailyMacro>[number];
