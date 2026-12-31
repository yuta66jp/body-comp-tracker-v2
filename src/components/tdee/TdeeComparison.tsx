import type { tdeeComparison } from "@/lib/utils/tdeeComparison";
import { shortDate } from "@/lib/utils/tdeeStatus";
import { TdeeSection } from "./TdeeSection";
import { amount } from "./format";

function kg(value: number | null) {
  if (value === null) return "—";
  return (value > 0 ? "+" : value < 0 ? "−" : "") + Math.abs(value).toFixed(2) + " kg";
}

export function TdeeComparison({ comparison }: { comparison: ReturnType<typeof tdeeComparison> }) {
  const { now, before, today, start, previousStart, previousEnd, measured, expected, reference } = comparison;
  const date = (day: string) => shortDate(day, today);
  const labels = [["tdee", "TDEE・14日"], ["intake", "摂取・7日"], ["balance", "収支"]] as const;
  return (
    <TdeeSection title="期間比較・体重変化">
      <div className="grid gap-4 text-sm tabular-nums md:grid-cols-[1.3fr_1fr]">
        <div>
          <div className="flex justify-between gap-1"><h3 className="font-semibold">14日前との比較</h3><span className="text-xs">kcal/日</span></div>
          <table aria-label="14日前との比較" className="mt-2 w-full text-right text-xs sm:text-sm">
            <thead><tr><th className="text-left">指標</th><th>{date(now.date)}</th><th>{date(before.date)}</th><th>変化</th></tr></thead>
            <tbody>{labels.map(([key, label]) => {
              const a = now[key], b = before[key];
              return <tr key={key} className="border-t border-slate-100 dark:border-slate-700">
                <th scope="row" className="py-2 text-left font-normal">{label}</th>
                <td className="font-semibold">{amount(a, key === "balance")}</td>
                <td>{amount(b, key === "balance")}</td>
                <td>{amount(a !== null && b !== null ? Math.round(a) - Math.round(b) : null, true)}</td>
              </tr>;
            })}</tbody>
          </table>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">各日を末日とした平均で比較しています。{reference && "推定の反映時点にご注意ください。"}</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
          <h3 className="font-semibold">体重変化</h3>
          <p className="my-2 text-xs">{date(start)}〜{date(today)} と {date(previousStart)}〜{date(previousEnd)}</p>
          <dl>
            <div className="flex flex-wrap justify-between py-1"><dt>収支からの予測変化</dt><dd>{kg(expected)}</dd></div>
            <div className="flex flex-wrap justify-between py-1"><dt>実際の平均体重の変化</dt><dd>{kg(measured)}</dd></div>
          </dl>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            予測は{date(now.date)}時点の収支を1週間分に換算した目安です。実際の変化は前7日間との平均体重の差です。
            {(expected === null || measured === null) && "データが不足している項目は「—」で表示します。"}
          </p>
        </div>
      </div>
    </TdeeSection>
  );
}
