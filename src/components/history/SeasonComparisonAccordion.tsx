import { comparisonRows, difference, type MilestoneProps } from "./SeasonComparisonTable";

export function SeasonComparisonAccordion(props: MilestoneProps) {
  const { seasons, results } = props;
  const rows = comparisonRows(props);
  return (
    <section>
      <h3 className="font-semibold">各時点の7日平均と結果</h3>
      <p className="my-2 text-xs text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">差 ＝ 基準（{seasons[0]}）− 比較先</p>
      {seasons.map((season, i) => i === 0 ? null : (
        <details key={results?.[i]?.id ?? season} className="border-t border-slate-200 dark:border-slate-700">
          <summary className="cursor-pointer py-3 text-sm font-medium [overflow-wrap:anywhere]">{season}</summary>
          <table aria-label={`${seasons[0]}と${season}の比較と実績`} className="w-full table-fixed text-right text-xs tabular-nums [overflow-wrap:anywhere]">
            <thead><tr><th className="w-[26%] text-left">時点</th><th>基準</th><th>比較先</th><th className="w-[19%]">差</th></tr></thead>
            <tbody>
              {rows.map(({ label, values, text, dates }) => (
                <tr key={label} className="border-t border-slate-100 dark:border-slate-800">
                  <th scope="row" className="py-2 text-left font-medium">{label}</th>
                  {[0, i].map((index) => (
                    <td key={index} className="pl-1">
                      {text[index]}
                      {dates?.[index] && <div className="text-slate-600 dark:text-slate-300">{dates[index].slice(0, 5)}<wbr />{dates[index].slice(5)}</div>}
                    </td>
                  ))}
                  <td className="pl-1">{difference(values[0], values[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </section>
  );
}
