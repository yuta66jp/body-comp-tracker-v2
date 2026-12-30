import type { SeasonHistoryRecord } from "@/lib/utils/seasonHistory";
import { formatMetric, metricDifference } from "@/lib/utils/seasonMetrics";

function weight(value: number | null, signed = false) {
  return value === null ? "—" : `${formatMetric(value, signed)} kg`;
}

export function SeasonPlanDetails({ record, today }: { record: SeasonHistoryRecord; today: string }) {
  const { season, planEntries } = record;
  const current = season.status === "active" ? planEntries.find((e) => e.month === today.slice(0, 7)) : null;
  return (
    <div className="border-t border-slate-100 px-4 py-3 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200">
      <h3 className="font-bold">月次計画と実績</h3>
      {current && (
        <p className="mt-2 flex flex-wrap gap-x-3 text-xs">
          <span>今月（{current.month}）</span>
          <span>目標 {weight(current.targetWeight)}</span>
          <span>月内の最終測定 {weight(current.actualWeight)}</span>
        </p>
      )}
      {season.status === "completed" && season.monthlyPlanSnapshot === null ? (
        <p className="mt-2 text-amber-700 dark:text-amber-300">終了時に保存された月次計画はありません。</p>
      ) : planEntries.length === 0 ? (
        <p className="mt-2">表示できる月次計画がありません。</p>
      ) : (
        <details className="mt-1">
          <summary className="cursor-pointer py-3 font-semibold text-blue-700 dark:text-blue-300">全期間の月次計画（{planEntries.length}か月）</summary>
          <p className="mb-3 text-xs">実績は月内の最終測定値です。目標差は実績から月の目標を引いた値です。</p>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {planEntries.map((entry) => (
              <li key={entry.month} className="py-3 md:flex md:items-center md:gap-4">
                <div className="flex flex-wrap items-center gap-2 font-semibold md:w-36">
                  {entry.month}
                  <span className="rounded bg-slate-100 px-1 text-xs font-normal dark:bg-slate-800">
                    {entry.source === "manual" ? "手動" : entry.source === "actual_fixed" ? "実績固定" : "自動"}
                  </span>
                </div>
                <dl className="mt-2 grid flex-1 grid-cols-2 gap-2 tabular-nums md:mt-0 md:grid-cols-4 md:text-right [&_dt]:text-xs [&_dt]:text-slate-600 dark:[&_dt]:text-slate-300">
                  <div><dt>目標</dt><dd>{weight(entry.targetWeight)}</dd></div>
                  <div><dt>計画上の増減</dt><dd>{weight(entry.requiredDeltaKg, true)}</dd></div>
                  <div><dt>実績</dt><dd>{weight(entry.actualWeight)}</dd></div>
                  <div><dt>目標差</dt><dd>{weight(metricDifference(entry.actualWeight, entry.targetWeight), true)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
