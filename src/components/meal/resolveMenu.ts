import { calcCartTotals, type CartItem } from "@/components/meal/Cart";
import { addMenuAmounts, menuUnit, validMenuAmounts } from "@/lib/schemas/menuAmount";
import { foodUnit } from "@/lib/foodNutrition";
import type { FoodMaster, RecipeItem } from "@/lib/supabase/types";

export function combineMenuItems(recipe: RecipeItem[]): RecipeItem[] {
  if (!validMenuAmounts(recipe)) return recipe;
  const combined = new Map<string, RecipeItem>();
  for (const item of recipe) {
    const previous = combined.get(item.name);
    combined.set(item.name, previous ? { ...item, amount: addMenuAmounts(previous.amount, item.amount) } : item);
  }
  return [...combined.values()];
}

export function resolveMenu(recipe: RecipeItem[], foods: Map<string, FoodMaster>) {
  const missing: string[] = [];
  const mismatched: string[] = [];
  const items: CartItem[] = [];
  for (const item of combineMenuItems(recipe)) {
    if (!item) continue;
    const food = foods.get(item.name);
    if (!food) missing.push(item.name);
    else if (menuUnit(item) !== foodUnit(food)) mismatched.push(item.name);
    else items.push({ kind: "regular", food, grams: item.amount });
  }
  if (!recipe.length || missing.length || mismatched.length || !validMenuAmounts(recipe)) {
    return { items: [], missing, mismatched, totals: null };
  }
  return { items, missing, mismatched, totals: calcCartTotals(items) };
}
