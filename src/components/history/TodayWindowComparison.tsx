import { formatMetric, metricDifference, seasonMetrics, type SeasonMetric, type SeasonMetrics } from "@/lib/utils/seasonMetrics";
import { SeasonLegend, type SeasonSeries } from "./SeasonLegend";
import type { SeasonWindow } from "@/lib/utils/seasonComparison";

export function windowLabel(entry: SeasonWindow): string {
  if (entry.status === "future") return "未到来";
  if (entry.status === "outside") return "期間外";
  return entry.avgWeight === null ? "記録なし" : `${formatMetric(entry.avgWeight)} kg`;
}

export function WindowDetails({ entries, seasons }: { entries: SeasonWindow[]; seasons: string[] }) {
  return (
    <details className="mt-2 border-t border-slate-200 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
      <summary className="cursor-pointer py-3.5 font-medium">集計期間・測定日数</summary>
      <ul className="grid gap-2 pb-2 sm:grid-cols-2">
        {entries.map((entry, index) => (
          <li key={entry.seasonId} className="min-w-0 break-words">
            <strong>{seasons[index]}</strong>
            <div>{entry.dateFrom} 〜 {entry.dateTo}</div>
            {entry.status === "ok" ? `測定 ${entry.count}日（最終 ${entry.lastMeasuredDate}）` : windowLabel(entry)}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function goalDistance({ left, goalStatus }: SeasonMetrics): string {
  if (left === null) return "—";
  if (goalStatus === "reached") return "到達";
  if (goalStatus === "exceeded") return `到達（${formatMetric(Math.abs(left))} kg超過）`;
  return `あと${formatMetric(left)} kg`;
}

export function TodayWindowComparison({ metric, seasons, entries, series, legend, label, hasCommonData = true, onToggle }: {
  metric: SeasonMetric;
  seasons: Parameters<typeof seasonMetrics>[0][];
  entries: SeasonWindow[];
  series: SeasonSeries[];
  legend: SeasonSeries[];
  hasCommonData?: boolean;
  label: string;
  onToggle: (id: number) => void;
}) {
  const base = entries[0];
  if (!base || !series[0]) return null;
  const values = entries.map((entry, i) => seasonMetrics(seasons[i]!, entry.avgWeight));
  const diff = (index: number) => metricDifference(values[0]![metric], values[index]![metric]);
  const title = { weight: "平均体重", change: "開始比", left: "目標まで" }[metric];
  const peer = entries.length === 2 ? entries[1] : null;
  const pairDiff = peer ? diff(1) : null;
  // 狭い画面では時点ボタンの直下に要約を置き、時点の見出しは明細表の直前に残す。
  const divider = pairDiff === null ? "border-t pt-3" : "min-[390px]:border-t min-[390px]:pt-3";
  return (
    <div className={`flex min-w-0 flex-col ${divider} border-slate-100 text-sm text-slate-800 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0 dark:border-slate-800 dark:text-slate-100`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1 min-[390px]:order-first">
        <h3 className="font-bold" aria-live="polite">{label}</h3>
        <span className="text-xs text-slate-600 dark:text-slate-300">{entries.length}シーズン・kg</span>
      </div>
      <table className="w-full table-fixed border-separate border-spacing-0 text-right tabular-nums" aria-label={`${label}の比較`}>
        <thead className="text-xs text-slate-600 dark:text-slate-300">
          <tr>
            <th scope="col" className="w-[48%] px-1 py-2 text-left font-medium">シーズン</th>
            <th scope="col" className="w-[29%] px-1 font-medium">{title}</th>
            <th scope="col" className="px-1 font-medium">差</th>
          </tr>
        </thead>
        <tbody>
          {legend.map((row) => {
            const i = entries.findIndex((item) => item.seasonId === row.id);
            const entry = entries[i];
            const value = values[i];
            const season = seasons[i];
            const first = row.id === base.seasonId;
            return (
              <tr key={row.id} className={first ? "bg-blue-50 dark:bg-blue-950/60" : "[&>*]:border-b [&>*]:border-slate-100 dark:[&>*]:border-slate-800"}>
                <th scope="row" className="rounded-l-lg px-1">
                  <SeasonLegend series={row} base={first} checked={!!entry} locked={first || (!!entry && entries.length <= 2)} onToggle={onToggle} />
                </th>
                <td className="px-1 py-1 text-base font-semibold">
                  {!entry ? "—" : entry.avgWeight === null
                    ? <span className="text-xs font-medium">{windowLabel(entry)}</span>
                    : value?.[metric] == null ? <span className="text-xs">未設定</span>
                    : formatMetric(value[metric], metric === "change")}
                  {season && metric !== "weight" && (
                    <span className="block text-xs font-normal text-slate-600 dark:text-slate-300">
                      {metric === "change" ? `開始 ${formatMetric(season.startWeight)}`
                        : season.targetWeight === null ? (entry?.avgWeight === null ? "目標未設定" : null)
                        : `目標 ${formatMetric(season.targetWeight)}`}
                      {metric === "left" && value && (value.goalStatus === "reached" || value.goalStatus === "exceeded")
                        && <span className="block">{goalDistance(value)}</span>}
                    </span>
                  )}
                </td>
                <td className={`rounded-r-lg px-1 text-sm ${first ? "font-semibold text-blue-700 dark:text-blue-300" : "text-slate-600 dark:text-slate-300"}`}>
                  {first ? "基準" : entry ? formatMetric(diff(i), true) : "非表示"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs leading-relaxed text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">
        差 ＝ 基準（{series[0].name}）− {peer ? series[1]?.name : "各シーズン"}
      </p>
      {pairDiff !== null && (
        <div className="order-first mb-2 rounded-xl bg-blue-50 px-3 py-1 min-[390px]:py-2 lg:order-none lg:mb-0 lg:mt-2 lg:py-3 dark:bg-blue-950/60">
          <dl aria-label="2シーズンの比較要約" className="grid grid-cols-2 items-end gap-x-2 text-center tabular-nums lg:block lg:text-left">
            <div className="lg:hidden">
              <dt className="text-xs">基準</dt>
              <dd className="text-lg font-bold">{formatMetric(values[0]![metric], metric === "change")} kg</dd>
            </div>
            <div className="border-l border-blue-200 lg:flex lg:gap-1 lg:border-0 dark:border-blue-800">
              <dt className="text-xs lg:text-sm">
                <span className="break-keep lg:hidden">差（基準 − 比較先）</span>
                <span className="hidden lg:inline">{metric === "weight" ? "7日平均" : title}の差</span>
              </dt>
              <dd className="text-lg font-bold lg:whitespace-nowrap lg:text-sm">{formatMetric(pairDiff, true)} kg</dd>
            </div>
          </dl>
          {metric === "left" && (
            <span className="mt-1 block text-xs leading-relaxed [overflow-wrap:anywhere]">
              {series[0].name}は{goalDistance(values[0]!)}、{series[1]!.name}は{goalDistance(values[1]!)}
            </span>
          )}
        </div>
      )}
      {metric === "left" && (
        <p className="mt-2 text-xs">負の値は最終目標を超えた量です。目標未設定のシーズンは差を計算しません。</p>
      )}
      {entries.some((e) => e.avgWeight === null) && (
        <p className="mt-2 text-xs">
          {hasCommonData ? "この時点で記録がそろわない組み合わせは比較できません。別の時点を選べます。"
            : "表示中の全シーズンで記録がそろう時点がありません。比較先や表示件数を変更して確認できます。"}
        </p>
      )}
      <WindowDetails entries={entries} seasons={series.map((s) => s.name)} />
    </div>
  );
}
