import { formatMetric, metricDifference } from "@/lib/utils/seasonMetrics";
import { SeasonLegend, type SeasonSeries } from "./SeasonLegend";
import type { SeasonWindow } from "@/lib/utils/seasonComparison";

export function windowLabel(entry: SeasonWindow): string {
  if (entry.status === "future") return "未到来";
  if (entry.status === "outside") return "期間外";
  return entry.avgWeight === null ? "記録なし" : `${formatMetric(entry.avgWeight)} kg`;
}

export function WindowDetails({ entries, seasons }: { entries: SeasonWindow[]; seasons: string[] }) {
  return (
    <details className="mt-3 border-t border-slate-200 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
      <summary className="cursor-pointer py-3 font-medium">集計期間・測定日数</summary>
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

export function TodayWindowComparison({ entries, series, legend, label, hasCommonData = true, onToggle }: {
  entries: SeasonWindow[];
  series: SeasonSeries[];
  legend: SeasonSeries[];
  hasCommonData?: boolean;
  label: string;
  onToggle: (id: number) => void;
}) {
  const base = entries[0];
  if (!base || !series[0]) return null;
  const diff = (entry: SeasonWindow) => metricDifference(base.avgWeight, entry.avgWeight);
  const peer = entries.length === 2 ? entries[1] : null;
  return (
    <div className="min-w-0 text-sm text-slate-800 dark:text-slate-100">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-bold" aria-live="polite">{label}</h3>
        <span className="text-xs text-slate-600 dark:text-slate-300">{entries.length}シーズン・kg</span>
      </div>
      <table className="w-full table-fixed border-separate border-spacing-0 text-right tabular-nums" aria-label={`${label}の比較`}>
        <thead className="text-xs text-slate-600 dark:text-slate-300">
          <tr>
            <th scope="col" className="w-[48%] px-1 py-2 text-left font-medium">シーズン</th>
            <th scope="col" className="w-[29%] px-1 font-medium">平均体重</th>
            <th scope="col" className="px-1 font-medium">差</th>
          </tr>
        </thead>
        <tbody>
          {legend.map((row) => {
            const entry = entries.find((item) => item.seasonId === row.id);
            const first = row.id === base.seasonId;
            return (
              <tr key={row.id} className={first ? "bg-blue-50 dark:bg-blue-950/60" : "[&>*]:border-b [&>*]:border-slate-100 dark:[&>*]:border-slate-800"}>
                <th scope="row" className="rounded-l-lg px-1">
                  <SeasonLegend series={row} base={first} checked={!!entry} locked={first || (!!entry && entries.length <= 2)} onToggle={onToggle} />
                </th>
                <td className="px-1 font-semibold">
                  {!entry ? "—" : entry.avgWeight === null
                    ? <span className="text-xs font-medium">{windowLabel(entry)}</span>
                    : formatMetric(entry.avgWeight)}
                </td>
                <td className={`rounded-r-lg px-1 text-xs ${first ? "font-semibold text-blue-700 dark:text-blue-300" : "text-slate-600 dark:text-slate-300"}`}>
                  {first ? "基準" : entry ? formatMetric(diff(entry), true) : "非表示"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs leading-relaxed text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">
        差 ＝ 基準（{series[0].name}）− {peer ? series[1]?.name : "各シーズン"}
      </p>
      {peer && diff(peer) !== null && (
        <p className="mt-2 rounded-xl bg-blue-50 p-3 dark:bg-blue-950/60">
          7日平均の差 <strong className="whitespace-nowrap">{formatMetric(diff(peer), true)} kg</strong>
        </p>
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
