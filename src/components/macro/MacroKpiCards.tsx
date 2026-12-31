"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { MacroDetails } from "./MacroDetails";
import type { MacroDay } from "@/lib/utils/calcMacro";
import type { MacroTargetResult } from "@/lib/queries/settings";
import type { MacroKpiData, MacroTargets, MacroDiff } from "@/lib/utils/calcMacro";

interface MacroKpiCardsProps {
  kpi:     MacroKpiData;
  targets: MacroTargetResult;
  diff:    MacroDiff;
  days: MacroDay[];
  emptyReason: string;
}

function DiffBadge({ value, unit }: { value: number | null; unit: string }) {
  if (value === null) return <span className="text-slate-300 dark:text-slate-600">—</span>;
  const sign = value > 0 ? "+" : "";
  const color = value > 0 ? "text-rose-500" : value < 0 ? "text-emerald-600" : "text-slate-400";
  return <span className={`text-sm font-medium ${color}`}>{sign}{value.toLocaleString()} {unit}</span>;
}

function WeekDelta({ curr, prev, unit }: { curr: number | null; prev: number | null; unit: string }) {
  if (curr === null) return <span className="text-xs text-slate-500 dark:text-slate-400">今週のデータなし</span>;
  if (prev === null) return <span className="text-xs text-slate-500 dark:text-slate-400">前週データなし</span>;
  const d = Math.round(curr) - Math.round(prev);
  const sign = d > 0 ? "+" : "";
  const color = d < 0 ? "text-emerald-600" : d > 0 ? "text-rose-500" : "text-slate-400";
  return <span className={`text-xs ${color}`}>前週比 {sign}{d.toLocaleString()} {unit}</span>;
}

export function MacroKpiCards({ kpi, targets, diff, days, emptyReason }: MacroKpiCardsProps) {
  const { weekly, prevWeekly } = kpi;
  const [open, setOpen] = useState(false);
  const id = useId();
  const macros: { key: keyof MacroTargets; label: string; actual: number | null; prevActual: number | null; unit: string }[] = [
    { key: "protein", label: "タンパク質", actual: weekly.avgProtein,  prevActual: prevWeekly.avgProtein,  unit: "g" },
    { key: "fat",     label: "脂質",       actual: weekly.avgFat,      prevActual: prevWeekly.avgFat,      unit: "g" },
    { key: "carbs",   label: "炭水化物",   actual: weekly.avgCarbs,    prevActual: prevWeekly.avgCarbs,    unit: "g" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold">1日平均</h2>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
          className="flex min-h-11 items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          集計の詳細 <ChevronDown aria-hidden size={16} className={open ? "rotate-180" : ""} />
        </button>
      </div>
      {weekly.days === 0 ? <p className="text-sm">{emptyReason}</p> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
          <p className="text-sm font-medium text-gray-500 dark:text-slate-400">週平均カロリー</p>
          <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-slate-300">
            {weekly.avgCalories !== null ? Math.round(weekly.avgCalories).toLocaleString() : "—"}
            <span className="ml-1 text-base font-normal text-gray-400 dark:text-slate-500">kcal</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="text-xs text-gray-400 dark:text-slate-500">
              目標: {targets.calories !== null ? `${targets.calories.toLocaleString()} kcal` : targets.kind === "error" ? "取得不可" : "未設定"}
            </span>
            <DiffBadge value={diff.calories} unit="kcal" />
          </div>
          <div className="mt-1">
            <WeekDelta curr={weekly.avgCalories} prev={prevWeekly.avgCalories} unit="kcal" />
          </div>
          {diff.calories !== null && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              目標差は実績から現在の目標を引いた値です。過去も現在の目標と比較します。
            </p>
          )}
        </div>

        {macros.map(({ key, label, actual, prevActual, unit }) => (
          <div key={key} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
            <p className="text-sm font-medium text-gray-500 dark:text-slate-400">{label}（週平均）</p>
            <p className="mt-2 text-2xl font-bold text-gray-900 dark:text-slate-300">
              {actual !== null ? `${Math.round(actual)}` : "—"}
              <span className="ml-1 text-sm font-normal text-gray-400 dark:text-slate-500">{unit}</span>
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className="text-xs text-gray-400 dark:text-slate-500">
                目標: {targets[key] !== null ? `${targets[key]} ${unit}` : targets.kind === "error" ? "取得不可" : "未設定"}
              </span>
              <DiffBadge value={diff[key]} unit={unit} />
            </div>
            <div className="mt-1">
              <WeekDelta curr={actual} prev={prevActual} unit={unit} />
            </div>
          </div>
        ))}
        </div>
      )}
      <div id={id} hidden={!open}>
        {open && <MacroDetails kpi={kpi} targets={targets} days={days} />}
      </div>
    </div>
  );
}
