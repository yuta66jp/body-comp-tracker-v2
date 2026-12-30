import { addDaysStr, daysBetween } from "./date";
import { seasonWindow, type SeasonCalendar, type SeasonWindow } from "./seasonComparison";

export interface SeasonPoint {
  /** 減量は大会を0とした日数、増量は開始日を含む週を1とした週番号。 */
  position: number;
  label: string;
  windows: SeasonWindow[];
}

export interface SeasonTimeline {
  points: SeasonPoint[];
  todayPosition: number | null;
  initialPosition: number | null;
  hasCommonData: boolean;
  pointAt: (position: number) => SeasonPoint | null;
}

export const CUT_MILESTONES = [-180, -120, -90, -60, -30, -14, 0] as const;

function positionOf({ season }: SeasonCalendar, date: string): number | null {
  if (season.phase === "Cut") return daysBetween(season.targetDate, date);
  const elapsed = daysBetween(season.startDate, date);
  return elapsed === null ? null : Math.floor(elapsed / 7) + 1;
}

// 極端に長い期間は空白を日数分確保せず、実測が窓に入る範囲と前後の欠測点を残す。
function chartPositions(
  calendars: readonly SeasonCalendar[],
  first: number,
  last: number,
  todayPosition: number | null
): number[] {
  const length = last - first + 1;
  if (length * calendars.length <= 5000) {
    return Array.from({ length }, (_, i) => first + i);
  }

  const positions = new Set<number>([first, last]);
  if (todayPosition !== null) positions.add(todayPosition);
  const cut = calendars[0]!.season.phase === "Cut";
  if (cut) CUT_MILESTONES.forEach((p) => positions.add(p));
  for (const calendar of calendars) {
    for (const date of calendar.weights.keys()) {
      const p = positionOf(calendar, date);
      if (p === null) continue;
      // 増量では通常の週末に加え、翌週途中の7日窓にも入ることがある。
      for (let i = p - 1; i <= p + (cut ? 7 : 2); i++) {
        if (i >= first && i <= last) positions.add(i);
      }
    }
  }
  return [...positions].sort((a, b) => a - b);
}

export function buildSeasonTimeline(calendars: readonly SeasonCalendar[]): SeasonTimeline {
  const empty: SeasonTimeline = {
    points: [], todayPosition: null, initialPosition: null, hasCommonData: false, pointAt: () => null,
  };
  const phase = calendars[0]?.season.phase;
  if (!phase || calendars.some(({ season }) => season.phase !== phase)) return empty;

  const cut = phase === "Cut";
  let first = cut ? CUT_MILESTONES[0] : 1;
  let last = cut ? 0 : 1;
  let todayPosition: number | null = null;
  let partialDay: number | null = null;
  for (const calendar of calendars) {
    const { season, today } = calendar;
    const active = season.status === "active";
    const end = active ? today : season.endDate;
    if (!end) return empty;
    const start = positionOf(calendar, season.startDate);
    const finish = positionOf(calendar, end);
    if (start === null || finish === null) return empty;
    first = Math.min(first, start);
    last = Math.max(last, finish);
    if (active && today >= season.startDate) todayPosition = finish;
    if (!cut && (active || calendars.length === 1)) {
      const elapsed = daysBetween(season.startDate, end);
      if (elapsed !== null && elapsed >= 0 && (elapsed + 1) % 7 !== 0) partialDay = elapsed + 1;
    }
  }

  function pointAt(position: number): SeasonPoint | null {
    if (!Number.isInteger(position) || position < first || position > last) return null;
    const day = partialDay !== null && Math.ceil(partialDay / 7) === position
      ? partialDay : position * 7;
    const label = cut
      ? position === 0 ? "大会当日" : `大会${Math.abs(position)}日${position < 0 ? "前" : "後"}`
      : `第${position}週${day % 7 ? `（${day}日目）` : ""}`;
    const windows = calendars.map((calendar) => {
      const date = cut
        ? addDaysStr(calendar.season.targetDate, position)
        : addDaysStr(calendar.season.startDate, day - 1);
      return seasonWindow(calendar, date ?? "");
    });
    return { position, label, windows };
  }

  const points = chartPositions(calendars, first, last, todayPosition).map((p) => pointAt(p)!);
  const common = points.filter((point) => point.windows.every((w) => w.status === "ok"));
  const preferred = cut && common.some((point) => point.position === -30) ? -30 : common.at(-1)?.position;
  return {
    points,
    todayPosition,
    initialPosition: todayPosition ?? preferred ?? null,
    hasCommonData: common.length > 0,
    pointAt,
  };
}
