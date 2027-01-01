import { addDaysStr } from "./date";
import { calcTheoreticalWeightChangePerWeek, tdeeAsOf } from "./calcTdee";
import { currentBalance, tdeeWeek } from "./tdeeSummary";
import { seasonAt } from "./tdeeSeasons";
import type { TimelineSource } from "./tdeeTimeline";

function meanWeight(source: TimelineSource, start: string, end: string) {
  const values = source.logs.filter(r => r.log_date >= start && r.log_date <= end &&
    Number.isFinite(r.weight) && r.weight > 0);
  return values.length ? values.reduce((sum, row) => sum + row.weight, 0) / values.length : null;
}

export function tdeeComparison(source: TimelineSource, end: string) {
  function snapshot(date: string) {
    const estimate = tdeeAsOf(source.estimates, date);
    const match = estimate.date === date;
    const tdee = match ? estimate.avg14 : null;
    const season = source.season === undefined ? undefined : seasonAt(source.seasons ?? [], date);
    const { intake } = tdeeWeek(source.logs, date, season);
    const cached = match ? estimate.rows.at(-1)?.avg_calories_7d : null;
    const aligned = source.fresh || (cached != null && intake !== null && Math.abs(cached - intake) < 0.0001);
    return { date, tdee, intake, balance: currentBalance(intake, tdee, aligned && !estimate.invalid) };
  }

  const now = snapshot(end);
  const before = snapshot(addDaysStr(end, -14) ?? end);
  const start = addDaysStr(source.today, -6) ?? source.today;
  const previousStart = addDaysStr(source.today, -13) ?? source.today;
  const previousEnd = addDaysStr(source.today, -7) ?? source.today;
  const current = meanWeight(source, start, source.today);
  const previous = meanWeight(source, previousStart, previousEnd);
  return {
    now, before, start, previousStart, previousEnd, today: source.today,
    expected: calcTheoreticalWeightChangePerWeek(now.balance),
    measured: current === null || previous === null ? null : Math.round((current - previous) * 100) / 100,
    reference: end !== source.today || !source.fresh,
  };
}
