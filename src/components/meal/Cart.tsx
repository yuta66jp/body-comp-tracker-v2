"use client";

import { Trash2 } from "lucide-react";
import { foodUnit } from "@/lib/foodNutrition";
import { addMenuAmounts } from "@/lib/schemas/menuAmount";
import type { FoodMaster } from "@/lib/supabase/types";
import { calcRecipeNutrition, NUTRIENT_KEYS, positiveRecipeAmount, recipeCartKey } from "@/lib/recipes";
import type { Recipe } from "@/lib/recipes";

/**
 * 食品DB未登録の一時食品。
 * - grams: 表示用の数量（単位未指定はg）
 * - calories / protein / fat / carbs: 今回の摂取分の値
 * - tempId: セッション内の一意識別子（同名食品を複数追加できるようにするため）
 */
export interface TempFoodItem {
  tempId: string;
  name: string;
  unit?: "g" | "mL";
  grams: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
}

/**
 * CartItem は通常食品（food_master 由来）と一時食品の discriminated union。
 * - kind: "regular" — grams は追加時の食品の単位で扱う数量。再取得で入れ替えない。
 * - kind: "temp"    — その日だけの一時食品。栄養値はユーザーが直接入力した摂取量そのもの。
 * - kind: "recipe"  — 材料スナップショットを保持する料理。食数を掛けて1行単位で丸める。
 */
export type CartItem =
  | { kind: "regular"; food: FoodMaster; grams: number; gramsInput?: string }
  | { kind: "recipe"; recipe: Recipe; servings: number; servingsInput?: string }
  | { kind: "temp"; food: TempFoodItem };

/** 一括追加も全行確認する。追加中に単位や栄養値が変わっていたらカートは元のまま。 */
export function mergeCartFoods(current: CartItem[], additions: CartItem[]) {
  const items = [...current];
  for (const item of additions) {
    if (item.kind !== "regular") continue;
    const { food } = item;
    const index = items.findIndex(row => row.kind === "regular" && row.food.name === food.name);
    const previous = items[index];
    if (previous?.kind !== "regular") {
      items.push(item);
      continue;
    }
    if (foodUnit(previous.food) !== foodUnit(food) || NUTRIENT_KEYS.some(key => previous.food[key] !== food[key])) {
      return { error: `「${food.name}」の単位または栄養値が変わりました。カートから外して選び直してください。` };
    }
    if (!validGrams(previous)) return { error: `「${food.name}」の数量を修正してください。` };
    items[index] = { ...previous, gramsInput: undefined, grams: addMenuAmounts(previous.grams, item.grams) };
  }
  return { items };
}

export function isValidRecipeCartItem(item: Extract<CartItem, { kind: "recipe" }>): boolean {
  const servings = positiveRecipeAmount(item.servingsInput ?? String(item.servings));
  return servings !== null && NUTRIENT_KEYS.every((key) => Number.isFinite(calcRecipeNutrition(item.recipe.ingredients, servings)[key]));
}

export function addRecipeToCart(items: CartItem[], recipe: Recipe): CartItem[] {
  const key = recipeCartKey(recipe);
  const index = items.findIndex((item) => item.kind === "recipe" && recipeCartKey(item.recipe) === key);
  if (index < 0) return [...items, { kind: "recipe", recipe, servings: 1 }];
  return items.map((item, i) => i === index && item.kind === "recipe" ? { kind: "recipe", recipe: item.recipe, servings: item.servings + 1 } : item);
}

interface CartProps {
  items: CartItem[];
  onChange: (items: CartItem[]) => void;
}

function calcNutrient(food: FoodMaster, grams: number, key: keyof Pick<FoodMaster, "calories" | "protein" | "fat" | "carbs">) {
  return Math.round(((food[key] ?? 0) * grams) / 100);
}

export function calcCartItemCalories(item: CartItem): number {
  if (item.kind === "recipe") return calcRecipeNutrition(item.recipe.ingredients, item.servings, true).calories;
  if (item.kind === "regular") {
    return calcNutrient(item.food, item.grams, "calories");
  }
  return item.food.calories;
}

interface IndexedCartItem {
  item: CartItem;
  index: number;
}

function sortCartItemEntriesByCalories(items: CartItem[]): IndexedCartItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const calorieDifference = calcCartItemCalories(b.item) - calcCartItemCalories(a.item);
      return calorieDifference || a.index - b.index;
    });
}

