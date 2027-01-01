"use client";

import { useState } from "react";
import { ChartNoAxesColumn } from "lucide-react";
import { ForecastAccuracyRefreshButton } from "@/components/charts/ForecastAccuracyRefreshButton";
import type { PastData } from "@/lib/queries/backtest";
import type { QueryResult } from "@/lib/queries/queryResult";
import type { WeekHistory } from "@/lib/queries/weeklyForecasts";
import { horizonNames, type Horizon } from "@/lib/utils/weeklyForecast";
import { comparisonFor } from "@/lib/utils/weekComparison";
import { evaluate, historyFor, performanceFor, targetPhaseOf, type Evaluated, type Stage } from "@/lib/utils/weekMetrics";
import { ModelComparison } from "./ModelComparison";
import { History } from "./History";
import { WeeklyChart } from "./WeeklyChart";
import { Summary } from "./Summary";
import { muted, optionClass, range } from "./presentation";
import { PastResults } from "./PastResults";

const labels = ["予測の実績", "モデル比較", "過去データでの検証"];

export function Accuracy({ weekly, past, target }: { weekly: QueryResult<WeekHistory>; past: PastData; target?: string }) {
  const rows = weekly.kind === "ok" ? weekly.data.weeks : [];
  const linked = rows.find(w => w.id === target);
  const source = linked?.context.season;
  const initialSeason = (linked && targetPhaseOf(linked)?.season_id) ?? source?.id ?? null;
  const [stage, setStage] = useState<Stage>("all");
  const [chosen, choose] = useState<string | null>(linked?.id ?? null);
  const [tab, setTab] = useState(0);
  const [h, setH] = useState<Horizon>(linked?.horizon ?? 7);
  const [season, setSeason] = useState<number | null>(initialSeason);
  const [pastDate, setPastDate] = useState<string | null>(null);
  const seasons = new Map<number, string>();
  if (source && source.id === initialSeason) seasons.set(source.id, source.name);
  for (const w of rows) {
    const phase = targetPhaseOf(w);
    if (phase?.season_id) seasons.set(phase.season_id, phase.name ?? "名称未設定");
  }
  const focusId = linked?.horizon === h && season === initialSeason ? linked.id : undefined;
  // 対象週がまだ始まっていないリンク先は履歴にだけ固定し、提供率の対象に加えない。
  const history = historyFor(rows, h, season);
  if (linked && focusId && !history.includes(linked)) history.unshift(linked);
  const perf = performanceFor(rows, h, season);
  const selected = history.find(w => w.id === chosen);
  const individual = selected && !selected.representative && evaluate(selected);
  const points = individual ? history.filter(w => new Date(w.origin).getUTCDay() === new Date(selected.origin).getUTCDay())
    .map(w => evaluate(w)).filter((v): v is Evaluated => !!v) : perf.weeks;
  const report = comparisonFor(rows, h, season, stage);
  const last = tab === 2 ? pastDate : tab === 0 ? perf.latest?.week_end : report.common[0]?.week_end;
  const problem = weekly.kind === "error" || weekly.data.scoreError;
  const seasonError = weekly.kind === "ok" && weekly.data.seasonError;
  const tabDate = tab === 2 ? "検証済み" : tab === 1 ? "比較済み" : "評価済み";
  function switchTab(next: number) {
    setTab(next);
    document.getElementById("forecast-tab-" + next)?.focus({ preventScroll: true });
  }
  return <div className="mx-auto max-w-5xl space-y-4 text-slate-900 [overflow-wrap:anywhere] dark:text-slate-100 md:space-y-5 [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-blue-600 dark:[&_:focus-visible]:outline-blue-300 [&_summary]:min-h-11 [&_summary]:content-center [&_summary]:scroll-my-24 [&_button]:scroll-my-24">
    <header className="flex flex-wrap items-center gap-2">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight md:text-2xl">
          <ChartNoAxesColumn className="text-blue-600" aria-hidden />予測精度
        </h1>
        <span className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          <span className={last ? "size-2 rounded-full bg-teal-500" : "size-2 rounded-full bg-slate-400"} />
          {last ? last.replaceAll("-", "/") + "まで" + tabDate : problem && tab !== 2 ? "一部取得失敗" : tab === 2 ? "検証対象日未確認" : "評価週を収集中"}
        </span>
      </div>
      <ForecastAccuracyRefreshButton />
    </header>
    <div role="tablist" aria-label="予測精度" className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-700 sm:flex sm:gap-6">
      {labels.map((label, i) => <button type="button" key={label} role="tab" id={"forecast-tab-" + i}
        aria-controls={"forecast-panel-" + i} tabIndex={tab === i ? 0 : -1} aria-selected={tab === i}
        className="-mb-px min-h-11 border-b-[3px] border-transparent text-[0.8125rem] font-semibold text-slate-600 aria-selected:border-blue-600 aria-selected:text-blue-600 dark:text-slate-400 dark:aria-selected:text-blue-400 sm:px-2 sm:text-base"
        onClick={() => setTab(i)} onKeyDown={e => {
          const next = ({ ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 } as Record<string, number>)[e.key];
          if (next != null) { e.preventDefault(); switchTab(next); }
        }}>
        {i === 2 ? <><span className="sm:hidden">過去の検証</span><span className="hidden sm:inline">{label}</span></> : label}
      </button>)}
    </div>
    {tab !== 2 && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="予測期間" className="grid w-full grid-cols-3 rounded-xl bg-slate-100 p-1 dark:bg-slate-800 sm:w-auto">
          {([7, 14, 30] as const).map(x => <button type="button" key={x} aria-pressed={x === h}
            className={optionClass} onClick={() => setH(x)}>{horizonNames[x]}</button>)}
        </div>
        <select value={season ?? ""} aria-label="シーズン" onChange={e => setSeason(Number(e.target.value) || null)}
          className="min-h-11 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 sm:w-56">
          <option value="">すべてのシーズン</option>
          {[...seasons].map(([id, name]) => <option value={id} key={id}>{name}</option>)}
        </select>
      </div>
      <p className={"flex flex-wrap gap-x-3 " + muted} aria-live="polite" aria-atomic="true">{h - 6}〜{h}日後の平均体重{h === 30 && "（参考）"}
        {tab === 0 && perf.latest && <span>直近の評価週　{range(perf.latest)}</span>}</p>
      {problem && <p role="alert">保存結果の一部を取得できません。再読み込みしてください。</p>}
      {seasonError && <p role="alert">対象週のシーズンを取得できないため、時期・シーズン別の比較を保留しています。</p>}
    </>}
    <section className="space-y-4" role="tabpanel" aria-labelledby="forecast-tab-0" id="forecast-panel-0" hidden={tab !== 0}>
      {target !== undefined && !linked && !problem &&
        <p role="status" className={muted}>指定された予測を確認できませんでした。通常の実績を表示しています。</p>}
      {!problem && <Summary perf={perf} latest={history[0]} openPast={() => switchTab(2)} />}
      {individual && <button className={muted + " min-h-11"} onClick={() => choose(null)}>個別予測と同じ曜日を表示中・代表週に戻す</button>}
      {!problem && <WeeklyChart points={points} chosen={chosen} onChoose={choose} />}
      <History key={h + "/" + season} weeks={history} choose={choose} focusId={focusId} scoreError={problem} />
    </section>
    <section role="tabpanel" aria-labelledby="forecast-tab-1" id="forecast-panel-1" hidden={tab !== 1}>
      {!problem && <ModelComparison rows={rows} h={h} season={season} stage={stage} setStage={setStage} report={report} seasonError={seasonError} />}
    </section>
    <section role="tabpanel" aria-labelledby="forecast-tab-2" id="forecast-panel-2" hidden={tab !== 2}>
      <PastResults data={past} onDate={setPastDate} />
    </section>
  </div>;
}
