"use client";

import { useContext, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { categoryFilter, categoryLabel, categoryOptions } from "@/lib/foodCategories";
import type { FoodMaster } from "@/lib/supabase/types";
import { matchesName } from "./useCatalog";
import { displayNutrient } from "./foodConversion";
import { foodUnit } from "@/lib/foodNutrition";
import { RegisterIngredient } from "./FoodsControls";

export interface IngredientPickerHandle {
  focus: (options?: { clearCategory?: boolean }) => void;
  focusAfterCancel: () => void;
}

interface PickerProps {
  label: string;
  foods: FoodMaster[];
  selected: string;
  query: string;
  onQuery: (query: string) => void;
  onSelect: (name: string) => void;
  amount: RefObject<HTMLInputElement | null>;
  input: RefObject<IngredientPickerHandle | null>;
}

export function IngredientPicker({ label, foods, selected, query, onQuery, onSelect, amount, input }: PickerProps) {
  const register = useContext(RegisterIngredient);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [index, setIndex] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [category, setCategory] = useState("");
  const categories = categoryOptions(foods);
  if (category && !categories.some(cat => categoryFilter(cat.id) === category)) setCategory("");
  const matches = foods.filter(food => matchesName(food.name, query));
  const rows = category ? matches.filter(food => categoryFilter(food.category) === category) : matches;
  const active = Math.min(index, rows.length - 1);
  const open = expanded && !selected;

  useImperativeHandle(input, () => ({
    focus(options) {
      if (options?.clearCategory) setCategory("");
      field.current?.focus();
    },
    focusAfterCancel() {
      field.current?.focus();
      // 全候補が開くと、次に押すボタンがフォーカス移動時にずれる。
      setExpanded(false);
      setIndex(0);
    },
  }), []);

  useLayoutEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => { amount.current?.focus(); amount.current?.select(); });
    return () => cancelAnimationFrame(frame);
  }, [selected, amount]);

  function select(name: string) {
    onQuery("");
    onSelect(name);
    setExpanded(false);
  }

  function changeCategory(value: string) {
    setCategory(value);
    setIndex(0);
    onSelect("");
  }

  return <>
    {categories.length > 0 && (
      <select aria-label="材料のカテゴリ" value={category} onChange={event => changeCategory(event.target.value)}
        className="col-span-full min-h-11 max-w-full justify-self-start rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-600 dark:bg-slate-800">
        <option value="">すべて</option>
        {categories.map(cat => <option key={cat.id} value={categoryFilter(cat.id)}>{categoryLabel(cat)}</option>)}
      </select>
    )}
    <div className="col-span-full min-w-0 space-y-1 sm:col-span-1" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
    }}>
      <label className="block text-xs" htmlFor={id}>{label}</label>
      <input id={id} ref={field} type="text" role="combobox" autoComplete="off" placeholder="食品名で検索"
        aria-expanded={open} aria-autocomplete="list" aria-controls={open ? id + "-results" : undefined}
        aria-activedescendant={open && active >= 0 ? id + "-" + active : undefined}
        value={selected || query} onFocus={() => setExpanded(true)} onClick={() => setExpanded(true)}
        className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-600 dark:bg-slate-800"
        onChange={event => { onSelect(""); onQuery(event.target.value); setExpanded(true); setIndex(0); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && open) {
            event.preventDefault();
            setExpanded(false);
          } else if (event.key === "Enter") {
            event.preventDefault();
            const row = rows[active];
            if (open && row) select(row.name);
            else if (selected) amount.current?.focus();
          } else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && rows.length) {
            event.preventDefault();
            setExpanded(true);
            const next = open ? (active + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length : 0;
            setIndex(next);
            results.current?.children[next]?.scrollIntoView?.({ block: "nearest" });
          }
        }} />
      {open && <div className="rounded-xl border border-slate-200 bg-white text-sm dark:border-slate-600 dark:bg-slate-800">
        <div ref={results} role="listbox" aria-label="食品の候補" id={id + "-results"} className="max-h-44 overflow-y-auto overscroll-contain">
          {rows.map((food, i) => (
            <button type="button" tabIndex={-1} role="option" id={id + "-" + i} aria-selected={i === active}
              key={food.name} onMouseDown={event => event.preventDefault()} onClick={() => select(food.name)}
              className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-2 px-3 py-1 text-left hover:bg-slate-100 aria-selected:bg-blue-50 dark:hover:bg-slate-700 dark:aria-selected:bg-blue-950">
              <span className="min-w-0 [overflow-wrap:anywhere]">{food.name}</span>
              <span className="text-xs">{displayNutrient(food.calories)} kcal / 100{foodUnit(food)}</span>
            </button>
          ))}
        </div>
        {!rows.length && <div className="p-2 text-xs">
          {matches.length ? "他のカテゴリに候補があります。" : "該当する単品がありません。"}
          {category && <button type="button" className="block min-h-11 underline" onMouseDown={event => event.preventDefault()}
            onClick={() => { changeCategory(""); field.current?.focus(); }}>絞り込みを解除</button>}
          {!matches.length && query.trim() && register && (
            <button type="button" className="block min-h-11 font-medium text-blue-700 underline dark:text-blue-300"
              onMouseDown={event => event.preventDefault()} onClick={() => register(query.trim(), name => { setCategory(""); select(name); })}>この名前で単品を登録</button>
          )}
        </div>}
      </div>}
    </div>
  </>;
}
