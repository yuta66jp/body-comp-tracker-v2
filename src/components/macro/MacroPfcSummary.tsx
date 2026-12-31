"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { PfcKcalRatio } from "@/lib/utils/calcMacro";
import { pfcSeries } from "./macroMetrics";

export function MacroPfcSummary({ ratio, days }: { ratio: PfcKcalRatio | null; days: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const p = ratio?.proteinPct ?? 0;
  const pf = p + (ratio?.fatPct ?? 0);
  return (
    <section aria-label="PFCバランス" className="flex min-w-0 flex-col rounded-2xl max-md:rounded-b-none md:col-start-2 md:row-start-1 border border-slate-200 bg-white px-3 text-slate-900 md:p-3 lg:p-4 md:shadow-sm xl:p-5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <h2 className="text-base font-semibold">
        <span className="hidden md:inline">PFCバランス</span>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
          className="flex min-h-12 w-full items-center justify-between gap-2 text-left text-[15px] md:hidden">
          PFCバランス
          {ratio && !open && (
            <span aria-hidden className="ml-auto flex h-2 w-1/3 max-w-32 overflow-hidden rounded-full">
              {pfcSeries.map(s => <span key={s.key} className={s.color} style={{ width: ratio[s.key] + "%" }} />)}
            </span>
          )}
          <ChevronDown size={18} aria-hidden className={open ? "rotate-180" : ""} />
        </button>
      </h2>
      <div id={id} className={`${open ? "flex" : "hidden"} flex-1 flex-wrap items-center justify-evenly gap-3 pb-4 md:flex md:py-4 lg:gap-5`}>
        {ratio ? (
          <>
            <div className="grid aspect-square w-[clamp(105px,14vw,170px)] shrink-0 place-items-center rounded-full [--p:#447df3] [--f:#eca62f] [--c:#14af93] dark:[--p:#679bff] dark:[--f:#f1b353] dark:[--c:#33c7a7]"
              style={{ backgroundImage: `conic-gradient(var(--p) 0 ${p}%, var(--f) ${p}% ${pf}%, var(--c) ${pf}% 100%)` }}>
              <span className="grid aspect-square w-[76%] place-content-center rounded-full bg-white text-center text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                対象<strong className="mt-0.5 text-lg text-slate-800 dark:text-slate-100">{days}日</strong>
              </span>
            </div>
            <dl aria-label="PFCの熱量比" className="flex min-w-[9rem] max-w-48 flex-1 flex-col gap-3 tabular-nums lg:gap-5">
              {pfcSeries.map(s => (
                <div key={s.key} className="flex flex-wrap items-center justify-between gap-x-2">
                  <dt className="flex items-center gap-1.5 text-xs text-slate-700 lg:text-[13px] dark:text-slate-200">
                    <span aria-hidden className={`size-2.5 rounded-full ${s.color}`} />{s.label}
                  </dt>
                  <dd className="text-lg font-semibold">{ratio[s.key]}<span className="ml-0.5 text-xs">%</span></dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">3項目が揃い、換算熱量が正の日がないため、熱量比を算出できません。</p>
        )}
      </div>
    </section>
  );
}
