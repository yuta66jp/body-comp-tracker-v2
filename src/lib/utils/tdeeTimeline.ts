import type { TdeeDailyLog, EnrichedLogPayloadRow } from "@/lib/supabase/types";
import { seasonAt, seasonRanges, type TdeeSeason } from "./tdeeSeasons";
import { addDaysStr, dateRangeStr } from "./date";
import { batchTdeeAverage, calcEnergyBalance, invalidTdee } from "./calcTdee";
import { getNutritionState, recordedCaloriesOrNull } from "./nutritionRecord";
import { tdeeWeek, type IntakeSeason } from "./tdeeSummary";
import type { CurrentPhase } from "./energyBalance";

export const tdeePeriods = [14, 30, 60, 90, 180] as const;
export type TdeePeriod = typeof tdeePeriods[number] | "all" | "current" | "previous";
export interface TimelineSource {
  logs: TdeeDailyLog[];
  estimates: EnrichedLogPayloadRow[];
  today: string;
  seasons?: TdeeSeason[];
  season: IntakeSeason | null | undefined;
  fresh: boolean;
  theoretical: number | null;
  phase: CurrentPhase | null;
}

export function timeline(source: TimelineSource, period: TdeePeriod) {
  const { today, logs, estimates, season, theoretical, fresh, seasons = [] } = source;
  // 平均列がない旧形式のため、表示開始前の13日も読み取る。
  const raw = new Map(logs.map(r => [r.log_date, r]));
  const saved = new Map(estimates.map(r => [r.log_date, r]));
  const first = [logs[0]?.log_date, estimates[0]?.log_date].filter((v): v is string => !!v && v <= today).sort()[0];
  if (!first) return [];
  const bySeason = period === "current" || period === "previous";
  const range = bySeason ? seasonRanges(seasons, today)[period] : null;
  if (bySeason && !range) return [];
  const from = typeof period === "number" ? addDaysStr(today, 1 - period) ?? today : first;
  const start = range?.startDate ?? (from < first ? first : from);
  const axis = dateRangeStr(addDaysStr(start, -13) ?? start, range?.endDate ?? today);
  return axis.slice(13).map((date, index) => {
    const row = raw.get(date) ?? null;
    const batch = saved.get(date);
    const context = axis.slice(index, index + 14);
    const samples = context.flatMap(day => saved.get(day) ?? []);
    const meals = context.slice(-7).flatMap(day => raw.get(day) ?? []);
    const matched = seasonAt(seasons, date);
    const phase = matched && (row?.season_id === undefined || row.season_id === matched.id) ? matched.phase : null;
    const scope = season === undefined ? undefined : matched;
    const week = tdeeWeek(meals, date, scope);
    const tdee7d = batch ? batchTdeeAverage(samples, 7) : null;
    const tdee14d = batch ? batchTdeeAverage(samples, 14) : null;
    const tdee = batch && !invalidTdee(batch) ? batch.tdee_estimated : null;
    const state = getNutritionState(row, today);
    const eligible = week.nutritionLogs.some(log => log.log_date === date);
    const calories = recordedCaloriesOrNull(row?.calories);
    const intake = week.intake;
    const sameSnapshot = fresh || (batch?.avg_calories_7d != null && intake !== null &&
      Math.abs(batch.avg_calories_7d - intake) < 0.0001);
    return {
      date, state, calories, tdee, tdee7d, tdee14d, intake, theoretical, phase, eligible,
      balance: sameSnapshot && !samples.some(invalidTdee) ? calcEnergyBalance(intake, tdee14d) : null,
      dailyBalance: fresh && eligible ? calcEnergyBalance(calories, tdee) : null,
    };
  });
}
export type TdeeDay = ReturnType<typeof timeline>[number];