export function sortCartItemsByCalories(items: CartItem[]): CartItem[] {
  return sortCartItemEntriesByCalories(items).map(({ item }) => item);
}

export function calcCartTotals(items: CartItem[]) {
  return items.reduce(
    (acc, item) => {
      if (item.kind === "regular") {
        return {
          calories: acc.calories + calcNutrient(item.food, item.grams, "calories"),
          protein:  acc.protein  + calcNutrient(item.food, item.grams, "protein"),
          fat:      acc.fat      + calcNutrient(item.food, item.grams, "fat"),
          carbs:    acc.carbs    + calcNutrient(item.food, item.grams, "carbs"),
        };
      } else if (item.kind === "recipe") {
        const nutrition = calcRecipeNutrition(item.recipe.ingredients, item.servings, true);
        return {
          calories: acc.calories + nutrition.calories,
          protein: acc.protein + nutrition.protein,
          fat: acc.fat + nutrition.fat,
          carbs: acc.carbs + nutrition.carbs,
        };
      } else {
        // 一時食品: ユーザーが入力した摂取量をそのまま合算する
        return {
          calories: acc.calories + item.food.calories,
          protein:  acc.protein  + item.food.protein,
          fat:      acc.fat      + item.food.fat,
          carbs:    acc.carbs    + item.food.carbs,
        };
      }
    },
    { calories: 0, protein: 0, fat: 0, carbs: 0 }
  );
}

/**
 * 編集完了（blur）時に grams 文字列を正規化して確定値を返す。
 *
 * - 空文字・空白のみ・NaN・不正文字列 → fallback（編集前の値に戻す）
 * - 負数 → 0 にクランプ
 * - 有効な数値 → そのまま使用（小数も許容）
 *
 * @param raw     input から受け取った文字列
 * @param fallback 不正値の場合に使う元の grams 値
 */
export function normalizeGrams(raw: string, fallback: number): number {
  if (raw.trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, parsed);
}

export function validGrams(item: Extract<CartItem, { kind: "regular" }>) {
  const grams = Number(item.gramsInput ?? item.grams);
  return Number.isFinite(grams) && grams > 0 && grams <= 9999;
}

