import type { Season } from "@/lib/domain/season";

export type TdeeSeason = Pick<Season, "id" | "phase" | "startDate" | "endDate" | "status" | "monthlyPlanStartDate">;

export function seasonRanges(seasons: TdeeSeason[], today: string) {
  const active = seasons.filter(s => s.status === "active");
  if (active.length > 1) return { current: null, previous: null };
  const current = active[0] && active[0].startDate <= today ? { ...active[0], endDate: today } : null;
  const completed = seasons.filter(s => s.status === "completed" && s.endDate &&
    s.startDate <= s.endDate && s.endDate <= today && (!active[0] || s.endDate < active[0].startDate))
    .sort((a, b) => b.endDate!.localeCompare(a.endDate!));
  const last = completed[0];
  const previous = last?.endDate && last.endDate !== completed[1]?.endDate
    ? { ...last, endDate: last.endDate } : null;
  return { current, previous };
}

export function seasonAt(seasons: TdeeSeason[], date: string) {
  const matches = seasons.filter(s => s.startDate <= date &&
    (s.status === "active" || (s.endDate && date <= s.endDate)));
  // 所属が曖昧な期間はどちらのフェーズでも評価しない。
  return matches.length === 1 ? matches[0]! : null;
}
