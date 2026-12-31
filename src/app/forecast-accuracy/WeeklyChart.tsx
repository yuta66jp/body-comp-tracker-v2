"use client";

import { useState } from "react";
import { ChartNoAxesColumn, ChevronLeft, ChevronRight, Flag } from "lucide-react";
import type { Evaluated } from "@/lib/utils/weekMetrics";
import { kg } from "@/lib/utils/weekMetrics";
import { daysBetween } from "@/lib/utils/date";
import { optionClass, panel, range, shortDay } from "./presentation";

const arrow = "grid size-11 shrink-0 place-items-center rounded-full border border-slate-200 disabled:opacity-35 dark:border-slate-700";
const names: Record<string, string> = { travel: "旅行", cheat: "チート" };

export function WeeklyChart({ points, chosen, onChoose }: {
  points: Evaluated[]; chosen: string | null; onChoose: (id: string) => void;
}) {
  const [lines, setLines] = useState(false);
  const index = Math.max(0, points.findIndex(p => p.week.id === chosen));
  const active = points[index];
  if (!active) return null;
  const offset = Math.max(0, Math.min(index - 5, points.length - 12));
  const shown = points.slice(offset, offset + 12).reverse();
  const y = shown.flatMap(p => lines ? [p.actual, p.prediction] : [p.error]);
  const bound = Math.max(.1, Math.ceil(Math.max(...y.map(Math.abs)) * 10) / 10);
  const low = lines ? Math.floor((Math.min(...y) - .1) * 10) / 10 : -bound;
  const high = lines ? Math.ceil((Math.max(...y) + .1) * 10) / 10 : bound;
  const top = (v: number) => 100 * (high - v) / (high - low);
  const center = (i: number) => (i + .5) * 100 / shown.length;
  const events = active.week.score?.events ?? [];
  return <section className={"@container " + panel} aria-label="週別の推移">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 font-bold"><ChartNoAxesColumn aria-hidden size={20} className="text-blue-600" />週別の推移</h2>
      <div role="group" aria-label="グラフの種類" className="grid w-full grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800 sm:w-auto">
        {["予測のずれ", "予測と実測"].map((label, i) => <button key={label} type="button" className={optionClass}
          aria-pressed={lines === !!i} onClick={() => setLines(!!i)}>{label}</button>)}
      </div>
    </div>
    <div className="my-4 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-slate-600 dark:text-slate-300">
      {lines ? <><span className="flex items-center gap-2"><i className="w-5 border-t-2 border-dashed border-blue-500" />予測</span>
        <span className="flex items-center gap-2"><i className="w-5 border-t-2 border-teal-500" />実測</span></>
        : <><span><i className="mr-1 inline-block size-2 rounded-sm bg-blue-500" />＋ 高め</span>
          <span><i className="mr-1 inline-block size-2 rounded-sm bg-teal-500" />− 低め</span></>}
      <span className="flex items-center gap-1"><Flag size={13} />イベント</span><span className="ml-auto">kg</span>
    </div>
    <div className="@container relative my-6 ml-11 h-44 sm:h-56">
      {[high, (high + low) / 2, low].map(v => <div key={v} style={{ top: top(v) + "%" }}
        className={"absolute inset-x-0 border-t " + (v === 0 ? "border-slate-400" : "border-dashed border-slate-200 dark:border-slate-700")}>
        <span className="absolute right-full mr-2 -translate-y-1/2 whitespace-nowrap text-[0.6875rem] tabular-nums text-slate-600 dark:text-slate-400">
          {v > 0 && !lines ? "+" : ""}{v.toFixed(lines ? 2 : 1)}
        </span></div>)}
      {lines && <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
        {shown.slice(1).map(({ week, prediction, actual }, i) => {
          const previous = shown[i]!;
          if (daysBetween(previous.week.origin, week.origin) !== 7) return null;
          return <g key={week.id} strokeWidth="2.5">
            <line x1={center(i) + "%"} x2={center(i+1) + "%"} stroke="#0d9488" y1={top(previous.actual) + "%"} y2={top(actual) + "%"} />
            <line x1={center(i) + "%"} x2={center(i+1) + "%"} stroke="#3b82f6" strokeDasharray="6 4" y1={top(previous.prediction) + "%"} y2={top(prediction) + "%"} />
          </g>;
        })}
      </svg>}
      <div className="absolute inset-0 flex">
        {shown.map(({ week, error, prediction, actual }, i) => {
          const selected = week.id === active.week.id;
          return <button key={week.id} type="button" aria-pressed={selected}
            aria-label={range(week) + " 予測 " + kg(prediction) + " kg 実測 " + kg(actual) + " kg 差 " + kg(error, true) + " kg"}
            onClick={() => onChoose(week.id)}
            onKeyDown={e => {
              const step = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const next = points[offset + shown.length - 1 - i + step];
              if (next) {
                onChoose(next.week.id);
                requestAnimationFrame(() => document.getElementById("point-" + next.week.id)?.focus({ preventScroll: true }));
              }
            }}
            id={"point-" + week.id}
            className="relative flex min-w-0 flex-1 justify-center rounded-lg hover:bg-blue-400/10 aria-pressed:bg-blue-400/15 aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-blue-500 dark:aria-pressed:ring-blue-300">
            {lines ? [actual, prediction].map((v, j) => <span key={j} style={{ top: top(v) + "%" }}
              className={"absolute size-2 -translate-y-1/2 rounded-full ring-1 ring-white " + (j === 0 ? "bg-teal-600" : "bg-blue-500")} />)
              : <span style={{ top: Math.min(50, top(error)) + "%", height: Math.max(1, Math.abs(50 - top(error))) + "%" }}
                className={"absolute w-[58%] max-w-10 " + (error < 0 ? "rounded-b bg-teal-500" : error === 0 ? "bg-slate-500" : "rounded-t bg-blue-500")} />}
            {!!week.score?.events.length && <Flag size={13} className="absolute -top-4 text-slate-700 dark:text-slate-300" />}
            <span className={"absolute top-full mt-1 text-[0.6875rem] whitespace-nowrap tabular-nums @xl:text-xs " +
              (i % Math.ceil(shown.length / 4) ? "hidden @xl:inline" : i % Math.ceil(shown.length / 2) ? "hidden @min-[11rem]:inline" : "")}>{shortDay(week.week_end)}</span>
          </button>;
        })}
      </div>
    </div>
    <div className="mt-9 flex items-center justify-between @max-[15rem]:grid @max-[15rem]:grid-cols-2 @max-[15rem]:justify-items-center gap-1 rounded-xl bg-slate-50 p-1.5 dark:bg-slate-800 sm:p-3">
      <button type="button" aria-label="前の評価週" className={arrow} disabled={!points[index + 1]}
        onClick={() => onChoose(points[index + 1]!.week.id)}><ChevronLeft size={17} /></button>
      <div aria-live="polite" aria-atomic="true" className="flex min-w-0 flex-1 flex-wrap @max-[15rem]:col-span-full @max-[15rem]:row-start-1 items-center justify-center gap-x-4 gap-y-1 text-xs tabular-nums sm:text-sm">
        <strong className="w-full text-center sm:w-auto">{range(active.week)}</strong>
        <span>予測 {kg(active.prediction)} kg</span><span>実測 {kg(active.actual)} kg</span>
        <strong className={active.error < 0 ? "text-teal-700 dark:text-teal-300" : "text-blue-700 dark:text-blue-300"}>差 {kg(active.error, true)} kg</strong>
        {events.length > 0 && <span>{events.map(e => names[e] ?? e).join("・")}</span>}
      </div>
      <button type="button" aria-label="次の評価週" className={arrow} disabled={!points[index - 1]}
        onClick={() => onChoose(points[index - 1]!.week.id)}><ChevronRight size={17} /></button>
    </div>
  </section>;
}
