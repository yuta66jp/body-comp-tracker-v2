"use client";

import { useContext, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { FoodMaster } from "@/lib/supabase/types";
import { matchesName } from "./useCatalog";
import { displayNutrient } from "./foodConversion";
import { RegisterIngredient } from "./FoodsControls";

export interface IngredientPickerHandle {
  focus: () => void;
  focusAfterCancel: () => void;
}

interface PickerProps {
  label: string;
  foods: FoodMaster[];
  category?: string;
  selected: string;
  query: string;
  onQuery: (query: string) => void;
  onSelect: (name: string) => void;
  amount: RefObject<HTMLInputElement | null>;
  input: RefObject<IngredientPickerHandle | null>;
}

export function IngredientPicker({ label, foods, category, selected, query, onQuery, onSelect, amount, input }: PickerProps) {
  const register = useContext(RegisterIngredient);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [index, setIndex] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const matches = foods.filter(food => matchesName(food.name, query));
  const rows = category ? matches.filter(food => food.category === category) : matches;
  const active = Math.min(index, rows.length - 1);
  const open = expanded && !selected;

  useImperativeHandle(input, () => ({
    focus: () => field.current?.focus(),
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

  return (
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
              <span className="text-xs">{displayNutrient(food.calories)} kcal / 100g</span>
            </button>
          ))}
        </div>
        {!rows.length && <div className="p-2 text-xs">
          {matches.length ? "他のカテゴリに候補があります。絞り込みを解除してください。" : "該当する単品がありません。"}
          {!matches.length && query.trim() && register && (
            <button type="button" className="block min-h-11 font-medium text-blue-700 underline dark:text-blue-300"
              onMouseDown={event => event.preventDefault()} onClick={() => register(query.trim(), select)}>この名前で単品を登録</button>
          )}
        </div>}
      </div>}
    </div>
  );
}
