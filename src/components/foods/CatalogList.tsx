"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CookingPot, Layers } from "lucide-react";
import { FoodCategoryMark } from "@/lib/foodCategories";
import { columns, type useCatalog } from "./useCatalog";
import { displayNutrient } from "./foodConversion";
import { FoodsDialog } from "./FoodsDialog";
import { foodUnit, type FoodUnit } from "@/lib/foodNutrition";
import type { RecipeNutrition } from "@/lib/recipes";

type Kind = "単品" | "料理" | "セット";
type Data = { name: string; category?: string | null; unit?: FoodUnit; is_archived?: boolean };
type Totals = { [K in keyof RecipeNutrition]: number | null } | null;
const colors = {
  calories: "font-semibold", protein: "text-blue-700 dark:text-blue-300",
  fat: "text-amber-800 dark:text-amber-300", carbs: "text-emerald-700 dark:text-emerald-300",
};
const numeric = ["calories", "protein", "fat", "carbs"] as const;
const pfc = [["protein", "P"], ["fat", "F"], ["carbs", "C"]] as const;
const actionClass = "flex min-h-11 w-full items-center rounded-lg px-4 text-left text-sm hover:bg-slate-100 focus-visible:ring-2 disabled:opacity-40 dark:hover:bg-slate-700";

function Mark({ kind, category = "" }: { kind: Kind; category?: string }) {
  if (kind === "単品") return <FoodCategoryMark category={category} className="max-[350px]:hidden" />;
  const [Icon, style] = kind === "料理" ? [CookingPot, "bg-orange-100 text-orange-800"] as const
    : [Layers, "bg-indigo-100 text-indigo-800"] as const;
  return <span aria-hidden="true" className={"grid size-7 shrink-0 place-items-center rounded-lg max-[350px]:hidden dark:brightness-90 " + style}><Icon size={16} /></span>;
}

interface ListProps<T extends Data> {
  kind: Kind;
  catalog: ReturnType<typeof useCatalog<T>>;
  empty: string;
  values: (item: T) => Totals;
  description: (item: T) => string;
  detail: (item: T, close: () => void) => ReactNode;
  disabled?: boolean;
  edit?: (item: T) => void;
  copy?: (item: T) => void;
  remove: (item: T) => void;
}

