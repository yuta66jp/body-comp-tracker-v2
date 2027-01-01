import { addDecimal, formatNutrient } from "@/lib/utils/nutritionPrecision";
import type { AppSettings } from "@/lib/domain/settings";
import { isRecordedCalories, type NutritionFields } from "./nutritionRecord";

export type MealGoals = Pick<AppSettings, "goalCalories" | "proteinTarget" | "fatTarget" | "carbsTarget">;

export function mealGoals(settings: AppSettings): MealGoals {
  const { goalCalories, proteinTarget, fatTarget, carbsTarget } = settings;
  return { goalCalories, proteinTarget, fatTarget, carbsTarget };
}

export function mealBalance(goals: MealGoals | null, meal: NutritionFields | null) {
  function metric(target: number | null | undefined, total: number | null | undefined, unit: string) {
    const label = (value: number) => `${formatNutrient(value, unit === "kcal" ? 0 : 1)} ${unit}`;
    const knownTarget = target != null && Number.isFinite(target);
    const knownTotal = isRecordedCalories(meal?.calories) && total != null && Number.isFinite(total);
    const remaining = knownTarget && knownTotal ? addDecimal(target, -total) : null;
    const ratio = knownTotal && knownTarget && target > 0 ? Math.min(total / target, 1) : null;
    const missing = !goals ? "取得失敗" : !knownTarget ? "未設定" : !isRecordedCalories(meal?.calories) ? "未入力" : "不明";
    return {
      target: knownTarget ? label(target) : !goals ? "取得失敗" : "未設定",
      total: knownTotal ? label(total) : !isRecordedCalories(meal?.calories) ? "未入力" : "不明",
      remaining,
      ratio,
      text: remaining === null ? missing : remaining < 0 ? `${label(-remaining)} 超過` : `残り ${label(remaining)}`,
    };
  }
  return {
    calories: metric(goals?.goalCalories, meal?.calories, "kcal"),
    protein: metric(goals?.proteinTarget, meal?.protein, "g"),
    fat: metric(goals?.fatTarget, meal?.fat, "g"),
    carbs: metric(goals?.carbsTarget, meal?.carbs, "g"),
  };
}
