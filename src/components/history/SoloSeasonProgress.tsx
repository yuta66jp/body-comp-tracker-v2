import type { SeasonHistoryRecord } from "@/lib/utils/seasonHistory";
import type { SeasonPoint } from "@/lib/utils/seasonTimeline";
import { formatMetric, seasonMetrics, type SeasonMetric } from "@/lib/utils/seasonMetrics";
import { goalDistance, WindowDetails, windowLabel } from "./TodayWindowComparison";

interface Props {
  record: SeasonHistoryRecord;
  point: SeasonPoint;
  metric: SeasonMetric;
  today: string;
  logsUnavailable: boolean;
}

export function SoloSeasonProgress({ record, point, metric, today, logsUnavailable }: Props) {
  const entry = point.windows[0];
  if (!entry) return null;
  const { season, planEntries } = record;
  const values = seasonMetrics(season, entry.avgWeight);
  const month = season.status === "active" ? planEntries.find((e) => e.month === today.slice(0, 7)) : null;
  const fields = [
    ["weight", "7日平均", windowLabel(entry)],
    ["change", "開始比", values.change === null ? "—" : `${formatMetric(values.change, true)} kg`],
    ["left", "最終目標まで", season.targetWeight === null ? "目標未設定" : goalDistance(values)],
  ] as const;
  return (
    <div className="min-w-0 text-sm text-slate-800 dark:text-slate-100">
      <h3 className="font-bold [overflow-wrap:anywhere]" aria-live="polite">
        {record.seriesLabel}・{season.status === "active" ? "進行中" : "終了"} / {point.label}
      </h3>
      <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-1">
        {fields.map(([key, title, value]) => (
          <div key={key} className={`rounded-lg px-1 py-2 text-center ${key === metric
            ? "bg-blue-50 font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-200"
            : "bg-slate-50 dark:bg-slate-800"}`}>
            <dt className="text-xs">{title}</dt>
            <dd className="mt-1 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs">
        開始 {formatMetric(season.startWeight)} kg ・ 最終目標 {season.targetWeight === null ? "未設定" : `${formatMetric(season.targetWeight)} kg`}
      </p>
      {month && <p className="mt-2 text-xs">今月（{month.month}）の目標 {formatMetric(month.targetWeight)} kg</p>}
      {entry.avgWeight === null && (
        <p className="mt-2 text-xs">
          {logsUnavailable ? "体重記録を取得できませんでした。再読み込みしてください。"
            : record.logs.length ? "別の時点を選ぶと、その時点の平均を確認できます。"
            : season.status === "active" ? "ホームで体重を記録すると推移が表示されます。"
            : "このシーズンには体重記録がありません。"}
        </p>
      )}
      <WindowDetails entries={point.windows} seasons={[record.seriesLabel]} />
    </div>
  );
}