function RowActions({ name, children }: { name: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function toggle() {
    if (open) return close();
    setOpen(true);
  }
  useLayoutEffect(() => {
    if (open) {
      const box = popup.current;
      if (!box) return;
      if (box.getBoundingClientRect().bottom > window.innerHeight - 72) {
        box.style.bottom = "100%";
        box.style.top = "auto";
      }
      box.querySelector("button")?.focus({ preventScroll: true });
    }
  }, [open]);

  return (
    <div className="relative" onBlur={event => {
      if (open && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (event.key === "Escape" && open) { event.preventDefault(); close(); }
    }}>
      <button ref={trigger} type="button" aria-label={name + "の操作"} aria-expanded={open} onClick={toggle}
        className="grid min-h-11 w-11 place-items-center rounded-lg md:min-h-[42px] text-lg font-bold hover:bg-slate-100 dark:hover:bg-slate-700">…</button>
      {open && <>
        <div aria-hidden="true" className="fixed inset-0 z-30" onPointerDown={close} />
        <div ref={popup} onClick={close} role="group" aria-label={name + "の操作一覧"}
          className="absolute right-0 top-full z-40 max-h-[45dvh] w-40 overflow-auto rounded-xl border border-slate-200 bg-white p-1 text-slate-800 shadow-lg dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
          {children}
        </div>
      </>}
    </div>
  );
}

export function CatalogList<T extends Data>({ kind, catalog, empty, values, description, detail, disabled, edit, copy, remove }: ListProps<T>) {
  const savedRow = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (catalog.highlight) {
      savedRow.current?.focus({ preventScroll: true });
      savedRow.current?.scrollIntoView?.({ block: "center" });
    }
  }, [catalog.highlight]);
  const [selected, setSelected] = useState<T | null>(null);
  const { sort, sortKey, sortDir, visible } = catalog;
  const close = () => setSelected(null);

  function actions(item: T, full: boolean) {
    const last = kind === "料理" ? (item.is_archived ? "再表示" : "非表示") : "削除";
    function action(label: string, run: (item: T) => void, danger = false) {
      return <button type="button" aria-label={item.name + (label === "材料を修正" ? "の" : "を") + label} disabled={disabled}
        onMouseDown={event => event.preventDefault()} className={actionClass + (danger ? " text-rose-700 dark:text-rose-300" : "")}
        onClick={() => { if (!full) close(); run(item); }}>{label}</button>;
    }
    return <>
      {full && action("詳しく見る", setSelected)}
      {edit && action(kind === "セット" && !values(item) ? "材料を修正" : "編集", edit)}
      {copy && action("複製", copy)}
      {full && action(last, remove, last !== "再表示")}
    </>;
  }

  function row(item: T) {
    const totals = values(item);
    const mark = <Mark kind={kind} category={item.category ?? ""} />;
    const name = <button ref={catalog.highlight === item.name ? savedRow : undefined} type="button" aria-label={item.name + "の詳細"} onClick={() => setSelected(item)}
      className="min-w-0 text-left font-medium focus:bg-blue-100 dark:focus:bg-blue-950 [overflow-wrap:anywhere] hover:text-blue-700 hover:underline dark:hover:text-blue-300">{item.name}</button>;
    const tag = kind === "単品" ? <span className="whitespace-nowrap rounded bg-slate-100 px-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">100{foodUnit(item)}</span>
      : item.is_archived ? <span className="text-xs text-slate-500 dark:text-slate-300">非表示</span>
      : !totals && <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">要修正</span>;
    const menu = <RowActions name={item.name}>{actions(item, true)}</RowActions>;
    if (catalog.wide) return (
      <tr key={item.name} className="border-t border-slate-100 hover:bg-blue-50/50 dark:border-slate-800 dark:hover:bg-slate-800">
        <td className="pl-4 pr-2"><div className="flex items-center gap-2.5">{mark}<div className="flex min-w-0 flex-wrap items-center gap-1.5">{name}{tag}</div></div></td>
        <td className="px-2 text-xs text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">{description(item)}</td>
        {numeric.map(key => <td key={key} className={"px-3 text-right [overflow-wrap:anywhere] " + colors[key]}>{displayNutrient(totals?.[key])}</td>)}
        <td>{menu}</td>
      </tr>
    );
    return (
      <li key={item.name} className="flex min-h-16 items-center gap-2 py-2 pl-3">
        {mark}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-1">
            {name}<span className="shrink-0 font-semibold">{displayNutrient(totals?.calories)} <span className="text-xs font-normal">kcal</span></span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            {tag}{kind !== "単品" && <span>{description(item)}</span>}
            {pfc.map(([key, label]) => <span key={key} className={colors[key]}>{label} {displayNutrient(totals?.[key])}g</span>)}
          </div>
        </div>
        {menu}
      </li>
    );
  }
  const totals = selected && values(selected);
  return (
    <div className="order-5 text-sm tabular-nums text-slate-800 dark:text-slate-100">
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
        {!visible.length ? <p className="p-8 text-center text-slate-600 dark:text-slate-300">{empty}</p>
          : catalog.wide ? <table className="w-full table-fixed border-separate border-spacing-0 text-left [&_td]:border-t [&_td]:border-slate-100 dark:[&_td]:border-slate-800">
            <thead className="text-xs text-slate-600 dark:text-slate-300">
              <tr className="bg-slate-50 dark:bg-slate-800">
                {columns.flatMap(([key, title]) => {
                  const dir = key === sortKey ? (sortDir === "asc" ? "ascending" : "descending") : "none";
                  const th = <th key={key} aria-sort={dir} className={key === "name" ? "rounded-tl-2xl pl-4" : "w-[12%] pr-3 text-right"}>
                    <button type="button" className="min-h-10 w-full [text-align:inherit]" onClick={() => sort(key)}>
                      {key === "name" ? (kind === "単品" ? "食品名" : kind + "名") : title} <span aria-hidden="true">{dir === "none" ? "↕" : sortDir === "asc" ? "↑" : "↓"}</span>
                    </button>
                  </th>;
                  return key === "name" ? [th, <th key="meta" className="w-[14%] px-2">{kind === "単品" ? "カテゴリ" : "品数"}</th>] : [th];
                })}
                <th className="w-11 rounded-tr-2xl"><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>{visible.map(row)}</tbody>
          </table> : <ul className="divide-y divide-slate-100 dark:divide-slate-800">{visible.map(row)}</ul>}
        {catalog.pager}
      </div>
      {selected && <FoodsDialog title={selected.name} onClose={close}>
        <div className="space-y-4 [overflow-wrap:anywhere]">
          <p>{description(selected)} ・ {kind === "単品" ? "100" + foodUnit(selected) + "あたり" : kind === "料理" ? "1食あたり" : "1セット合計"}</p>
          <p className="flex flex-wrap gap-3 font-semibold">
            <span>{displayNutrient(totals?.calories)} kcal</span>
            {pfc.map(([key, label]) => <span key={key} className={colors[key]}>{label} {displayNutrient(totals?.[key])}g</span>)}
          </p>
          {detail(selected, close)}
          <div className="flex gap-2 border-t border-slate-200 pt-2 dark:border-slate-600">{actions(selected, false)}</div>
        </div>
      </FoodsDialog>}
    </div>
  );
}
