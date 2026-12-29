"use client";

import { useState, useMemo } from "react";
import { Search, ChevronRight } from "lucide-react";
import { useMenuList } from "@/lib/hooks/useMenuList";
import type { FoodMaster } from "@/lib/supabase/types";
import { calcCartTotals, type CartItem } from "./Cart";

interface MenuPickerProps {
  foods: FoodMaster[];
  onAddSet: (items: CartItem[]) => void;
}

export function MenuPicker({ foods, onAddSet }: MenuPickerProps) {
  const { data: menus = [], isLoading, error } = useMenuList();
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

  function resolveMenu(menu: (typeof menus)[number]) {
    const missing: string[] = [];
    const amounts = new Map<string, number>();
    for (const { name, amount } of menu.recipe) {
      amounts.set(name, (amounts.get(name) ?? 0) + amount);
    }
    const items: CartItem[] = [];
    for (const [name, grams] of amounts) {
      const food = foodMap.get(name);
      if (food) items.push({ kind: "regular", food, grams });
      else missing.push(name);
    }
    return { items, missing };
  }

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
      ) : isLoading ? (
        <p className="py-4 text-center text-sm text-gray-400 dark:text-slate-500">読み込み中...</p>
      ) : filtered.length === 0 ? (
        <p className="py-4 text-center text-sm text-gray-400 dark:text-slate-500">
          {menus.length === 0 ? "セットメニューが未登録です（食品DBから追加できます）" : "該当なし"}
        </p>
      ) : (
        <ul className="max-h-56 overflow-y-auto rounded-lg border border-gray-100 bg-white dark:border-slate-700 dark:bg-slate-900">
          {filtered.map((menu) => {
            const { items, missing } = resolveMenu(menu);
            const canAdd = items.length > 0 && missing.length === 0;
            return (
              <li
                key={menu.name}
                className="flex items-center justify-between border-b border-gray-50 px-3 py-2 last:border-0 hover:bg-gray-50 dark:border-slate-700/60 dark:hover:bg-slate-800"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800 dark:text-slate-200">{menu.name}</p>
                  <p className="text-xs text-gray-400 dark:text-slate-500">
                    {canAdd
                      ? `${items.length} 品 | 計 ${calcCartTotals(items).calories} kcal`
                      : missing.length > 0 ? `追加できません。見つからない食品：${missing.join("、")}` : "食品が未登録です"}
                  </p>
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
