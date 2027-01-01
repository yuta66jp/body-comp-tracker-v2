"use client";

import { useRef, useState, type ReactNode } from "react";
import type { MacroTargetResult } from "@/lib/queries/settings";
import { macroMetrics, type TrendMetric } from "./macroMetrics";
import type { MacroDay } from "@/lib/utils/calcMacro";
import { filterMacroDays, type DayFilter } from "./macroDayFilter";
import { MacroDayDetail } from "./MacroDayDetail";
import { MacroStackedChart } from "./MacroStackedChart";
import { MacroDailyTable } from "./MacroDailyTable";

interface Props {
  data: MacroDay[];
  targets: MacroTargetResult;
  balance: ReactNode;
  bulkStart: string | null;
  weekAvailable?: boolean;
}

export function MacroExplorer(props: Props) {
  const [open, setOpen] = useState(false);
  const [metric, setMetric] = useState<TrendMetric>("calories");
  const [duration, setDuration] = useState(7);
  return <WeekExplorer key={props.data.at(-1)?.fullDate} {...props} open={open} toggle={() => setOpen(!open)} duration={duration} metric={metric}
    setDuration={setDuration} setMetric={setMetric} />;
}

function WeekExplorer({ data, targets, balance, bulkStart, weekAvailable = true, open, toggle, metric, duration, setDuration, setMetric }: Props & {
  open: boolean;
  toggle: () => void;
  metric: TrendMetric;
  duration: number;
  setDuration: (days: number) => void;
  setMetric: (metric: TrendMetric) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const days = data.slice(-duration);
  const fromList = useRef(false);
  const [manualPage, setPage] = useState<number | null>(null);
  const [choice, setChoice] = useState<DayFilter>("すべての日");
  const filter = (choice === "タンパク質が目標未満" && targets.protein === null) ||
    (choice === "週平均に採用した日" && !weekAvailable) ? "すべての日" : choice;
  const newest = filterMacroDays([...days].reverse(), filter, targets.protein);
  const position = newest.findIndex(d => d.fullDate === selected);
  const lastPage = Math.max(0, Math.ceil(newest.length / 7) - 1);
  const page = Math.min(manualPage ?? Math.max(0, Math.floor(position / 7)), lastPage);
  const changeFilter = (next: DayFilter) => {
    setChoice(next);
    setPage(0);
  };
  const select = (date: string, list = false) => {
    fromList.current = list;
    setPage(null);
    setSelected(date);
    if (list) requestAnimationFrame(() => document.getElementById("macro-day-detail")?.focus({ preventScroll: true }));
  };
  const index = days.findIndex(d => d.fullDate === selected);
  const day = days[index];
  const close = () => {
    setSelected(null);
    setPage(page);
    if (!day) return;
    const row = fromList.current && open ? document.getElementById("macro-row-" + day.fullDate) : null;
    (row ?? document.getElementById("macro-bar-" + day.fullDate))?.focus();
  };
  const move = (offset: number) => {
    const next = days[index + offset];
    if (!next) return;
    // 端に着くと操作中のボタンが無効になる。フォーカスを詳細内に残す。
    if (index + offset === 0 || index + offset === days.length - 1) {
      document.getElementById("macro-day-detail")?.focus({ preventScroll: true });
    }
    setPage(null);
    setSelected(next.fullDate);
  };
  const resize = (size: number) => {
    if (!data.slice(-size).some(d => d.fullDate === selected)) setSelected(null);
    setPage(0);
    setDuration(size);
  };
  const start = days[0]?.fullDate;
  const end = days.at(-1)?.fullDate;
  if (!start || !end || !data.some(d => d.calories !== null)) return null;
  const hasIntake = days.some(d => d.calories !== null);
  return (
    <div className={`grid grid-cols-[minmax(0,1fr)] gap-3 md:gap-4 ${balance ? "md:grid-cols-[minmax(0,1.6fr)_minmax(288px,1fr)]" : ""}`}>
      <section aria-label="摂取量の推移" className="min-w-0 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-slate-900 shadow-sm max-[361px]:py-2 md:p-5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-1.5 max-[361px]:gap-1">
          <h2 className="mr-auto text-[15px] font-semibold md:text-base">摂取量の推移</h2>
          <select aria-label="推移を表示する指標" value={metric} onChange={e => setMetric(e.target.value as TrendMetric)}
            className="min-h-11 max-w-full rounded-lg border border-slate-200 bg-white px-1.5 text-[13px] max-[361px]:px-1 dark:border-slate-600 dark:bg-slate-800">
            {macroMetrics.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
            <option value="ratio">PFC構成比</option>
          </select>
          <select aria-label="推移と日別内訳の期間" value={duration} onChange={e => resize(Number(e.target.value))}
            className="min-h-11 max-w-full rounded-lg border border-slate-200 bg-white px-1 text-[13px] dark:border-slate-600 dark:bg-slate-800">
            {[7, 14, 30, 60].map(n => <option key={n} value={n}>{n}日間</option>)}
          </select>
        </div>
        {duration !== 7 && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{start.replaceAll("-", "/")} 〜 {end.replaceAll("-", "/")}</p>}
        {!hasIntake && duration > 7 && (
          <p className="py-3 text-sm text-slate-600 dark:text-slate-300">選択した期間に栄養の記録はありません。</p>
        )}
        {hasIntake && <MacroStackedChart data={days} metric={metric} targets={targets} bulkStart={bulkStart}
          selected={selected} onSelect={select} onClose={close} />}
      </section>
      {day && (
        <MacroDayDetail day={day} metric={metric} targets={targets} first={index === 0}
          last={index === days.length - 1} move={move} close={close} />
      )}
      {balance}
      <div className={balance ? "col-span-full -mt-3 max-md:[&>section]:rounded-t-none max-md:[&>section]:border-t-0 md:mt-0" : "col-span-full"}>
        <MacroDailyTable
          weekLabel={weekAvailable ? `${data.at(-7)?.fullDate ?? start}〜${end}（${bulkStart ? "現行の増量計画 " + bulkStart + "以降" : "全記録"}）` : null}
          filter={filter} onFilter={changeFilter} days={newest} targets={targets} open={open}
          toggle={toggle} page={page} setPage={setPage} selected={selected} onSelect={date => select(date, true)} />
      </div>
    </div>
  );
}
