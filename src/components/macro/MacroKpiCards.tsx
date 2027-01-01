"use client";

import { addDecimal, formatNutrient, signedNutrient } from "@/lib/utils/nutritionPrecision";
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { MacroTargetResult } from "@/lib/queries/settings";
import type { MacroDay, MacroDiff, MacroKpiData } from "@/lib/utils/calcMacro";
import { MacroDetails } from "./MacroDetails";
import { MacroLabel } from "./MacroLabel";
import { macroMetrics } from "./macroMetrics";

interface MacroKpiCardsProps {
  kpi: MacroKpiData;
  targets: MacroTargetResult;
  diff: MacroDiff;
  days: MacroDay[];
  emptyReason: string;
}

const comparisons = ["目標差", "前7日比"] as const;
const columns = "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(82px,1fr)] items-center gap-x-1 text-right";

export function MacroKpiCards({ kpi, targets, diff, days, emptyReason }: MacroKpiCardsProps) {
  const [comparison, setComparison] = useState<typeof comparisons[number]>("目標差");
  const [open, setOpen] = useState(false);
  const id = useId();
  const { weekly, prevWeekly } = kpi;
  const rows = macroMetrics.map(metric => {
    const average = weekly[metric.average];
    const previous = prevWeekly[metric.average];
    const delta = comparison === "目標差" ? diff[metric.key]
      : average === null || previous === null ? null : addDecimal(average, -previous);
    const reason = average === null ? "対象日の記録なし"
      : comparison === "前7日比" ? "前7日の記録なし"
      : targets.kind === "error" ? "目標の取得不可" : "目標未設定";
    return { metric, average, delta, reason };
  });
  const unavailable = new Set(rows.filter(row => row.delta === null).map(row => row.reason));

  return (
    <section aria-label="1日平均" className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-slate-900 shadow-sm sm:px-5 md:pb-5 md:pt-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-x-3 md:justify-start">
        <h2 className="text-base font-semibold">1日平均</h2>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
          className="flex min-h-11 items-center gap-1 text-[13px] text-slate-600 hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-300">
          集計の詳細 <ChevronDown aria-hidden size={15} className={open ? "rotate-180" : ""} />
        </button>
        {weekly.days > 0 && (
          <div className="ml-auto hidden rounded-xl bg-slate-100 p-1 md:flex dark:bg-slate-800" role="group" aria-label="平均の比較対象">
            {comparisons.map(label => (
              <button key={label} type="button" aria-pressed={comparison === label} onClick={() => setComparison(label)}
                className="min-h-11 rounded-lg px-4 py-2 text-[13px] font-medium text-slate-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm dark:text-slate-300 dark:aria-pressed:bg-slate-700 dark:aria-pressed:text-white">
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {weekly.days === 0 ? <p className="pb-2 text-sm">{emptyReason}</p> : (
        <>
          <div className={`${columns} text-xs text-slate-600 md:hidden dark:text-slate-300`}>
            <span className="text-left">栄養素</span>
            <span>平均</span>
            <label className="relative min-w-0 max-w-full justify-self-end">
              <select aria-label="平均の比較対象" className="min-h-11 max-w-full appearance-none rounded-lg bg-slate-100 pl-1.5 pr-5 font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-100"
                value={comparison} onChange={event => setComparison(event.target.value === "前7日比" ? "前7日比" : "目標差")}>
                {comparisons.map(label => <option key={label}>{label}</option>)}
              </select>
              <ChevronDown aria-hidden size={14} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" />
            </label>
          </div>
          <div className="mt-1 tabular-nums md:mt-3 md:grid md:grid-cols-4">
            {rows.map(({ metric, average, delta, reason }) => (
              <div role="group" aria-label={metric.label + "の1日平均"} key={metric.key}
                className={`${columns} min-h-[42px] border-t border-slate-100 text-[13px] max-[360px]:text-xs md:block md:border-l md:border-t-0 md:pl-[clamp(1rem,3vw,2.75rem)] md:text-left md:first:border-l-0 md:first:pl-0 dark:border-slate-700`}>
                <MacroLabel metric={metric} />
                <div className="text-[17px] leading-tight [overflow-wrap:anywhere] tracking-tight max-[360px]:text-[15px] md:my-1.5 md:text-3xl">
                  {average === null ? "—" : <><strong className="font-semibold">{formatNutrient(average, metric.digits)}</strong> <span className="text-xs text-slate-600 md:text-sm dark:text-slate-300">{metric.unit}</span></>}
                </div>
                <div className="font-medium text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">
                  <span className="sr-only md:not-sr-only md:mr-2 md:text-xs">{comparison}</span>
                  {delta === null ? <span aria-label={reason}>—</span> : `${signedNutrient(delta, metric.digits)} ${metric.unit}`}
                </div>
              </div>
            ))}
          </div>
          {unavailable.size > 0 && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">— は{[...unavailable].join("・")}の項目です。</p>}
        </>
      )}
      <div id={id} hidden={!open}>
        {open && <MacroDetails kpi={kpi} targets={targets} days={days} />}
      </div>
    </section>
  );
}
