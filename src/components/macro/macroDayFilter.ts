import type { MacroDay } from "@/lib/utils/calcMacro";
import { nutritionUsage } from "@/lib/utils/nutritionRecord";

export const dayFilters = ["すべての日", "タンパク質が目標未満", "集計対象", "入力中", "未記録"] as const;
export type DayFilter = (typeof dayFilters)[number];

export function filterMacroDays(days: MacroDay[], filter: DayFilter, proteinGoal: number | null) {
  return days.filter(day => {
    switch (filter) {
      case "すべての日": return true;
      case "未記録": return day.state === "missing";
      case "入力中": return day.state === "draft";
      case "集計対象": return nutritionUsage(day.state).weekly;
      case "タンパク質が目標未満":
        return nutritionUsage(day.state).weekly && proteinGoal !== null && day.protein !== null
          && Number.isFinite(day.protein) && day.protein >= 0 && day.protein < proteinGoal;
    }
  });
}
