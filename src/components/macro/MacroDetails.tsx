import { formatNutrient } from "@/lib/utils/nutritionPrecision";
import type { MacroTargetResult } from "@/lib/queries/settings";
import type { MacroDay, MacroKpiData, MacroWeek } from "@/lib/utils/calcMacro";
import { mealDaysLabel } from "@/lib/utils/nutritionRecord";
import { macroMetrics } from "./macroMetrics";

interface Props {
  kpi: MacroKpiData;
  targets: MacroTargetResult;
  days: MacroDay[];
}

function weight(week: MacroWeek) {
  return week.avgWeight === null ? "未測定" : `${week.avgWeight.toFixed(1)} kg（${week.weightDays}日）`;
}

export function MacroDetails({ kpi, targets, days }: Props) {
  const { weekly, prevWeekly, period, weightChangeRate } = kpi;
  const longDate = period.prevStart.slice(0, 4) !== period.end.slice(0, 4);
  const date = (value: string) => (longDate ? value : value.slice(5)).replaceAll("-", "/");
  const intervals = [
    { label: "選択7日", start: period.start, end: period.end, stats: weekly },
    { label: "前7日", start: period.prevStart, end: period.prevEnd, stats: prevWeekly },
  ];
  return (
    <div className="mt-4 space-y-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 sm:p-4 sm:text-sm dark:bg-slate-800 dark:text-slate-300">
      {intervals.map(({ label, start, end, stats }) => {
        const rows = days.filter(d => d.fullDate >= start && d.fullDate <= end);
        const missing = rows.filter(d => d.state === "missing").length;
        const outside = rows.filter(d => d.excluded).length;
        return (
          <p key={label} className="flex flex-wrap gap-x-3">
            <strong>{label}</strong>
            <span>{date(start)}〜{date(end)}</span>
            <span>{mealDaysLabel(stats.days, stats.mealDays)}</span>
            <span>未記録{missing}日{outside > 0 && `・計画対象外${outside}日`}</span>
          </p>
        );
      })}
      {period.bulkStart && (
        <p>増量計画開始日（{period.bulkStart.slice(0, 4) === period.end.slice(0, 4) ? date(period.bulkStart) : period.bulkStart.replaceAll("-", "/")}）以降で、進行中のシーズンに属する記録のみ集計します。</p>
      )}
      <table className="w-full text-right tabular-nums [overflow-wrap:anywhere] [&_th]:text-balance [&_th]:px-0.5">
        <caption className="sr-only">項目別の集計日数と比較の基準</caption>
        <thead>
          <tr>
            <th scope="col" className="text-left">栄養素</th>
            <th scope="col">対象<span className="sr-only sm:not-sr-only">日数</span></th>
            <th scope="col"><span className="sr-only sm:not-sr-only">現在の</span>目標</th>
            <th scope="col">前7日<span className="sr-only sm:not-sr-only">平均</span></th>
          </tr>
        </thead>
        <tbody>
          {macroMetrics.map(metric => {
            const { key, label, unit } = metric;
            const target = targets[key];
            const previous = prevWeekly[metric.average];
            return (
              <tr key={key} className="border-t border-slate-200 dark:border-slate-700">
                <th className="py-2 text-left font-medium" scope="row">{label}</th>
                <td>{weekly.samples[key]}日</td>
                <td>{target === null ? (targets.kind === "error" ? "取得不可" : "未設定") : `${formatNutrient(target, metric.digits)} ${unit}`}</td>
                <td>{previous === null ? "—" : `${formatNutrient(previous, metric.digits)} ${unit}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>確定済みと旧記録を対象に、項目ごとに記録のある日で平均します。入力中は日別のみです。目標差は過去の期間も現在の目標を実績から引いた値です。</p>
      <p>
        PFCの熱量比は3項目が揃う日が対象です。タンパク質・脂質・炭水化物をそれぞれ4・9・4 kcal/gで換算し、合計を100%とします。
        {weekly.pfcRatio
          ? `対象${weekly.pfcDays}日、PFC由来は平均${formatNutrient(weekly.pfcRatio.totalKcal, 0)} kcal/日です。記録カロリーと異なる場合があります。`
          : "対象0日のため算出できません。"}
      </p>
      <p className="border-t border-slate-200 pt-2 tabular-nums dark:border-slate-700">
        <strong>平均体重</strong>（前7日 → 選択7日） {weight(prevWeekly)} → {weight(weekly)}
        {weightChangeRate === null ? "　変化率は比較できません" : `　${weightChangeRate > 0 ? "+" : ""}${weightChangeRate.toFixed(2)}%`}
      </p>
    </div>
  );
}
