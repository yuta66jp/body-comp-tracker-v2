"use client";

import { useState, useSyncExternalStore } from "react";
import type { RecipeNutrition } from "@/lib/recipes";

export const columns = [
  ["name", "名前"], ["calories", "kcal"], ["protein", "P (g)"], ["fat", "F (g)"], ["carbs", "C (g)"],
] as const;
type SortKey = typeof columns[number][0];
type SortDir = "asc" | "desc";
type Kind = "単品" | "料理" | "セット";
type Values = { [K in keyof RecipeNutrition]: number | null } | null;
const desktop = "(min-width: 768px)";
function subscribe(resize: () => void) {
  const media = window.matchMedia?.(desktop);
  media?.addEventListener("change", resize);
  return () => media?.removeEventListener("change", resize);
}

export function normalizeSearch(text: string) {
  return text.normalize("NFKC").trim().toLowerCase().replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 96));
}

export function matchesName(name: string, search: string) {
  if (!search) return true;
  const text = normalizeSearch(name);
  return normalizeSearch(search).split(/\s+/).every(word => text.includes(word));
}

interface Item { name: string; category?: string | null; is_archived?: boolean }
const compare = new Intl.Collator("ja", { numeric: true }).compare;
const control = "min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-2 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

export function useCatalog<T extends Item>(items: T[], kind: Kind, values: (item: T) => Values) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [showArchived, setArchived] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [anchor, setAnchor] = useState(0);
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia?.(desktop).matches ?? true, () => true);
  const size = wide ? 15 : 7;
  const categories = Array.from(new Set(items.map(item => item.category || ""))).sort(compare);
  // 「未分類」等と同名のカテゴリも、指定なしや空のカテゴリとは区別する。
  if (filter && !categories.includes(filter.slice(1))) setFilter("");
  const archived = items.filter(item => item.is_archived).length;
  const current = items.filter(item => matchesName(item.name, query)
    && (!filter || filter === ":" + (item.category || "")) && (showArchived || !item.is_archived));
  const sorted = current.map(item => ({ item, totals: values(item) })).sort((a, b) => {
    const byName = compare(a.item.name, b.item.name);
    const direction = sortDir === "asc" ? 1 : -1;
    if (sortKey === "name") return byName * direction;
    const av = a.totals?.[sortKey];
    const bv = b.totals?.[sortKey];
    if (av == null || bv == null) return av == null ? (bv == null ? byName : 1) : -1;
    return direction * (av - bv) || byName;
  });
  const count = sorted.length;
  if (anchor > 0 && anchor >= count) setAnchor(Math.max(0, count - 1));
  const start = Math.floor(anchor / size) * size;
  const visible = sorted.slice(start, start + size).map(row => row.item);
  const active = !!(query.trim() || filter || showArchived);
  function clear() {
    setQuery("");
    setFilter("");
    setArchived(false);
    setAnchor(0);
  }

  function sort(key: SortKey, dir?: SortDir) {
    setSortDir(dir ?? (key === sortKey ? (sortDir === "asc" ? "desc" : "asc") : key === "name" ? "asc" : "desc"));
    setSortKey(key);
    setAnchor(0);
  }

  function controls(register?: (name: string) => void) {
    const label = kind + "名で検索";
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 md:flex md:flex-wrap">
          <input type={kind === "単品" ? "text" : "search"} aria-label={label} placeholder={label} value={query}
            onChange={e => { setQuery(e.target.value); setAnchor(0); }} className={control + " col-span-3 w-full px-3 md:w-72"} />
          {kind === "単品" && (
            <select aria-label="カテゴリで絞り込み" className={control + " md:max-w-40"} value={filter}
              onChange={e => { setFilter(e.target.value); setAnchor(0); }}>
              <option value="">すべて</option>
              {categories.map(cat => <option key={cat} value={":" + cat}>{cat || "未分類"}</option>)}
            </select>
          )}
          {kind === "料理" && (
            <label className="flex min-h-11 items-center gap-1 text-xs">
              <input type="checkbox" checked={showArchived} onChange={e => { setArchived(e.target.checked); setAnchor(0); }} />
              非表示を含む ({archived})
            </label>
          )}
          <select aria-label="並び順" value={sortKey + ":" + sortDir} className={control + (kind === "セット" ? " col-span-2" : "") + " md:hidden"}
            onChange={e => { const [key, dir] = e.target.value.split(":"); sort(key as SortKey, dir as SortDir); }}>
            {columns.flatMap(([key, text]) => (["asc", "desc"] as const).map(dir => (
              <option key={key + dir} value={key + ":" + dir}>{text} {dir === "asc" ? "↑" : "↓"}</option>
            )))}
          </select>
          <span className="ml-auto text-right text-xs text-slate-600 dark:text-slate-300">
            {!active && <span className="hidden md:inline">{count}件　</span>}{kind === "単品" ? "100gあたり" : kind === "料理" ? "1食あたり" : "1セット合計"}
          </span>
        </div>
        {kind !== "単品" && <div className="hidden items-center gap-4 md:flex" aria-label="並び順">
          {columns.map(([key, text]) => <button type="button" key={key} onClick={() => sort(key)} aria-pressed={sortKey === key}
            className="py-2 text-sm">{text}{key === sortKey ? (sortDir === "asc" ? " ↑" : " ↓") : ""}</button>)}
        </div>}
        {active && <div className="flex flex-wrap items-center gap-3 text-sm">
          <span aria-live="polite">{count}件</span>
          <button type="button" className="min-h-11 underline" onClick={clear}>条件を解除</button>
          {!count && query.trim() && register && (
            <button type="button" className="min-h-11 text-blue-700 underline dark:text-blue-300" onClick={() => register(query.trim())}>この名前で登録</button>
          )}
        </div>}
      </div>
    );
  }
  const pager = count > 0 && (
    <div className="flex items-center justify-center gap-3 text-xs text-slate-600 dark:text-slate-300">
      <button type="button" className="min-h-11 min-w-11 disabled:opacity-40" disabled={!start} onClick={() => setAnchor(start - size)}>前へ</button>
      <span aria-live="polite">{start + 1}〜{start + visible.length}件 / {count}件</span>
      <button type="button" className="min-h-11 min-w-11 disabled:opacity-40" disabled={start + size >= count} onClick={() => setAnchor(start + size)}>次へ</button>
    </div>
  );
  return { visible, active, controls, pager, sortKey, sortDir, sort, wide };
}
