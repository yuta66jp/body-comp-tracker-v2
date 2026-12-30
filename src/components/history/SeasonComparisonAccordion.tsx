import { comparisonRows, difference, type MilestoneProps } from "./SeasonComparisonTable";

export function SeasonComparisonAccordion(props: MilestoneProps) {
  const { seasons, currentSeason } = props;
  const base = seasons.indexOf(currentSeason);
  const rows = comparisonRows(props);
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="font-semibold">各時点の7日平均と期間の実測</h3>
      <p className="my-2 break-words text-xs text-slate-600 dark:text-slate-300">差 ＝ 基準（{currentSeason}）− 比較先</p>
      {seasons.map((season, i) => i === base ? null : (
        <details key={season} className="border-t border-slate-200 dark:border-slate-700">
          <summary className="cursor-pointer break-words py-3 text-sm font-medium">{season}</summary>
          <table className="w-full text-right text-xs tabular-nums">
            <thead><tr><th className="text-left">時点</th><th>基準</th><th>比較先</th><th>差</th></tr></thead>
            <tbody>
              {rows.map(({label, values, text}) => (
                <tr key={label}>
                  <th scope="row" className="py-2 text-left">{label}</th>
                  <td>{text[base]}</td><td>{text[i]}</td>
                  <td>{difference(values[base], values[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </section>
  );
}
