"use client";

import Link from "next/link";
import { SoloSeasonProgress } from "./SoloSeasonProgress";
import { useMemo, useRef, useState } from "react";
import { SeasonComparisonPicker } from "./SeasonComparisonPicker";
import { type SeasonSelection, updateSeasonSelection } from "@/lib/utils/seasonSelection";
import { DaysOutChart } from "@/components/history/DaysOutChart";
import { SeasonComparisonAccordion } from "@/components/history/SeasonComparisonAccordion";
import { SeasonComparisonTable } from "@/components/history/SeasonComparisonTable";
import { SeasonLowChart } from "@/components/history/SeasonLowChart";
import { TodayWindowComparison } from "@/components/history/TodayWindowComparison";
import { CompletedSeasonEditor, type CompletedSeasonEditorHandle } from "@/components/history/CompletedSeasonEditor";
import type { SeasonHistoryDailyLog } from "@/lib/queries/dailyLogs";
import type {
  LegacySeasonHistoryRecord,
  SeasonHistoryRecord,
} from "@/lib/utils/seasonHistory";
import { calcSeasonMeta } from "@/lib/utils/calcSeason";
import { seasonMetrics, type SeasonMetric } from "@/lib/utils/seasonMetrics";
import { buildSeasonCalendar } from "@/lib/utils/seasonComparison";
import { buildSeasonTimeline, CUT_MILESTONES } from "@/lib/utils/seasonTimeline";

interface SeasonHistoryExplorerProps {
  records: SeasonHistoryRecord[];
  legacyRecords: LegacySeasonHistoryRecord[];
  unassignedLogCount: number;
  today: string;
  dailyLogs: SeasonHistoryDailyLog[];
  careerWeights?: SeasonHistoryDailyLog[];
  seasonsUnavailable?: boolean;
  logsUnavailable?: boolean;
  archiveUnavailable?: boolean;
}

