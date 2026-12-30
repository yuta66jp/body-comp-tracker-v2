import type { SeasonPhase } from "@/lib/domain/season";
import { formatMetric, metricDifference } from "@/lib/utils/seasonMetrics";
import type { SeasonResult } from "@/lib/utils/seasonResults";

/** 表示対象の開始日順で比べる。未測定の季を飛ばして別の相手との差は作らない。 */
export function SeasonLowChart({ results, phase }: {
  results: SeasonResult[];
  phase: SeasonPhase;
}) {
  const ordered = [...results].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id);
  const label = phase === "Cut" ? "最低体重" : "最高体重";
  const max = ordered.reduce((n, r) => Math.max(n, r.peak?.weight ?? 0), 0);
  const scale = Math.ceil(max / 5) * 5;

  return (
    <section className="border-t border-slate-200 pt-4 dark:border-slate-700">
      <h3 className="font-semibold">シーズン別の{label}の推移</h3>
      {ordered.length > 1 && (
        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          表示中のシーズンを開始日順に並べています。前シーズン差は各シーズンの{label}から直前の行の{label}を引いた値です。
        </p>
      )}
      {max > 0 && (
        <div className="mt-3 flex justify-between text-xs tabular-nums text-slate-500 dark:text-slate-400" aria-hidden="true">
          <span>0 kg</span><span>{scale} kg</span>
        </div>
      )}
      <ol className="divide-y divide-slate-100 text-sm tabular-nums dark:divide-slate-800">
        {ordered.map((row, index) => {
          const previous = ordered[index - 1];
          const diff = row.active || previous?.active ? null
            : metricDifference(row.peak?.weight ?? null, previous?.peak?.weight ?? null);
          const base = results.length > 1 && row.id === results[0]?.id;
          return (
            <li key={row.id} className="space-y-1.5 py-3 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <h4 className="font-semibold">
                  {row.name}
                  {base && <span className="ml-1 text-xs text-blue-700 dark:text-blue-300">基準</span>}
                </h4>
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  {row.startDate} 〜 {row.active ? "進行中" : row.endDate ?? "終了日未設定"}
                </span>
              </div>
              {row.peak && (
                <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                  <div
                    className={`h-full rounded-full ${base ? "bg-blue-600 dark:bg-blue-300" : "bg-slate-400 dark:bg-slate-500"}`}
                    style={{ width: `${row.peak.weight / scale * 100}%` }}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                {row.peak ? (
                  <span>
                    <strong className="text-sm text-slate-800 dark:text-slate-100">{formatMetric(row.peak.weight)} kg</strong>
                    {row.active && "（暫定）"}　測定日 {row.peak.date}
                  </span>
                ) : <span>未測定</span>}
                {previous && diff !== null && (
                  <span>前シーズン差 {formatMetric(diff, true)} kg（{row.name} − {previous.name}）</span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
