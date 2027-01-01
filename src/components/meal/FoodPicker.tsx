"use client";

import { formatNutrient } from "@/lib/utils/nutritionPrecision";
import { useState, useMemo, type ReactNode } from "react";
import { Search, Plus, Check } from "lucide-react";
import { categoryFilter, categoryLabel, categoryOptions, FoodCategoryMark } from "@/lib/foodCategories";
import { matchesName } from "@/components/foods/useCatalog";
import { useFoodList } from "@/lib/hooks/useFoodList";
import { MenuPicker } from "./MenuPicker";
import { RecipePicker } from "./RecipePicker";
import type { Recipe } from "@/lib/recipes";
import type { FoodMaster } from "@/lib/supabase/types";
import type { CartItem } from "./Cart";
import { foodUnit } from "@/lib/foodNutrition";

interface FoodPickerProps {
  cartItems: CartItem[];
  onAdd: (food: FoodMaster) => boolean;
  onAddSet: (items: CartItem[]) => void;
  tempForm: ReactNode;
  onAddRecipe: (recipe: Recipe) => void;
}

type Tab = "single" | "recipe" | "set" | "temp";

export function FoodPicker({ cartItems, onAdd, onAddSet, tempForm, onAddRecipe }: FoodPickerProps) {
  const { data: foods = [], isLoading, isValidating, error: foodError, mutate } = useFoodList();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("single");
  const [category, setCategory] = useState<string | null>(null);
  // 追加済み一時フィードバック: food.name → true の Set（1.2秒後に自動解除）
  const [recentlyAdded, setRecentlyAdded] = useState<Set<string>>(new Set());

  // カートから外した場合や保存を終えた場合は、すぐに改めて追加できる。
  const pending = new Set(cartItems.flatMap(item =>
    item.kind === "regular" && recentlyAdded.has(item.food.name) ? [item.food.name] : []
  ));

  const handleAdd = (food: FoodMaster) => {
    if (!onAdd(food)) return;
    setRecentlyAdded((prev) => new Set([...prev, food.name]));
    setTimeout(() => {
      setRecentlyAdded((prev) => {
        const next = new Set(prev);
        next.delete(food.name);
        return next;
      });
    }, 1200);
  };

  // 再取得で選択中の分類が消えた場合も、条件を確認して解除できるようにする。
  const categories = useMemo(() => categoryOptions(category === null ? foods : [...foods, { category }]), [foods, category]);
  const filtered = useMemo(() => foods.filter(food =>
    (category === null || categoryFilter(food.category) === categoryFilter(category)) && matchesName(food.name, query)
  ), [foods, query, category]);

  const TAB_LABELS: Record<Tab, string> = {
    single: "単品",
    recipe: "料理",
    set: "セット",
    temp: "一時",
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {/* 単品 / 料理 / セット / 一時食品 タブ */}
      <div role="tablist" className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-600 dark:bg-slate-800">
        {(["single", "recipe", "set", "temp"] as Tab[]).map((t) => (
          <button
            key={t}
            id={`foodpicker-tab-${t}`}
            role="tab"
            aria-selected={tab === t}
            aria-controls={`foodpicker-panel-${t}`}
            onClick={() => { setTab(t); setQuery(""); setCategory(null); }}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
              tab === t
                ? "bg-white text-slate-800 shadow-sm dark:bg-slate-700 dark:text-slate-100"
                : "text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
            }`}
          >
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>

      {tab === "recipe" ? (
        <div role="tabpanel" id="foodpicker-panel-recipe" aria-labelledby="foodpicker-tab-recipe">
          <RecipePicker onAdd={onAddRecipe} />
        </div>
      ) : tab === "set" ? (
        <div role="tabpanel" id="foodpicker-panel-set" aria-labelledby="foodpicker-tab-set">
          {foodError ? (
            <p role="alert">食品一覧を取得できませんでした。再読み込みしてください。</p>
          ) : isLoading || isValidating ? (
            <p role="status">食品一覧を読み込み中...</p>
          ) : (
            <MenuPicker foods={foods} onAddSet={onAddSet} />
          )}
        </div>
      ) : tab === "temp" ? (
        <div role="tabpanel" id="foodpicker-panel-temp" aria-labelledby="foodpicker-tab-temp">
          {tempForm}
        </div>
      ) : (
        <div role="tabpanel" id="foodpicker-panel-single" className="min-w-0" aria-labelledby="foodpicker-tab-single">
        <>
          {/* 検索ボックス */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
            <input
              type="text"
              aria-label="食品名で検索"
              placeholder="食品名で検索..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none transition-colors focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-700 dark:placeholder:text-slate-500"
            />
          </div>

          {/* カテゴリフィルター */}
          {categories.length > 0 && (
            <div role="group" aria-label="食品のカテゴリ" className="my-1.5 flex max-w-full gap-1.5 overflow-x-auto p-1">
              {[null, ...categories].map(cat => (
                <button
                  key={cat ? categoryFilter(cat.id) : ""}
                  type="button"
                  onClick={() => setCategory(cat?.id ?? null)}
                  aria-pressed={category === (cat?.id ?? null)}
                  className="flex min-h-11 max-w-full shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 aria-pressed:bg-blue-600 aria-pressed:text-white dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600 dark:aria-pressed:bg-blue-600 dark:aria-pressed:text-white"
                >
                  {cat && <FoodCategoryMark category={cat.id} />}
                  <span className="min-w-0 [overflow-wrap:anywhere]">{cat ? categoryLabel(cat) : "すべて"}</span>
                </button>
              ))}
            </div>
          )}

          {/* 食品リスト */}
          {foodError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm text-rose-700 dark:text-rose-300">
              食品一覧を取得できませんでした。
              <button type="button" disabled={isValidating} onClick={() => void mutate()}
                className="min-h-11 px-2 font-medium underline disabled:opacity-60">
                {isValidating ? "再試行中..." : "再試行"}
              </button>
            </div>
          ) : isLoading ? (
            <p role="status" className="py-4 text-center text-sm text-slate-500 dark:text-slate-400">食品一覧を読み込み中...</p>
          ) : filtered.length === 0 ? (
            <p role="status" className="py-4 text-center text-sm text-slate-500 dark:text-slate-400">
              <span>{foods.length === 0 ? "食品が未登録です。食品データベースから登録できます。" : "該当なし"}</span>
              {(category !== null || query.trim()) && <button type="button" className="ml-2 min-h-11 underline"
                onClick={() => { setCategory(null); setQuery(""); }}>条件を解除</button>}
            </p>
          ) : (
            <ul className="max-h-56 overflow-y-auto rounded-xl border border-slate-100 bg-white dark:border-slate-700 dark:bg-slate-900">
              {filtered.map((food) => (
                <li
                  key={food.name}
                  className="flex items-center justify-between border-b border-slate-50 px-3 py-2 last:border-0 hover:bg-slate-50 dark:border-slate-700/60 dark:hover:bg-slate-800"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">{food.name}</p>
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      {formatNutrient(food.calories, 2)} kcal&nbsp;·&nbsp;P {formatNutrient(food.protein, 2)}g F {formatNutrient(food.fat, 2)}g C {formatNutrient(food.carbs, 2)}g / 100{foodUnit(food)}
                    </p>
                  </div>
                  <button
                    disabled={pending.has(food.name)}
                    onClick={() => handleAdd(food)}
                    className={`ml-3 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-white transition-colors ${
                      pending.has(food.name)
                        ? "bg-green-500"
                        : "bg-blue-500 hover:bg-blue-600"
                    }`}
                    aria-label={pending.has(food.name) ? `${food.name}を追加済み` : `${food.name}を追加`}
                  >
                    {pending.has(food.name) ? <Check size={14} /> : <Plus size={14} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
        </div>
      )}
    </div>
  );
}