function formatWeight(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)} kg`;
}

function measuredWeight({ season, logs }: SeasonHistoryRecord): string {
  if (season.status === "completed" && season.endWeight !== null) {
    return `終了時 ${season.endDate ?? ""} / ${formatWeight(season.endWeight)}`;
  }
  const latest = logs.at(-1);
  return latest ? `最新 ${latest.log_date} / ${formatWeight(latest.weight)}` : "測定記録なし";
}

function goalStatusLabel({ season, latestWeight, goalStatus: status }: SeasonHistoryRecord): string {
  if (season.targetWeight === null) return "目標未設定";
  if (season.status === "active") {
    if (latestWeight === null) return "進行中";
    return status === "achieved"
      ? "目標に到達"
      : `目標まであと ${formatWeight(Math.abs(latestWeight - season.targetWeight))}`;
  }
  if (status === "achieved") return "目標達成";
  if (status === "not_achieved") return "未達成";
  return "判定不可";
}

function sourceLabel(source: SeasonHistoryRecord["source"]): string {
  if (source === "daily_logs") return "シーズン所属の日次ログ";
  if (source === "career_logs") return "移行済みキャリア履歴";
  return "体重ログなし";
}

export function SeasonHistoryExplorer({
  records,
  legacyRecords,
  unassignedLogCount,
  today,
  dailyLogs,
  careerWeights = [],
  seasonsUnavailable = false,
  logsUnavailable = false,
  archiveUnavailable = false,
}: SeasonHistoryExplorerProps) {
  const [showOlderSeasons, setShowOlderSeasons] = useState(false);
  const editorRef = useRef<CompletedSeasonEditorHandle>(null);
  const [keepLegend, setKeepLegend] = useState(false);
  const [choice, setChoice] = useState<SeasonSelection>();
  const selection = useMemo(() => updateSeasonSelection(records, choice), [records, choice]);
  const selected = records.find((record) => record.season.id === selection.baseId);
  const sortedRecords = useMemo(
    () => [...records].sort((a, b) =>
      b.season.startDate.localeCompare(a.season.startDate) || b.season.id - a.season.id
    ),
    [records]
  );
  const recentRecords = sortedRecords.slice(0, 4);
  const olderRecords = sortedRecords.slice(4);
  const selectedOlderRecord = olderRecords.find(
    (record) => record.season.id === selected?.season.id
  ) ?? null;

  const [metric, setMetric] = useState<SeasonMetric>("weight");
  const [cursor, setCursor] = useState<{ phase: SeasonHistoryRecord["season"]["phase"]; position: number }>();
  const comparison = useMemo(() => {
    if (!selected) return null;
    const samePhase = selection.visibleIds.map((id) => records.find((r) => r.season.id === id)!);
    const calendars = samePhase.map((record) => buildSeasonCalendar(record, today));
    const timeline = buildSeasonTimeline(calendars);
    const isCut = selected.season.phase === "Cut";
    const seasonLabels = samePhase.map((record) => record.seriesLabel);
    const candidates = sortedRecords.filter((r) => r.season.phase === selected.season.phase)
      .map((r, index) => ({ id: r.season.id, name: r.seriesLabel, index }));
    const series = selection.visibleIds.map((id) => candidates.find((c) => c.id === id)!);
    const legend = selection.mode === "pair" && !keepLegend
      ? series
      : [series[0]!, ...candidates.filter((c) => c.id !== selected.season.id)];
    return {
      samePhase, series, legend, seasonLabels, timeline,
      milestoneRows: timeline.points.filter(({ position }) => !isCut ||
        CUT_MILESTONES.some((day) => position === day)),
      seasonMeta: calcSeasonMeta(samePhase.flatMap((record) => record.logs), selected.season.phase),
    };
  }, [records, selected, selection, today, sortedRecords, keepLegend]);

  const timeline = comparison?.timeline;
  const chartData = useMemo(() => comparison?.timeline.points.map(({ position, label, windows }) => ({
    position,
    label,
    values: windows.map((w, i) => seasonMetrics(comparison.samePhase[i]!.season, w.avgWeight)[metric]),
  })) ?? [], [comparison, metric]);
  const requested = cursor && cursor.phase === selection.phase ? cursor.position : null;
  const point = timeline?.points.find((p) => p.position === requested)
    ?? timeline?.points.find((p) => p.position === timeline.initialPosition)
    ?? timeline?.points.findLast((p) => p.windows.some((w) => w.count))
    ?? timeline?.points.at(-1);

  const deadlineLabel = selected?.season.phase === "Bulk" ? "目標日" : "大会日";
  const nextSeasonStartDate = selected
    ? records
        .filter((record) => record.season.startDate > selected.season.startDate)
        .sort((a, b) => a.season.startDate.localeCompare(b.season.startDate))[0]
        ?.season.startDate ?? null
    : null;

  function requestSelection(nextId: number, apply: () => void) {
    if (editorRef.current && selected?.season.id !== nextId) {
      editorRef.current.requestChange(apply);
    } else {
      apply();
    }
  }

  function handleSelection(next: SeasonSelection) {
    if (next.baseId !== null) requestSelection(next.baseId, () => {
      setKeepLegend(false);
      setChoice(next);
    });
  }

  function toggleSeries(id: number) {
    setKeepLegend(true);
    setChoice(updateSeasonSelection(records, selection, { type: "toggle", id }));
  }

  function renderSeasonCard(record: SeasonHistoryRecord) {
    const isSelected = record.season.id === selected?.season.id;
    const periodEnd = record.season.endDate ?? "進行中";
    return (
      <button
        key={record.season.id}
        type="button"
        aria-pressed={isSelected}
        onClick={() => handleSelection(updateSeasonSelection(records, selection, { type: "base", id: record.season.id }))}
        className={`rounded-xl border p-4 text-left transition-colors ${
          isSelected
            ? "border-blue-400 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30"
            : "border-slate-100 hover:border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:border-slate-600 dark:hover:bg-slate-800"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-800 dark:text-slate-100">{record.season.name}</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${record.season.phase === "Cut" ? "bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-300" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"}`}>
            {record.season.phase}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            {record.season.status === "active" ? "進行中" : "終了"}
          </span>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <div className="col-span-2"><dt className="text-slate-400">期間</dt><dd className="text-slate-600 dark:text-slate-300">{record.season.startDate} 〜 {periodEnd}</dd></div>
          <div><dt className="text-slate-400">開始体重</dt><dd className="font-medium text-slate-700 dark:text-slate-200">{formatWeight(record.season.startWeight)}</dd></div>
          <div><dt className="text-slate-400">体重</dt><dd className="font-medium text-slate-700 dark:text-slate-200">{measuredWeight(record)}</dd></div>
          <div><dt className="text-slate-400">{record.season.phase === "Cut" ? "大会日" : "目標日"}</dt><dd className="text-slate-600 dark:text-slate-300">{record.season.targetDate}</dd></div>
          <div><dt className="text-slate-400">目標</dt><dd className="text-slate-600 dark:text-slate-300">{formatWeight(record.season.targetWeight)}</dd></div>
        </dl>
        <p className="mt-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
          {goalStatusLabel(record)}
        </p>
      </button>
    );
  }

  return (
    <div className="space-y-6">
      <SeasonComparisonPicker records={records} selection={selection} onChange={handleSelection} />
      {unassignedLogCount > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 dark:border-amber-700/50 dark:bg-amber-900/30 dark:text-amber-300">
          シーズン未所属の日次ログが {unassignedLogCount} 件あります。所属が確定するまでシーズン比較には含めていません。
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-700">
          <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">シーズン一覧</h2>
          <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
            選択したシーズンと同じフェーズだけを比較します。
          </p>
        </div>
        {records.length === 0 ? (
          <div className="p-5 text-sm text-slate-600 dark:text-slate-300">
            {seasonsUnavailable ? "シーズン履歴を読み込めません。再読み込みしてください。" : (
              <>
                <p>シーズン履歴がありません。</p>
                <Link href="/settings" className="inline-flex min-h-11 items-center font-semibold text-blue-700 underline dark:text-blue-300">
                  設定からシーズンを開始する
                </Link>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="grid gap-3 p-4 md:grid-cols-2">
              {recentRecords.map(renderSeasonCard)}
              {showOlderSeasons && olderRecords.map(renderSeasonCard)}
              {!showOlderSeasons && selectedOlderRecord && (
                <>
                  <p className="text-xs font-semibold text-slate-400 md:col-span-2">選択中の過去シーズン</p>
                  {renderSeasonCard(selectedOlderRecord)}
                </>
              )}
            </div>
            {olderRecords.length > 0 && (
              <div className="border-t border-slate-100 px-4 py-3 text-center dark:border-slate-700">
                <button
                  type="button"
                  aria-expanded={showOlderSeasons}
                  onClick={() => setShowOlderSeasons((current) => !current)}
                  className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/30"
                >
                  {showOlderSeasons
                    ? "過去のシーズンを閉じる"
                    : `過去のシーズンを表示（残り${olderRecords.length}件）`}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {selected && comparison && (
        <>
          <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
            <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">{selected.season.name} の詳細</h2>
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-600 dark:bg-blue-900/30 dark:text-blue-300">選択中</span>
              </div>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">データ源: {sourceLabel(selected.source)}</p>
            </div>
            <dl className="grid gap-4 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-xs text-slate-400">フェーズ / 状態</dt><dd className="mt-1 font-semibold text-slate-700 dark:text-slate-200">{selected.season.phase} / {selected.season.status === "active" ? "進行中" : "終了"}</dd></div>
              <div><dt className="text-xs text-slate-400">開始</dt><dd className="mt-1 text-slate-700 dark:text-slate-200">{selected.season.startDate} / {formatWeight(selected.season.startWeight)}</dd></div>
              <div><dt className="text-xs text-slate-400">体重</dt><dd className="mt-1 text-slate-700 dark:text-slate-200">{measuredWeight(selected)}</dd></div>
              <div><dt className="text-xs text-slate-400">{deadlineLabel} / 目標</dt><dd className="mt-1 text-slate-700 dark:text-slate-200">{selected.season.targetDate} / {formatWeight(selected.season.targetWeight)}</dd></div>
            </dl>

            {selected.season.status === "completed" && (
              <CompletedSeasonEditor
                key={selected.season.id}
                ref={editorRef}
                season={selected.season}
                dailyLogs={dailyLogs}
                careerWeights={careerWeights}
                nextSeasonStartDate={nextSeasonStartDate}
                today={today}
              />
            )}

            <div className="border-t border-slate-100 dark:border-slate-700">
              <div className="px-5 py-3">
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">月次計画と実績</h3>
                {selected.season.status === "completed" && selected.season.monthlyPlanSnapshot === null && (
                  <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">移行前の終了済みシーズンのため、固定済み月次計画 snapshot はありません。</p>
                )}
              </div>
              {selected.planEntries.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-slate-400 dark:text-slate-500">表示できる月次計画がありません。</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead className="border-y border-slate-100 bg-slate-50 text-xs text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500">
                      <tr><th className="px-5 py-2 text-left">月</th><th className="px-3 py-2 text-right">目標</th><th className="px-3 py-2 text-right">前月比</th><th className="px-3 py-2 text-right">実績</th><th className="px-5 py-2 text-right">目標差</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50 dark:divide-slate-700/60">
                      {selected.planEntries.map((entry) => {
                        const diff = entry.actualWeight === null ? null : entry.actualWeight - entry.targetWeight;
                        const onTrack = diff === null ? null : selected.season.phase === "Cut" ? diff <= 0.05 : diff >= -0.05;
                        return (
                          <tr key={entry.month}>
                            <td className="px-5 py-2.5 font-medium text-slate-600 dark:text-slate-300">{entry.month}<span className="ml-2 text-[10px] font-normal text-slate-400">{entry.source === "manual" ? "手動" : entry.source === "actual_fixed" ? "実績固定" : "自動"}</span></td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">{entry.targetWeight.toFixed(1)} kg</td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-500 dark:text-slate-400">{entry.requiredDeltaKg > 0 ? "+" : ""}{entry.requiredDeltaKg.toFixed(1)} kg</td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">{formatWeight(entry.actualWeight)}</td>
                            <td className={`px-5 py-2.5 text-right tabular-nums ${onTrack === null ? "text-slate-300 dark:text-slate-600" : onTrack ? "font-semibold text-emerald-600 dark:text-emerald-400" : "font-semibold text-amber-600 dark:text-amber-400"}`}>{diff === null ? "—" : `${diff > 0 ? "+" : ""}${diff.toFixed(1)} kg`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <div>
            <h2 className="mb-3 text-base font-bold text-slate-800 dark:text-slate-100">{selected.season.phase} シーズン比較</h2>
              <div className="space-y-6">
                {point && (
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-slate-800 dark:text-slate-100">
                        {{ weight: "体重の推移", change: "開始時からの増減", left: "最終目標までの残り" }[metric]}
                        <span className="ml-2 text-xs font-normal text-slate-600 dark:text-slate-300">7日平均・kg</span>
                      </h3>
                      <div role="group" aria-label="グラフの指標" className="grid w-full grid-cols-3 rounded-xl bg-slate-100 p-1 sm:w-auto dark:bg-slate-800">
                        {(["weight", "change", "left"] as const).map((key) => (
                          <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}
                            className="min-h-11 rounded-lg px-1 text-sm text-slate-600 aria-pressed:bg-white aria-pressed:font-bold aria-pressed:text-blue-700 aria-pressed:shadow-sm sm:px-4 dark:text-slate-300 dark:aria-pressed:bg-slate-700 dark:aria-pressed:text-blue-200">
                            {{ weight: "体重", change: "開始比", left: "目標まで" }[key]}
                          </button>
                        ))}
                      </div>
                    </div>
                    <DaysOutChart
                      series={comparison.series}
                      phase={selected.season.phase}
                      points={chartData}
                      emptyMessage={metric === "left" && comparison.samePhase.every((s) => s.season.targetWeight === null)
                        ? "最終目標が未設定です。" : undefined}
                      position={point.position}
                      todayPosition={comparison.timeline.todayPosition}
                      onPosition={(position) => setCursor({ phase: selected.season.phase, position })}
                    />
                    {comparison.samePhase.length === 1 ? (
                      <SoloSeasonProgress record={selected} point={point} metric={metric} today={today} logsUnavailable={logsUnavailable || (archiveUnavailable && selected.season.status === "completed")} />
                    ) : (
                      <TodayWindowComparison metric={metric} seasons={comparison.samePhase.map((r) => r.season)}
                        entries={point.windows} series={comparison.series}
                        legend={comparison.legend} label={point.label} hasCommonData={comparison.timeline.hasCommonData} onToggle={toggleSeries} />
                    )}
                  </section>
                )}
                {comparison.samePhase.length > 1 && <>
                <div className="md:hidden"><SeasonComparisonAccordion milestoneRows={comparison.milestoneRows} seasonMeta={comparison.seasonMeta} seasons={comparison.seasonLabels} currentSeason={selected.seriesLabel} isCut={selected.season.phase === "Cut"} deadlineLabel={deadlineLabel} /></div>
                <div className="hidden md:block"><SeasonComparisonTable milestoneRows={comparison.milestoneRows} seasonMeta={comparison.seasonMeta} seasons={comparison.seasonLabels} currentSeason={selected.seriesLabel} isCut={selected.season.phase === "Cut"} deadlineLabel={deadlineLabel} /></div>
                {comparison.seasonMeta.length > 0 && <SeasonLowChart seasons={comparison.seasonMeta} currentSeason={selected.seriesLabel} phase={selected.season.phase} />}
                </>}
              </div>
          </div>
        </>
      )}

      {legacyRecords.length > 0 && (
        <section className="rounded-2xl border border-amber-100 bg-amber-50 p-5 dark:border-amber-700/50 dark:bg-amber-900/20">
          <h2 className="text-sm font-bold text-amber-800 dark:text-amber-300">移行前のキャリア履歴</h2>
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">シーズンへ安全に対応付けできないデータです。フェーズを推測せず、Cut / Bulk 比較から除外しています。</p>
          <ul className="mt-3 space-y-2 text-sm text-amber-800 dark:text-amber-300">
            {legacyRecords.map((record) => <li key={record.key}>{record.name}: {record.startDate} 〜 {record.endDate} / {record.startWeight.toFixed(1)} → {record.endWeight.toFixed(1)} kg / {record.count}件</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
