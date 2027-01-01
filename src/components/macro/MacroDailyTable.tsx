"use client";

import { addDecimal, formatNutrient, signedNutrient } from "@/lib/utils/nutritionPrecision";
import { useId } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { dayFilters, type DayFilter } from "./macroDayFilter";
import type { MacroTargetResult } from "@/lib/queries/settings";
import type { MacroDay } from "@/lib/utils/calcMacro";
import { nutritionStateLabels } from "@/lib/utils/nutritionRecord";
import { dayLabel } from "./MacroDayDetail";
import { macroMetrics } from "./macroMetrics";

interface Props {
  days: MacroDay[];
  weekLabel?: string | null;
  targets: MacroTargetResult;
  filter: DayFilter;
  onFilter: (filter: DayFilter) => void;
  open: boolean;
  toggle: () => void;
  selected: string | null;
  onSelect: (date: string) => void;
  page: number;
  setPage: (page: number) => void;
}

export function MacroDailyTable({ days, weekLabel, targets, filter, onFilter, open, toggle, selected, onSelect, page, setPage }: Props) {
  const id = useId();
  const count = Math.ceil(days.length / 7);
  const rows = days.slice(page * 7, (page + 1) * 7);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white px-3 text-slate-900 shadow-sm md:px-5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <h2>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle}
          className="flex min-h-12 w-full items-center justify-between gap-2 text-left text-[15px] font-semibold md:min-h-14 md:text-base">
          日別の内訳 <ChevronDown size={18} className={open ? "rotate-180" : ""} aria-hidden />
        </button>
      </h2>
      <div id={id} hidden={!open}>
        {open && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              <select aria-label="日別の絞り込み" value={filter} onChange={e => onFilter(e.target.value as DayFilter)}
                className="min-h-11 max-w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-slate-600 dark:bg-slate-800">
                {dayFilters.map(label => (
                  <option key={label} disabled={label === "週平均に採用した日" ? weekLabel === null : label === "タンパク質が目標未満" && targets.protein === null}>{label}</option>
                ))}
              </select>
              <span role="status">{days.length}件</span>
              {filter !== "すべての日" && (
                <button type="button" className="min-h-11 px-2 font-medium text-blue-700 dark:text-blue-300"
                  onClick={() => onFilter("すべての日")}>絞り込みを解除</button>
              )}
            </div>
            {targets.protein === null && (
              <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">
                タンパク質の目標{targets.kind === "error" ? "を取得できない" : "が未設定の"}ため、目標未満の絞り込みは使えません。
              </p>
            )}
            {filter === "週平均に採用した日" && (
              <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">
                {weekLabel}のカロリー平均に含む日です。入力中や計画対象外の日は含みません。
              </p>
            )}
            {(filter === "確定済み・旧記録" || filter === "タンパク質が目標未満") && (
              <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">
                期間内の確定済み・旧記録が対象です。増量計画の対象外の日も含み、理由を各行に表示します。
              </p>
            )}
            {days.length === 0 ? (
              <p className="pb-5 text-sm">該当する日はありません。</p>
            ) : (
              <table aria-label="日別の栄養" className="mb-2 block w-full text-[13px] tabular-nums md:table md:text-right md:text-sm">
                <thead className="sr-only text-xs text-slate-600 md:not-sr-only dark:text-slate-300">
                  <tr>
                    {["日付", "状態", "カロリー", "目標差", "P (g)", "F (g)", "C (g)"].map(label => (
                      <th key={label} scope="col" className="py-2 font-medium first:text-left">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="block md:table-row-group">
                  {rows.map(day => {
                    const active = day.fullDate === selected;
                    const delta = day.calories !== null && targets.calories !== null && !day.draft
                      ? addDecimal(day.calories, -targets.calories) : null;
                    return (
                      <tr key={day.fullDate} className={`relative grid grid-cols-3 items-center gap-x-1 gap-y-1 border-t border-slate-100 py-2 md:table-row dark:border-slate-700 ${active
                        ? "bg-blue-50 dark:bg-blue-950" : "hover:bg-slate-50 dark:hover:bg-slate-800"}`}>
                        <th className="col-span-2 text-left font-medium" scope="row">
                          <button type="button" id={`macro-row-${day.fullDate}`}
                            aria-label={`${dayLabel(day)}を表示`} aria-pressed={active} onClick={() => onSelect(day.fullDate)}
                            className="inline-flex items-center gap-1 text-blue-700 after:absolute after:inset-0 md:min-h-11 dark:text-blue-300">
                            {dayLabel(day)} {active && <Check size={16} aria-hidden />}
                          </button>
                        </th>
                        <td className="col-span-2 col-start-1 row-start-2 text-xs text-slate-600 dark:text-slate-300">
                          {nutritionStateLabels[day.state]}
                          {day.draft ? "（週平均の対象外）" : day.excluded ? `（${day.excluded}）` : ""}
                        </td>
                        <td className="col-start-3 row-start-1 text-right font-semibold [overflow-wrap:anywhere]">
                          {day.calories === null ? "—" : <>{formatNutrient(day.calories, 0)} <small>kcal</small></>}
                        </td>
                        <td className="col-start-3 row-start-2 text-right text-xs [overflow-wrap:anywhere] text-slate-600 dark:text-slate-300">
                          {delta === null ? "—" : <><span className="sr-only">目標差 </span>{signedNutrient(delta, 0)} kcal</>}
                        </td>
                        {macroMetrics.slice(1).map(m => (
                          <td key={m.key} className="row-start-3 text-xs [overflow-wrap:anywhere] md:text-sm">
                            <span className="text-slate-500 md:hidden dark:text-slate-400">{m.key[0]?.toUpperCase()} </span>
                            {day[m.key] === null ? "—" : <>{formatNutrient(day[m.key], m.digits)}<span className="md:hidden"> g</span></>}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {count > 1 && (
              <nav aria-label="日別のページ" className="flex items-center justify-center gap-3 pb-2 text-sm">
                <button aria-label="新しい7日" type="button" className="grid size-11 place-items-center disabled:opacity-30"
                  disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={18} aria-hidden /></button>
                <span aria-live="polite">{page + 1} / {count} ページ</span>
                <button aria-label="古い7日" type="button" className="grid size-11 place-items-center disabled:opacity-30"
                  disabled={page + 1 === count} onClick={() => setPage(page + 1)}><ChevronRight size={18} aria-hidden /></button>
              </nav>
            )}
          </>
        )}
      </div>
    </section>
  );
}
