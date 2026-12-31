"use client";

import { useId, useState } from "react";
import { ArrowLeftRight, ChevronDown, Flame, ShieldCheck, Shield, Zap } from "lucide-react";
import { describeBalance, type CurrentPhase } from "@/lib/utils/energyBalance";
import type { TdeeConfidence } from "@/lib/utils/calcTdee";
import { amount, balanceInk } from "./format";

interface Props {
  phase: CurrentPhase | null;
  avgTdee14d: number | null;
  avgTdee: number | null;
  theoreticalTdee: number | null;
  avgCalories: number | null;
  balance: number | null;
  confidence: TdeeConfidence;
  theoreticalWeightChange: number | null;
  measuredWeightChange: number | null;
  interpretation: string;
}

const grades = { high: "信頼度 高", medium: "信頼度 中", low: "信頼度 低", pending: "判定保留", previous: "前回の推定" };

export function TdeeKpiCard(props: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { phase, avgTdee14d, avgCalories, balance, confidence } = props;
  const reliable = confidence.level === "high";
  const Badge = reliable ? ShieldCheck : Shield;
  const ink = balanceInk(balance, phase);
  const metrics = [
    { label: "推定TDEE", period: "14日平均", value: avgTdee14d, icon: Zap, tone: "bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-300" },
    { label: "平均摂取", period: "7日平均", value: avgCalories, icon: Flame, tone: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300" },
    { label: "エネルギー収支", period: "", value: balance, icon: ArrowLeftRight, tone: "bg-slate-100 dark:bg-slate-800 " + ink },
  ];

  return (
    <section aria-label="推定消費量と摂取量" className="rounded-2xl border border-slate-200 bg-white px-4 shadow-sm sm:px-6 dark:border-slate-700 dark:bg-slate-900">
      <div className="relative grid grid-cols-[1fr_auto] sm:grid-cols-3">
        {metrics.map(({ label, period, value, icon: Icon, tone }, i) => (
          <div key={label} role="group" aria-label={label}
            className={`col-span-2 flex flex-wrap items-center justify-between gap-1 sm:col-span-1 sm:my-5 sm:block sm:border-t-0 sm:py-0 ${i === 0 ? "pb-3 pt-4" : "min-h-11 border-t border-slate-100 py-2 sm:border-l sm:pl-5 dark:border-slate-700"}`}>
            <h2 className={`flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 ${i === 0 ? "pr-24 sm:pr-0" : ""}`}>
              <span className={"rounded-lg p-1.5 " + tone}><Icon aria-hidden size={16} /></span>
              {label}
              {period && <span className="text-xs font-normal text-slate-500 dark:text-slate-400">{period}</span>}
            </h2>
            <p className={`flex items-baseline gap-1 tabular-nums sm:mt-2 ${i === 0 ? "mt-1 w-full text-4xl" : "text-xl"} sm:text-3xl lg:text-4xl`}>
              <strong className={`font-semibold tracking-tight ${i === 2 ? ink : "text-slate-900 dark:text-slate-50"}`}>{amount(value, i === 2)}</strong>
              {value !== null && <span className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">kcal/日</span>}
            </p>
          </div>
        ))}
        <span className={`absolute right-0 top-4 flex w-fit items-center gap-1 rounded-full px-2 py-1 text-xs font-medium sm:static sm:col-start-1 sm:row-start-2 sm:self-center ${reliable ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"}`}>
          <Badge aria-hidden size={14} />{grades[confidence.level]}
        </span>
        <div className="col-span-full flex min-h-12 flex-wrap items-center justify-between gap-x-1 border-t border-slate-100 text-xs sm:row-start-2 sm:pl-28 sm:text-sm dark:border-slate-700">
          <span className="text-slate-700 dark:text-slate-200">
            {confidence.level === "previous" && balance !== null ? "前回の収支を表示中" : describeBalance(balance)}
          </span>
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
            className="flex min-h-11 items-center gap-1 font-medium text-blue-700 dark:text-blue-300">
            集計の詳細<ChevronDown aria-hidden size={16} className={open ? "rotate-180" : ""} />
          </button>
        </div>
      </div>
      <div hidden={!open} id={id} className="pb-4 text-sm">
        {open && <>
          <p>推定TDEE・7日平均　{amount(props.avgTdee, false, " kcal/日")}</p>
          <p>設定値からの推定　{amount(props.theoreticalTdee, false, " kcal/日")}</p>
          <p>{confidence.reason}</p>
          <p>予測変化　{props.theoreticalWeightChange ?? "—"} kg　平均体重の変化　{props.measuredWeightChange ?? "—"} kg</p>
          <p>{props.interpretation}</p>
        </>}
      </div>
    </section>
  );
}
