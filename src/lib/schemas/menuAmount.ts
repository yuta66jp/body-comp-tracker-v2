import type { RecipeItem } from "@/lib/supabase/types";
import { parseStrictNumber } from "@/lib/utils/parseNumber";

export const MENU_GRAMS = { min: 1, max: 9999 };
export const MENU_AMOUNT_ERROR = "同じ食品の合計を含め、分量は1〜9999 gで入力してください（小数可）。";

export function parseMenuAmount(raw: string) {
  return parseStrictNumber(raw, MENU_GRAMS);
}

export function validMenuAmount(amount: number) {
  return Number.isFinite(amount) && amount >= MENU_GRAMS.min && amount <= MENU_GRAMS.max;
}

/** 同一食品の合算で生じる浮動小数点の端数だけを入力の小数桁に戻す。 */
export function addMenuAmounts(left: number, right: number) {
  const decimals = (value: number) => String(value).split(".")[1]?.length ?? 0;
  return Number((left + right).toFixed(Math.max(decimals(left), decimals(right))));
}

export function validMenuAmounts(items: RecipeItem[]) {
  if (!Array.isArray(items)) return false;
  const totals = new Map<string, number>();
  for (const item of items) {
    if (!item || !validMenuAmount(item.amount)) return false;
    const total = addMenuAmounts(totals.get(item.name) ?? 0, item.amount);
    if (!validMenuAmount(total)) return false;
    totals.set(item.name, total);
  }
  return true;
}
