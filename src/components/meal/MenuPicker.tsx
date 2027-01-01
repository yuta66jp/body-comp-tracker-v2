"use client";

import { formatNutrient } from "@/lib/utils/nutritionPrecision";
import { useState, useMemo } from "react";
import { Search, ChevronRight } from "lucide-react";
import { useMenuList } from "@/lib/hooks/useMenuList";
import type { FoodMaster } from "@/lib/supabase/types";
import { resolveMenu } from "./resolveMenu";
import type { CartItem } from "./Cart";

interface MenuPickerProps {
  foods: FoodMaster[];
  onAddSet: (items: CartItem[]) => void;
}

export function MenuPicker({ foods, onAddSet }: MenuPickerProps) {
  const { data: menus = [], isLoading, isValidating, error } = useMenuList();
  const [query, setQuery] = useState("");

  const foodMap = useMemo(
    () => new Map(foods.map((f) => [f.name, f])),
    [foods]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return menus;
    return menus.filter((m) => m.name.toLowerCase().includes(q));
  }, [menus, query]);

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-slate-500" size={16} />
        <input
          type="text"
          placeholder="セットメニューを検索..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
        />
      </div>

      {error ? (
        <p role="alert">セットメニューを取得できませんでした。</p>
      ) : isLoading || isValidating ? (
        <p role="status" className="py-4 text-center text-sm text-gray-400 dark:text-slate-500">セットの内容を確認中...</p>
      ) : filtered.length === 0 ? (
        <p className="py-4 text-center text-sm text-gray-400 dark:text-slate-500">
          {menus.length === 0 ? "セットメニューが未登録です（食品DBから追加できます）" : "該当なし"}
        </p>
      ) : (
        <ul className="max-h-56 overflow-y-auto rounded-lg border border-gray-100 bg-white dark:border-slate-700 dark:bg-slate-900">
          {filtered.map((menu) => {
            const { items, missing, mismatched, totals } = resolveMenu(menu.recipe, foodMap);
            const canAdd = totals !== null;
            return (
              <li
                key={menu.name}
                className="flex items-center justify-between border-b border-gray-50 px-3 py-2 last:border-0 hover:bg-gray-50 dark:border-slate-700/60 dark:hover:bg-slate-800"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800 dark:text-slate-200">{menu.name}</p>
                  <p className="text-xs text-gray-400 dark:text-slate-500">
                    {canAdd
                      ? `${items.length} 品 | 計 ${formatNutrient(totals.calories, 0)} kcal`
                      : missing.length > 0 ? `追加できません。見つからない食品：${missing.join("、")}`
                      : !mismatched.length && (menu.recipe.length ? "材料の分量を確認してください" : "食品が未登録です")}
                  </p>
                  {mismatched.length > 0 && <p className="break-words text-xs text-amber-700 dark:text-amber-300">
                    単位が一致しません：{mismatched.join("、")}
                  </p>}
                  {!canAdd && <p className="text-xs">食品DBでセットの材料と分量を修正してください。</p>}
                </div>
                <button
                  disabled={!canAdd}
                  onClick={() => { if (canAdd) onAddSet(items); }}
                  className="ml-3 flex flex-shrink-0 items-center gap-1 rounded-full bg-amber-500 px-3 py-1 text-xs font-medium text-white hover:bg-amber-600 disabled:opacity-50 dark:bg-amber-700 dark:hover:bg-amber-600"
                >
                  まとめて追加
                  <ChevronRight size={12} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
