import { NUTRIENT_KEYS, type RecipeNutrition } from "@/lib/recipes";
import { parseStrictNumber } from "@/lib/utils/parseNumber";

const labels = { calories: "kcal", protein: "P (g)", fat: "F (g)", carbs: "C (g)" };

export function convertFood(input: Record<keyof RecipeNutrition, string>, weight?: string) {
  const grams = weight === undefined ? 100 : parseStrictNumber(weight);
  if (!grams || grams <= 0) {
    return { field: "weight", error: "内容量は0より大きいグラム数を入力してください。" } as const;
  }
  const values: RecipeNutrition = { calories: 0, protein: 0, fat: 0, carbs: 0 };
  for (const field of NUTRIENT_KEYS) {
    const value = parseStrictNumber(input[field], { min: 0 });
    if (value === null) {
      const error = input[field].trim() === "" ? labels[field] + " は必須です"
        : labels[field] + " には 0 以上の数値を入力してください";
      return { field, error };
    }
    values[field] = grams === 100 ? value : value * 100 / grams;
    if (!Number.isFinite(values[field])) return { field, error: labels[field] + " を換算できません。" };
  }
  return { values };
}

export function displayNutrient(value: number | null | undefined) {
  if (value == null) return "—";
  if (value > 0 && value < 0.01) return "<0.01";
  return String(Number(value.toFixed(2)));
}
