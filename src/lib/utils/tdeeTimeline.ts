import type { TdeeDailyLog, EnrichedLogPayloadRow } from "@/lib/supabase/types";
import { addDaysStr, dateRangeStr } from "./date";
import { batchTdeeAverage, calcEnergyBalance } from "./calcTdee";
import { getNutritionState, recordedCaloriesOrNull } from "./nutritionRecord";
import { tdeeWeek, type IntakeSeason } from "./tdeeSummary";
import type { CurrentPhase } from "./energyBalance";

export const tdeePeriods = [14, 30, 60, 90, 180] as const;
export type TdeePeriod = typeof tdeePeriods[number] | "all";
export interface TimelineSource {
  logs: TdeeDailyLog[];
  estimates: EnrichedLogPayloadRow[];
  today: string;
  season: IntakeSeason | null | undefined;
  fresh: boolean;
  theoretical: number | null;
  phase: CurrentPhase | null;
}

export function timeline(source: TimelineSource, period: TdeePeriod) {
  const { today, logs, estimates, season, theoretical, fresh, phase } = source;
  // 平均列がない旧形式のため、表示開始前の13日も読み取る。
  const raw = new Map(logs.map(r => [r.log_date, r]));
  const saved = new Map(estimates.map(r => [r.log_date, r]));
  const first = [logs[0]?.log_date, estimates[0]?.log_date].filter((v): v is string => !!v && v <= today).sort()[0];
  if (!first) return [];
  const from = period === "all" ? first : addDaysStr(today, 1 - period) ?? today;
  const start = from < first ? first : from;
  const axis = dateRangeStr(addDaysStr(start, -13) ?? start, today);
  return axis.slice(13).map((date, index) => {
    const row = raw.get(date) ?? null;
    const batch = saved.get(date);
    const context = axis.slice(index, index + 14);
    const samples = context.flatMap(day => saved.get(day) ?? []);
    const meals = context.slice(-7).flatMap(day => raw.get(day) ?? []);
    const week = tdeeWeek(meals, date, season);
    const tdee7d = batch ? batchTdeeAverage(samples, 7) : null;
    const tdee14d = batch ? batchTdeeAverage(samples, 14) : null;
    const tdee = batch?.tdee_estimated ?? null;
    const state = getNutritionState(row, today);
    const eligible = week.nutritionLogs.some(log => log.log_date === date);
    const calories = recordedCaloriesOrNull(row?.calories);
    const intake = week.intake;
    const sameSnapshot = fresh || (batch?.avg_calories_7d != null && intake !== null &&
      Math.abs(batch.avg_calories_7d - intake) < 0.0001);
    return {
      date, state, calories, tdee, tdee7d, tdee14d, intake, theoretical, phase, eligible,
      balance: sameSnapshot ? calcEnergyBalance(intake, tdee14d) : null,
      dailyBalance: fresh && eligible ? calcEnergyBalance(calories, tdee) : null,
    };
  });
}
export type TdeeDay = ReturnType<typeof timeline>[number];
