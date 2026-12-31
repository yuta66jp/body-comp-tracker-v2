"use client";

import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { MacroTargetResult } from "@/lib/queries/settings";
import { macroMetrics, type TrendMetric } from "./macroMetrics";
import type { MacroDay } from "@/lib/utils/calcMacro";
import { MacroDayDetail } from "./MacroDayDetail";
import { MacroStackedChart } from "./MacroStackedChart";
import { MacroDailyTable } from "./MacroDailyTable";

interface Props {
  data: MacroDay[];
  targets: MacroTargetResult;
  balance: ReactNode;
  bulkStart: string | null;
}

function DailyPages({ days, targets }: { days: MacroDay[]; targets: MacroTargetResult }) {
  const [page, setPage] = useState(0);
  const count = Math.ceil(days.length / 7);
  const rows = [...days].reverse().slice(page * 7, (page + 1) * 7);
  return (
    <div>
      <MacroDailyTable data={rows} calTarget={targets.calories} />
      {count > 1 && (
        <nav aria-label="日別のページ" className="flex items-center justify-center gap-3 text-sm">
          <button aria-label="新しい7日" type="button" className="grid size-11 place-items-center disabled:opacity-30"
            disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={18} aria-hidden /></button>
          <span aria-live="polite">{page + 1} / {count} ページ</span>
          <button aria-label="古い7日" type="button" className="grid size-11 place-items-center disabled:opacity-30"
            disabled={page + 1 === count} onClick={() => setPage(page + 1)}><ChevronRight size={18} aria-hidden /></button>
        </nav>
      )}
    </div>
  );
}

export function MacroExplorer(props: Props) {
  const [metric, setMetric] = useState<TrendMetric>("calories");
  const [duration, setDuration] = useState(7);
  return <WeekExplorer key={props.data.at(-1)?.fullDate} {...props} duration={duration} metric={metric}
    setDuration={setDuration} setMetric={setMetric} />;
}

function WeekExplorer({ data, targets, balance, bulkStart, metric, duration, setDuration, setMetric }: Props & {
  metric: TrendMetric;
  duration: number;
  setDuration: (days: number) => void;
  setMetric: (metric: TrendMetric) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const days = data.slice(-duration);
  const index = days.findIndex(d => d.fullDate === selected);
  const day = days[index];
  const close = () => {
    setSelected(null);
    if (day) document.getElementById("macro-bar-" + day.fullDate)?.focus();
  };
  const move = (offset: number) => {
    const next = days[index + offset];
    if (!next) return;
    // 端に着くと操作中のボタンが無効になる。フォーカスを詳細内に残す。
    if (index + offset === 0 || index + offset === days.length - 1) {
      document.getElementById("macro-day-detail")?.focus({ preventScroll: true });
    }
    setSelected(next.fullDate);
  };
  const resize = (size: number) => {
    if (!data.slice(-size).some(d => d.fullDate === selected)) setSelected(null);
    setDuration(size);
  };
  const start = days[0]?.fullDate;
  const end = days.at(-1)?.fullDate;
  if (!start || !end || !data.some(d => d.calories !== null)) return null;
  const hasIntake = days.some(d => d.calories !== null);
  return (
    <>
      <div className={balance ? "grid gap-4 md:grid-cols-[minmax(0,1.6fr)_minmax(288px,1fr)]" : ""}>
        <section aria-label="摂取量の推移" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm md:p-5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="mr-auto text-[15px] font-semibold md:text-base">摂取量の推移</h2>
            <select aria-label="推移を表示する指標" value={metric} onChange={e => setMetric(e.target.value as TrendMetric)}
              className="min-h-10 rounded-lg border border-slate-200 bg-white px-1.5 text-[13px] dark:border-slate-600 dark:bg-slate-800">
              {macroMetrics.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
              <option value="ratio">PFC構成比</option>
            </select>
            <select aria-label="推移と日別内訳の期間" value={duration} onChange={e => resize(Number(e.target.value))}
              className="min-h-10 rounded-lg border border-slate-200 bg-white px-2 text-[13px] dark:border-slate-600 dark:bg-slate-800">
              {[7, 14, 30, 60].map(n => <option key={n} value={n}>{n}日間</option>)}
            </select>
          </div>
          {duration !== 7 && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{start.replaceAll("-", "/")} 〜 {end.replaceAll("-", "/")}</p>}
          {hasIntake && <MacroStackedChart data={days} metric={metric} targets={targets} bulkStart={bulkStart}
            selected={selected} onSelect={setSelected} onClose={close} />}
        </section>
        {balance}
      </div>
      {day && (
        <MacroDayDetail day={day} metric={metric} targets={targets} first={index === 0}
          last={index === days.length - 1} move={move} close={close} />
      )}
      <DailyPages key={start + end} days={days} targets={targets} />
    </>
  );
}
