import { NUTRIENT_KEYS, type RecipeNutrition } from "@/lib/recipes";
import type { FoodUnit } from "@/lib/foodNutrition";
import { parseStrictNumber } from "@/lib/utils/parseNumber";

const labels = { calories: "kcal", protein: "P (g)", fat: "F (g)", carbs: "C (g)" };

export function convertFood(input: Record<keyof RecipeNutrition, string>, weight?: string, unit: FoodUnit = "g") {
  const amount = weight === undefined ? 100 : parseStrictNumber(weight);
  if (!amount || amount <= 0) {
    return { field: "weight", error: "表示量は0より大きい数値を入力してください。" } as const;
  }
  const values: RecipeNutrition = { calories: 0, protein: 0, fat: 0, carbs: 0 };
  const label = weight === undefined ? undefined : { amount, unit, ...values };
  for (const field of NUTRIENT_KEYS) {
    const value = parseStrictNumber(input[field], { min: 0 });
    if (value === null) {
      const error = input[field].trim() === "" ? labels[field] + " は必須です"
        : labels[field] + " には 0 以上の数値を入力してください";
      return { field, error };
    }
    if (label) label[field] = value;
    values[field] = amount === 100 ? value : value * 100 / amount;
    if (!Number.isFinite(values[field])) return { field, error: labels[field] + " を換算できません。" };
  }
  return { values, label };
}

export function displayNutrient(value: number | null | undefined) {
  if (value == null) return "—";
  if (value > 0 && value < 0.01) return "<0.01";
  return String(Number(value.toFixed(2)));
}
