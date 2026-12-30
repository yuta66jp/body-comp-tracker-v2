import type { SeasonWindow } from "@/lib/utils/seasonComparison";

export function windowLabel(entry: SeasonWindow): string {
  if (entry.status === "future") return "未到来";
  if (entry.status === "outside") return "期間外";
  return entry.avgWeight === null ? "記録なし" : `${entry.avgWeight.toFixed(1)} kg`;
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

export function TodayWindowComparison({ entries, seasons, currentSeason, label }: {
  entries: SeasonWindow[];
  seasons: string[];
  currentSeason: string;
  label: string;
}) {
  const base = entries[seasons.indexOf(currentSeason)]?.avgWeight ?? null;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="font-semibold">{label}の7日平均</h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-300">差 ＝ 基準（{currentSeason}）− 各シーズン</p>
      {entries.map((entry, i) => {
        const diff = base === null || entry.avgWeight === null ? null : Math.round((base - entry.avgWeight) * 10) / 10;
        return (
          <div key={entry.seasonId} className="mt-3 grid grid-cols-[1fr_auto_auto] gap-3 text-sm tabular-nums">
            <span className="min-w-0 break-words">{seasons[i]}</span>
            <span>{windowLabel(entry)}</span>
            <span className="min-w-16 text-right">{seasons[i] === currentSeason ? "基準" : diff === null ? "—" : `${diff > 0 ? "+" : ""}${diff.toFixed(1)} kg`}</span>
          </div>
        );
      })}
      <WindowDetails entries={entries} seasons={seasons} />
    </section>
  );
}