export function Cart({ items, onChange }: CartProps) {
  const totals = calcCartTotals(items);
  const sortedItems = sortCartItemEntriesByCalories(items);

  // 入力中の文字列も親で保持し、開閉後の確認表と数量欄を一致させる。
  function changeGrams(index: number, raw: string) {
    onChange(items.map((item, i) => i === index && item.kind === "regular"
      ? { ...item, gramsInput: raw, grams: normalizeGrams(raw, item.grams) } : item));
  }

  function remove(index: number) {
    onChange(items.filter((_, i) => i !== index));
  }

  if (items.length === 0) {
    return (
      <p className="py-4 text-center text-sm text-gray-400 dark:text-slate-500">
        食品を追加してください
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {sortedItems.map(({ item, index }) => {
          if (item.kind === "recipe") {
            const nutrition = calcRecipeNutrition(item.recipe.ingredients, item.servings, true);
            const valid = isValidRecipeCartItem(item);
            return (
              <li key={recipeCartKey(item.recipe)} className="rounded-lg border border-emerald-200 bg-white px-3 py-2 dark:border-emerald-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <details>
                      <summary className="cursor-pointer break-words text-sm font-medium text-slate-800 dark:text-slate-100">{item.recipe.name}<span className="ml-1 text-xs text-emerald-600">料理</span></summary>
                      <ul className="my-2 space-y-1 text-xs text-slate-500">{item.recipe.ingredients.map((ingredient) => <li key={ingredient.name}>{ingredient.name}：{ingredient.grams}{foodUnit(ingredient)} / 1食</li>)}</ul>
                      {item.recipe.note && <p className="mb-2 whitespace-pre-wrap break-words text-xs text-slate-500">{item.recipe.note}</p>}
                    </details>
                    <p className="text-xs text-slate-500">{nutrition.calories} kcal · P {nutrition.protein}g F {nutrition.fat}g C {nutrition.carbs}g</p>
                  </div>
                  <label className="flex items-center gap-1 text-xs text-slate-500">
                    <span className="sr-only">{item.recipe.name}の食数</span>
                    <input type="number" inputMode="decimal" step="any" value={item.servingsInput ?? item.servings} aria-label={`${item.recipe.name}の食数`} aria-invalid={!valid}
                      onChange={(event) => {
                        const raw = event.target.value;
                        const servings = positiveRecipeAmount(raw);
                        onChange(items.map((row, i) => i === index ? { ...item, servings: servings ?? item.servings, servingsInput: raw } : row));
                      }}
                      className="w-20 rounded border border-slate-200 px-2 py-2.5 text-right text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />食
                  </label>
                  <button type="button" onClick={() => remove(index)} aria-label={`${item.recipe.name}をカートから削除`} className="p-2 text-slate-400 hover:text-rose-500"><Trash2 size={15} /></button>
                </div>
                {!valid && <p role="alert" className="mt-1 text-xs text-rose-600">食数は計算できる範囲の0より大きい数値で入力してください</p>}
              </li>
            );
          }
          if (item.kind === "regular") {
            return (
              <li key={`regular-${item.food.name}`} className="flex items-center gap-2 rounded-lg border border-gray-100 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                <div className="flex-1 min-w-0">
                  <p className="truncate text-sm font-medium text-gray-800 dark:text-slate-100">{item.food.name}</p>
                  <p className="text-xs text-gray-400 dark:text-slate-500">
                    {calcNutrient(item.food, item.grams, "calories")} kcal &nbsp;|&nbsp;
                    P {calcNutrient(item.food, item.grams, "protein")}g&nbsp;
                    F {calcNutrient(item.food, item.grams, "fat")}g&nbsp;
                    C {calcNutrient(item.food, item.grams, "carbs")}g
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={9999}
                    step="any"
                    aria-label={`${item.food.name}の数量 (${foodUnit(item.food)})`}
                    aria-invalid={!validGrams(item)}
                    value={item.gramsInput ?? item.grams}
                    onChange={(e) => changeGrams(index, e.target.value)}
                    className="w-20 rounded border border-gray-200 px-2 py-2.5 text-right text-sm outline-none focus:border-blue-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <span className="text-xs text-gray-400">{foodUnit(item.food)}</span>
                </div>
                <button
                  onClick={() => remove(index)}
                  className="ml-1 p-2 text-gray-300 hover:text-rose-500 dark:text-slate-600 dark:hover:text-rose-400"
                  aria-label="削除"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            );
          } else {
            // 一時食品: 栄養値は入力済み固定値。grams は表示のみ。
            return (
              <li key={`temp-${item.food.tempId}`} className="flex items-center gap-2 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 dark:border-amber-700/50 dark:bg-amber-900/20">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-medium text-gray-800 dark:text-slate-100">{item.food.name}</p>
                    <span className="flex-shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-amber-200 text-amber-800 dark:bg-amber-800/50 dark:text-amber-300">一時</span>
                  </div>
                  <p className="text-xs text-gray-400 dark:text-slate-500">
                    {item.food.calories} kcal &nbsp;|&nbsp;
                    P {item.food.protein}g&nbsp;
                    F {item.food.fat}g&nbsp;
                    C {item.food.carbs}g
                    {item.food.grams > 0 && <>&nbsp;·&nbsp;{item.food.grams}{item.food.unit ?? "g"}</>}
                  </p>
                </div>
                <button
                  onClick={() => remove(index)}
                  className="ml-1 p-2 text-gray-300 hover:text-rose-500 dark:text-slate-600 dark:hover:text-rose-400"
                  aria-label="削除"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            );
          }
        })}
      </ul>

      {/* 合計行 */}
      <div className="rounded-lg bg-blue-50 px-4 py-3 text-sm dark:bg-blue-900/30">
        <div className="flex items-center justify-between font-semibold text-gray-700 dark:text-slate-200">
          <span>合計</span>
          <span className="text-base">{totals.calories.toLocaleString()} kcal</span>
        </div>
        <div className="mt-1 flex gap-4 text-xs text-gray-500 dark:text-slate-400">
          <span>P <b>{totals.protein}</b>g</span>
          <span>F <b>{totals.fat}</b>g</span>
          <span>C <b>{totals.carbs}</b>g</span>
        </div>
      </div>
    </div>
  );
}
