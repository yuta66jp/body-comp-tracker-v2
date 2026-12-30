import type { Season } from "@/lib/domain/season";
import type { SeasonHistoryRecord } from "./seasonHistory";
import { addDaysStr, dateRangeStr } from "./date";

export interface SeasonCalendar {
  season: Season;
  today: string;
  weights: ReadonlyMap<string, number>;
}

export interface SeasonWindow {
  seasonId: number;
  targetDate: string;
  dateFrom: string;
  dateTo: string;
  count: number;
  avgWeight: number | null;
  lastMeasuredDate: string | null;
  status: "ok" | "empty" | "outside" | "future";
}

/** 履歴で所属と取得元を確定した後のログを、シーズン単位で日付索引にする。 */
export function buildSeasonCalendar(
  { season, logs }: Pick<SeasonHistoryRecord, "season" | "logs">,
  today: string
): SeasonCalendar {
  const weights = new Map<string, number>();
  for (const { season_id, log_date, weight } of logs) {
    if (season_id !== undefined && season_id !== season.id) continue;
    if (log_date < season.startDate || log_date > today) continue;
    if (season.endDate !== null && log_date > season.endDate) continue;
    // 同日が重複した場合は入力順で最後の有効な実測を1回だけ使う。
    if (Number.isFinite(weight) && weight > 0) weights.set(log_date, weight);
  }
  return { season, today, weights };
}

/** 対象日と直前6暦日を集計する。対象日自体が期間外なら前の値を持ち越さない。 */
export function seasonWindow(calendar: SeasonCalendar, targetDate: string): SeasonWindow {
  const { season, today, weights } = calendar;
  const from = addDaysStr(targetDate, -6);
  const outside = from === null || targetDate < season.startDate ||
    (season.endDate !== null && targetDate > season.endDate);
  const dateFrom = !outside && from < season.startDate ? season.startDate : from ?? targetDate;
  const result: SeasonWindow = {
    seasonId: season.id,
    targetDate,
    dateFrom,
    dateTo: targetDate,
    count: 0,
    avgWeight: null,
    lastMeasuredDate: null,
    status: outside ? "outside" : targetDate > today ? "future" : "empty",
  };
  if (result.status !== "empty") return result;

  let sum = 0;
  for (const date of dateRangeStr(dateFrom, targetDate)) {
    const weight = weights.get(date);
    if (weight === undefined) continue;
    result.count += 1;
    sum += weight;
    result.lastMeasuredDate = date;
  }
  if (result.count > 0) {
    result.avgWeight = sum / result.count;
    result.status = "ok";
  }
  return result;
}
