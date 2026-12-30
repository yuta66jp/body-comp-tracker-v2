import type { SeasonWindow } from "@/lib/utils/seasonComparison";
import { formatMetric, metricDifference } from "@/lib/utils/seasonMetrics";
import type { SeasonResult } from "@/lib/utils/seasonResults";
import { windowLabel } from "./TodayWindowComparison";

export interface MilestoneProps {
  milestoneRows: { label: string; windows: SeasonWindow[] }[];
  results?: SeasonResult[];
  /** 先頭が基準で、各時点の windows と同じ順序。 */
  seasons: string[];
  isCut: boolean;
}

interface ResultRow {
  label: string;
  values: (number | null)[];
  text: string[];
  dates?: (string | null)[];
}

function measured(weight: number | null, missing: string) {
  return weight === null ? missing : `${formatMetric(weight)} kg`;
}

export function comparisonRows({ milestoneRows, results, isCut }: MilestoneProps): ResultRow[] {
  const rows: ResultRow[] = milestoneRows.map(({ label, windows }) => ({
    label: label === "大会当日" ? "大会当日までの7日平均" : label,
    values: windows.map((entry) => entry.avgWeight),
    text: windows.map(windowLabel),
  }));
  if (results) {
    rows.push({
      label: isCut ? "大会当日実測" : "目標日実測",
      values: results.map((r) => r.targetActual),
      text: results.map((r) => measured(r.targetActual, r.targetMissing)),
      dates: results.map((r) => r.targetDate),
    }, {
      label: "終了体重",
      values: results.map((r) => r.endWeight),
      text: results.map((r) => measured(r.endWeight, r.active ? "進行中" : "未記録")),
      dates: results.map((r) => r.endDate),
    }, {
      label: isCut ? "期間最低体重" : "期間最高体重",
      values: results.map((r) => r.peak?.weight ?? null),
      text: results.map((r) => measured(r.peak?.weight ?? null, "未測定")),
      dates: results.map((r) => r.peak?.date ?? null),
    });
  }
  return rows;
}

export function difference(base: number | null | undefined, peer: number | null | undefined) {
  const diff = metricDifference(base ?? null, peer ?? null);
  return diff === null ? "—" : `${formatMetric(diff, true)} kg`;
}

export function SeasonComparisonTable(props: MilestoneProps) {
  const { seasons, results } = props;
  const multiple = seasons.length > 1;
  return (
    <section>
      <h3 className="font-semibold">{props.isCut ? "大会日を基準にした7日平均と結果" : "開始からの週別平均と結果"}</h3>
      {multiple && <p className="my-2 text-xs text-slate-600 dark:text-slate-300">差 ＝ 基準 − 各シーズン</p>}
      <div className="overflow-x-auto">
        <table aria-label="時点別の比較と実績" className="w-full text-right text-sm tabular-nums">
          <thead><tr>
            <th scope="col" className="text-left">時点</th>
            {seasons.map((season, i) => (
              <th key={results?.[i]?.id ?? season} scope="col" className="min-w-28 max-w-52 p-2 [overflow-wrap:anywhere]">
                {season}{multiple && i === 0 && "（基準）"}
              </th>
            ))}
          </tr></thead>
          <tbody>
            {comparisonRows(props).map(({ label, values, text, dates }) => (
              <tr key={label} className="border-t border-slate-200 dark:border-slate-700">
                <th scope="row" className="min-w-24 py-2 text-left font-medium">{label}</th>
                {seasons.map((season, i) => (
                  <td key={results?.[i]?.id ?? season} className="p-2">
                    {text[i]}
                    {dates?.[i] && <div className="text-xs text-slate-600 dark:text-slate-300">{dates[i]}</div>}
                    {i !== 0 && <div className="text-xs text-slate-500 dark:text-slate-300">{difference(values[0], values[i])}</div>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
