"use client";

import { useMemo, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { loadTdeeHistory } from "@/app/tdee/actions";
import { addDaysStr } from "@/lib/utils/date";
import { seasonRanges } from "@/lib/utils/tdeeSeasons";
import { timeline, tdeePeriods, type TdeePeriod, type TimelineSource } from "@/lib/utils/tdeeTimeline";
import { TdeeDetailChart } from "./TdeeDetailChart";
import { TdeeDailyTable } from "./TdeeDailyTable";

export function TdeeExplorer({ source }: { source: TimelineSource }) {
  const [period, setPeriod] = useState<TdeePeriod>(30);
  const [history, setHistory] = useState<TimelineSource["logs"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState(false);
  const ranges = seasonRanges(source.seasons ?? [], source.today);
  const selectedSeason = period === "current" || period === "previous" ? ranges[period] : null;
  const request = useRef(0);
  const [page, setPage] = useState(0);
  const days = useMemo(() => timeline({ ...source, logs: history ?? source.logs }, period), [source, history, period]);
  const newest = days.length - page * 7;
  const pages = Math.ceil(days.length / 7);

  async function changePeriod(next: TdeePeriod) {
    const id = ++request.current;
    setPeriod(next);
    setPage(0);
    setFailure(false);
    setLoading(false);
    const range = next === "current" || next === "previous" ? ranges[next] : null;
    const needsHistory = next === "all" || (range && range.startDate < (addDaysStr(source.today, -179) ?? source.today));
    if (!needsHistory || history) return;
    setLoading(true);
    try {
      const result = await loadTdeeHistory(source.today);
      if (id !== request.current) return;
      if (result.kind === "ok") setHistory(result.data);
      else setFailure(true);
    } catch {
      if (id === request.current) setFailure(true);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <label className="flex items-center gap-1">
          <CalendarDays size={16} aria-hidden />
          <select aria-label="グラフと日別の表示期間" className="min-h-11 rounded-lg border border-slate-300 bg-white px-2 dark:bg-slate-900"
            value={period} onChange={event => changePeriod((Number(event.target.value) || event.target.value) as TdeePeriod)}>
            {tdeePeriods.map(p => <option key={p} value={p}>{p}日間</option>)}
            <option value="all">全期間</option>
            <option value="current" disabled={!ranges.current}>今シーズン</option>
            <option value="previous" disabled={!ranges.previous}>前シーズン</option>
          </select>
        </label>
        {!failure && !loading && days.length > 0 && <span>{selectedSeason && (selectedSeason.phase === "Bulk" ? "増量期　" : "減量期　")}{days[0]?.date}〜{days.at(-1)?.date}</span>}
      </div>
      {failure ? <p role="alert">履歴を取得できませんでした。<button type="button" onClick={() => changePeriod(period)}>再試行</button></p>
        : loading ? <p role="status">履歴を読み込み中…</p>
        : days.length === 0 ? <p>この期間には記録がありません。</p>
        : <>
          <TdeeDetailChart data={days} avgTdee14d={days.at(-1)?.tdee14d ?? null} />
          <TdeeDailyTable data={days.slice(Math.max(0, newest - 7), newest).map(d => ({
            date: d.date, calories: d.calories, tdee: d.dailyBalance === null ? null : d.tdee,
          }))} phase={selectedSeason?.phase ?? source.phase} />
          {pages > 1 && <div className="flex justify-between text-sm">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>新しい日</button>
            <span>{page + 1} / {pages}</span>
            <button type="button" disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>過去の日</button>
          </div>}
        </>}
    </>
  );
}
