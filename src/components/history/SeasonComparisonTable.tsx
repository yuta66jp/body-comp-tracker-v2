import type { SeasonMeta } from "@/lib/utils/calcSeason";
import type { SeasonWindow } from "@/lib/utils/seasonComparison";
import { windowLabel } from "./TodayWindowComparison";

export interface MilestoneProps {
  milestoneRows: { label: string; windows: SeasonWindow[] }[];
  seasonMeta: SeasonMeta[];
  seasons: string[];
  currentSeason: string;
  isCut: boolean;
  deadlineLabel: string;
}

export function comparisonRows({ milestoneRows, seasonMeta, seasons, isCut }: MilestoneProps) {
  const peaks = seasons.map((season) => seasonMeta.find((meta) => meta.season === season)?.peakWeight ?? null);
  return [
    ...milestoneRows.map(({ label, windows }) => ({
      label, values: windows.map((entry) => entry.avgWeight), text: windows.map(windowLabel),
    })),
    { label: isCut ? "最低体重" : "最高体重", values: peaks,
      text: peaks.map((v) => v === null ? "記録なし" : `${v.toFixed(1)} kg`) },
  ];
}

export function difference(base: number | null | undefined, peer: number | null | undefined) {
  if (base == null || peer == null) return "—";
  const delta = Math.round((base - peer) * 10) / 10;
  return `${delta > 0 ? "+" : ""}${delta.toFixed(1)} kg`;
}

export function SeasonComparisonTable(props: MilestoneProps) {
  const { seasons, currentSeason, deadlineLabel } = props;
  const base = seasons.indexOf(currentSeason);
  return (
    <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="font-semibold">{props.isCut ? `${deadlineLabel}を基準にした比較` : "開始からの週別比較"}</h3>
      <p className="my-2 text-xs text-slate-600 dark:text-slate-300">各時点までの7日平均・差は基準 − 各シーズン</p>
      <table className="w-full text-right text-sm tabular-nums">
        <thead><tr>
          <th scope="col" className="text-left">時点</th>
          {seasons.map((season, i) => <th key={season} scope="col" className="min-w-32 p-2">{season}{i === base && "（基準）"}</th>)}
        </tr></thead>
        <tbody>
          {comparisonRows(props).map(({label, values, text}) => (
            <tr key={label} className="border-t border-slate-200 dark:border-slate-700">
              <th scope="row" className="whitespace-nowrap text-left">{label}</th>
              {seasons.map((season, i) => (
                <td key={season} className="p-2">
                  {text[i]}
                  {i !== base && <div className="text-xs text-slate-500 dark:text-slate-300">{difference(values[base], values[i])}</div>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
