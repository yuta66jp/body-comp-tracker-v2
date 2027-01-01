import { addDaysStr } from "@/lib/utils/date";
import type { MacroDay } from "@/lib/utils/calcMacro";
import { nutritionUsage } from "@/lib/utils/nutritionRecord";

export const dayFilters = ["すべての日", "タンパク質が目標未満", "確定済み・旧記録", "週平均に採用した日", "入力中", "未記録"] as const;
export type DayFilter = (typeof dayFilters)[number];

export function filterMacroDays(days: MacroDay[], filter: DayFilter, proteinGoal: number | null) {
  const end = days.reduce((last, day) => day.fullDate > last ? day.fullDate : last, "");
  return days.filter(day => {
    switch (filter) {
      case "すべての日": return true;
      case "未記録": return day.state === "missing";
      case "入力中": return day.state === "draft";
      case "確定済み・旧記録": return nutritionUsage(day.state).weekly;
      case "週平均に採用した日": return day.eligible && day.fullDate >= (addDaysStr(end, -6) ?? end);
      case "タンパク質が目標未満":
        return nutritionUsage(day.state).weekly && proteinGoal !== null && day.protein !== null
          && Number.isFinite(day.protein) && day.protein >= 0 && day.protein < proteinGoal;
    }
  });
}
