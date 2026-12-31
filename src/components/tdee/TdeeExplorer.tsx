"use client";

import { type ReactNode, useMemo, useRef, useState } from "react";
import { CalendarDays, SlidersHorizontal } from "lucide-react";
import { loadTdeeHistory } from "@/app/tdee/actions";
import { addDaysStr } from "@/lib/utils/date";
import { seasonRanges } from "@/lib/utils/tdeeSeasons";
import { timeline, tdeePeriods, type TdeePeriod, type TimelineSource } from "@/lib/utils/tdeeTimeline";
import { TdeeDetailChart, type ChartMode } from "./TdeeDetailChart";
import { TdeeDayDetail } from "./TdeeDayDetail";
import { TdeeSection } from "./TdeeSection";
import { TdeeDailyTable } from "./TdeeDailyTable";

export function TdeeExplorer({ source, children }: { source: TimelineSource; children?: ReactNode }) {
  const [period, setPeriod] = useState<TdeePeriod>(30);
  const [history, setHistory] = useState<TimelineSource["logs"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState(false);
  const ranges = seasonRanges(source.seasons ?? [], source.today);
  const selectedSeason = period === "current" || period === "previous" ? ranges[period] : null;
  const request = useRef(0);
  const [page, setPage] = useState(0);
  const days = useMemo(() => timeline({ ...source, logs: history ?? source.logs }, period), [source, history, period]);
  const list = useRef<HTMLDivElement>(null);
  const fromList = useRef(false);
  const detail = useRef<HTMLDivElement>(null);

  const [date, setDate] = useState<string | null>(null);
  const seek = useRef<HTMLDivElement>(null);
  const settings = useRef<HTMLButtonElement>(null);
  const index = date === null ? -1 : days.findIndex(day => day.date === date);
  const chosen = days[index];

  function pick(i: number, origin: "list" | "step" | "chart" = "chart") {
    if (origin !== "step") fromList.current = origin === "list";
    if (!days[i]) return;
    setDate(days[i].date);
    setPage(Math.floor((days.length - 1 - i) / 7));
  }
  function close() {
    setDate(null);
    const row = fromList.current ? list.current?.querySelector<HTMLButtonElement>(`[data-tdee-day="${date}"]`) : null;
    if (row) row.focus();
    else seek.current?.focus({ preventScroll: true });
    fromList.current = false;
  }
  function step(delta: number) {
    const next = index + delta;
    pick(next, "step");
    if (next === 0 || next === days.length - 1) seek.current?.focus({ preventScroll: true });
  }

  async function changePeriod(next: TdeePeriod) {
    const id = ++request.current;
    setDate(null);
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

  const [mode, setMode] = useState<ChartMode>("both");
  const [open, setOpen] = useState(false);
  const [daily, setDaily] = useState(false);
  const [profile, setProfile] = useState(false);
  const modes = [["both", "消費と摂取"], ["tdee", "TDEE推移"], ["net", "エネルギー収支"]] as const;
  function switchMode(next: ChartMode) {
    setMode(next);
    if (next === "net") setOpen(false);
  }
  const field = "min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-2 text-sm font-medium text-slate-700 sm:min-h-9 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
  return (
    <>
      <section onKeyDown={e => {
        if (e.key !== "Escape" || e.target instanceof HTMLSelectElement) return;
        if (open && (!chosen || (e.target instanceof HTMLElement && e.target.closest("fieldset")))) {
          setOpen(false);
          settings.current?.focus();
        } else if (chosen) close();
      }} aria-label="消費・摂取・収支の推移" className="@container min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm md:p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <div role="group" aria-label="グラフの種類" className="mr-auto hidden rounded-xl bg-slate-100 p-1 md:flex dark:bg-slate-800">
            {modes.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={mode === key} onClick={() => switchMode(key)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 aria-pressed:bg-white aria-pressed:text-blue-700 aria-pressed:shadow-sm dark:text-slate-300 dark:aria-pressed:bg-slate-700 dark:aria-pressed:text-blue-200">
                {label}
              </button>
            ))}
          </div>
          <select className={field + " flex-1 @max-[17.5rem]:flex-auto @max-[17.5rem]:basis-full md:hidden"} aria-label="グラフの種類" value={mode} onChange={event => switchMode(event.target.value as ChartMode)}>
            {modes.map(([key, label]) => <option key={key} value={key}>{key === "net" ? "収支" : label}</option>)}
          </select>
          <label className="relative min-w-0 @max-[17.5rem]:flex-1">
            <CalendarDays size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-2 hidden -translate-y-1/2 text-slate-500 sm:block" />
            <select aria-label="グラフと日別の表示期間" className={field + " max-w-full sm:pl-7 @max-[17.5rem]:w-full"}
              value={period} onChange={event => changePeriod((Number(event.target.value) || event.target.value) as TdeePeriod)}>
              {tdeePeriods.map(p => <option key={p} value={p}>{p}日間</option>)}
              <option value="all">全期間</option>
              <option value="current" disabled={!ranges.current}>今シーズン</option>
              <option value="previous" disabled={!ranges.previous}>前シーズン</option>
            </select>
          </label>
          {mode !== "net" && <button ref={settings} type="button" aria-expanded={open} onClick={() => setOpen(!open)} aria-label="グラフの表示設定"
            className={field + " flex min-w-11 items-center justify-center sm:min-w-9 " + (daily || profile || open ? "ring-1 ring-blue-500" : "")}>
            <SlidersHorizontal size={17} aria-hidden />
          </button>}
        </div>
        {mode === "net" && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">摂取7日平均 − 推定TDEE14日平均（kcal/日）</p>}
        {open && <fieldset className="mt-2 flex flex-wrap gap-x-4 rounded-xl bg-slate-50 px-3 text-sm dark:bg-slate-800">
          <legend className="sr-only">追加する系列</legend>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={daily} onChange={e => setDaily(e.target.checked)} />日別の推定TDEE</label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" disabled={source.theoretical === null} checked={profile} onChange={e => setProfile(e.target.checked)} />
            設定値からの推定{source.theoretical === null ? "（算出不可）" : "（現在）"}
          </label>
        </fieldset>}
        {!loading && !failure && days.length > 0 && (typeof period !== "number" || days.length < period) && (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            {selectedSeason && (selectedSeason.phase === "Bulk" ? "増量期　" : "減量期　")}{days[0]?.date}〜{days.at(-1)?.date}
          </p>
        )}
        {failure ? <p role="alert">履歴を取得できませんでした。<button type="button" className="min-h-11 text-blue-700 dark:text-blue-300" onClick={() => changePeriod(period)}>再試行</button></p>
          : loading ? <p role="status">履歴を読み込み中…</p>
          : days.length === 0 ? <p>この期間には記録がありません。</p>
          : <TdeeDetailChart data={days} mode={mode} daily={daily} profile={profile}
              selected={chosen ? index : null} onPick={pick} seekRef={seek} />}
        {chosen && <div ref={detail} className="scroll-my-20"><TdeeDayDetail day={chosen} mode={mode} profile={profile}
          first={index === 0} last={index === days.length - 1} move={step} onClose={close} /></div>}
      </section>
      {children}
      {days.length > 0 && (
        <TdeeSection title="日別の内訳" onOpen={() => {
          if (chosen) setPage(Math.floor((days.length - 1 - index) / 7));
        }}>
          <div ref={list} aria-busy={loading}>
            {loading || failure ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {loading ? "日別の記録を読み込み中…" : "日別の記録を取得できませんでした。グラフ欄から再試行してください。"}
              </p>
            ) : (
              <TdeeDailyTable data={days} page={page} selected={date} onPage={setPage} onSelect={i => {
                pick(i, "list");
                requestAnimationFrame(() => {
                  const button = detail.current?.querySelector<HTMLButtonElement>('button[aria-label="日付の選択を解除"]');
                  button?.focus({ preventScroll: true });
                  detail.current?.scrollIntoView?.({ block: "nearest" });
                });
              }} />
            )}
          </div>
        </TdeeSection>
      )}
    </>
  );
}
