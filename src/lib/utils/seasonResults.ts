import type { SeasonCalendar } from "./seasonComparison";

/** 終了体重は保存値、目標日と期間の最低・最高は所属期間内の当日実測だけを使う。 */
export function seasonResult({ season, weights, today }: SeasonCalendar, name: string) {
  let peak: { date: string; weight: number } | null = null;
  for (const [date, weight] of weights) {
    if (
      !peak ||
      (season.phase === "Cut" ? weight < peak.weight : weight > peak.weight) ||
      (weight === peak.weight && date < peak.date)
    ) {
      peak = { date, weight };
    }
  }

  const active = season.status === "active";
  const outside = season.targetDate < season.startDate ||
    (season.endDate !== null && season.targetDate > season.endDate);
  return {
    id: season.id,
    name,
    startDate: season.startDate,
    endDate: active ? null : season.endDate,
    endWeight: active ? null : season.endWeight,
    active,
    targetDate: season.targetDate,
    targetActual: weights.get(season.targetDate) ?? null,
    targetMissing: outside ? "期間外" : season.targetDate > today ? "未到来" : "未測定",
    peak,
  };
}

export type SeasonResult = ReturnType<typeof seasonResult>;
