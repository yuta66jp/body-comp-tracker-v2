"use client";

import { useState, useMemo, type ReactNode } from "react";
import { Search, Plus, Check } from "lucide-react";
import { useFoodList } from "@/lib/hooks/useFoodList";
import { MenuPicker } from "./MenuPicker";
import { RecipePicker } from "./RecipePicker";
import type { Recipe } from "@/lib/recipes";
import type { FoodMaster } from "@/lib/supabase/types";
import type { CartItem } from "./Cart";

interface FoodPickerProps {
  cartItems: CartItem[];
  onAdd: (food: FoodMaster) => void;
  onAddSet: (items: CartItem[]) => void;
  tempForm: ReactNode;
  onAddRecipe: (recipe: Recipe) => void;
}

type Tab = "single" | "recipe" | "set" | "temp";

export function FoodPicker({ cartItems, onAdd, onAddSet, tempForm, onAddRecipe }: FoodPickerProps) {
  const { data: foods = [], isLoading, isValidating, error: foodError, mutate } = useFoodList();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("single");
  const [category, setCategory] = useState<string>("すべて");
  // 追加済み一時フィードバック: food.name → true の Set（1.2秒後に自動解除）
  const [recentlyAdded, setRecentlyAdded] = useState<Set<string>>(new Set());

  // カートから外した場合や保存を終えた場合は、すぐに改めて追加できる。
  const pending = new Set(cartItems.flatMap(item =>
    item.kind === "regular" && recentlyAdded.has(item.food.name) ? [item.food.name] : []
  ));

  const handleAdd = (food: FoodMaster) => {
    onAdd(food);
    setRecentlyAdded((prev) => new Set([...prev, food.name]));
    setTimeout(() => {
      setRecentlyAdded((prev) => {
        const next = new Set(prev);
        next.delete(food.name);
        return next;
      });
    }, 1200);
  };

  // food_master に登録されているカテゴリを動的に取得
  const categories = useMemo(() => {
    const cats = Array.from(
      new Set(foods.map((f) => f.category).filter((c): c is string => !!c))
    ).sort();
    // 再取得後に対象カテゴリがなくなっても「すべて」に戻せるようにする。
    if (category !== "すべて" && !cats.includes(category)) cats.push(category);
    return ["すべて", ...cats];
  }, [foods, category]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let result = foods;

    if (category !== "すべて") {
      result = result.filter((f) => f.category === category);
    }
    if (q) {
      result = result.filter((f) => f.name.toLowerCase().includes(q));
    }
    return result.slice(0, 30);
  }, [foods, query, category]);

  const TAB_LABELS: Record<Tab, string> = {
    single: "単品",
    recipe: "料理",
    set: "セット",
    temp: "一時",
  };

  return (
    <div className="flex flex-col gap-2">
      {/* 単品 / 料理 / セット / 一時食品 タブ */}
      <div role="tablist" className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-600 dark:bg-slate-800">
        {(["single", "recipe", "set", "temp"] as Tab[]).map((t) => (
          <button
            key={t}
            id={`foodpicker-tab-${t}`}
            role="tab"
            aria-selected={tab === t}
            aria-controls={`foodpicker-panel-${t}`}
            onClick={() => { setTab(t); setQuery(""); setCategory("すべて"); }}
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
        <div role="tabpanel" id="foodpicker-panel-single" aria-labelledby="foodpicker-tab-single">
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
          {categories.length > 1 && (
            <div className="mt-1.5 mb-1.5 flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategory(cat)}
                  aria-pressed={category === cat}
                  className={`flex-shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                    category === cat
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-400 dark:hover:bg-slate-600"
                  }`}
                >
                  {cat}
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
              {foods.length === 0 ? "食品が未登録です。食品データベースから登録できます。" : "該当なし"}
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
                      {food.calories} kcal&nbsp;·&nbsp;P {food.protein}g F {food.fat}g C {food.carbs}g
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
