import type { RecipeItem } from "@/lib/supabase/types";
import { parseStrictNumber } from "@/lib/utils/parseNumber";

export const MENU_GRAMS = { min: 1, max: 9999 };
export const MENU_AMOUNT_ERROR = "単位を確認し、同じ食品の合計を含めて分量を1〜9999の範囲で入力してください（小数可）。";

/** 単位が欠けた旧形式だけがg。未知の値や明示的なnullは置き換えが必要。 */
export function menuUnit(item: Pick<RecipeItem, "unit">) {
  if (item.unit === undefined) return "g";
  return item.unit === "g" || item.unit === "mL" ? item.unit : null;
}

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
  const totals = new Map<string, RecipeItem>();
  for (const item of items) {
    if (!item || typeof item.name !== "string" || !item.name.trim() || !validMenuAmount(item.amount)) return false;
    const previous = totals.get(item.name);
    const unit = menuUnit(item);
    if (!unit || (previous && menuUnit(previous) !== unit)) return false;
    const amount = addMenuAmounts(previous?.amount ?? 0, item.amount);
    if (!validMenuAmount(amount)) return false;
    totals.set(item.name, { name: item.name, amount, unit });
  }
  return true;
}
