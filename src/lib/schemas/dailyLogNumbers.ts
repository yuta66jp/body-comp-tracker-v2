import { isAllZeroNutrition, type NutritionFields } from "@/lib/utils/nutritionRecord";

/** CSVの事前確認と通常保存に同じ数値制約を適用する。 */
export function dailyLogNumberError(input: NutritionFields & { weight?: number | null }): string | null {
  if (input.weight != null && (!Number.isFinite(input.weight) || input.weight <= 0 || input.weight > 300)) {
    return "体重は 0 kg より大きく 300 kg 以下で入力してください";
  }
  for (const key of ["calories", "protein", "fat", "carbs"] as const) {
    const value = input[key];
    if (value != null && (!Number.isFinite(value) || value < 0 || value > 99999)) {
      return `${key} の値が不正です`;
    }
  }
  if (input.calories === 0 && !isAllZeroNutrition(input)) {
    return "カロリーは正数で入力するか、食事未記録として空にしてください";
  }
  return null;
}
