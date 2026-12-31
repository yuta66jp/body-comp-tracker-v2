import { calcCartTotals, type CartItem } from "@/components/meal/Cart";
import { addMenuAmounts, validMenuAmounts } from "@/lib/schemas/menuAmount";
import type { FoodMaster, RecipeItem } from "@/lib/supabase/types";

export function combineMenuItems(recipe: RecipeItem[]): RecipeItem[] {
  if (!validMenuAmounts(recipe)) return recipe;
  const amounts = new Map<string, number>();
  for (const { name, amount } of recipe) {
    amounts.set(name, addMenuAmounts(amounts.get(name) ?? 0, amount));
  }
  return Array.from(amounts, ([name, amount]) => ({ name, amount }));
}

export function resolveMenu(recipe: RecipeItem[], foods: Map<string, FoodMaster>) {
  const missing: string[] = [];
  const items: CartItem[] = [];
  if (!recipe.length || !validMenuAmounts(recipe)) return { items, missing, totals: null };
  for (const { name, amount: grams } of combineMenuItems(recipe)) {
    const food = foods.get(name);
    if (food) items.push({ kind: "regular", food, grams });
    else missing.push(name);
  }
  return { items, missing, totals: missing.length ? null : calcCartTotals(items) };
}
