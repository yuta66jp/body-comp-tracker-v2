import { formatNutrient } from "@/lib/utils/nutritionPrecision";
import { ChevronDown } from "lucide-react";
import type { DataQualityReport, AnomalyEntry } from "@/lib/utils/calcDataQuality";

const anomalyLabels: Record<AnomalyEntry["type"], string> = {
  weight_jump: "体重の急変", calories_low: "摂取カロリーが低め", calories_high: "摂取カロリーが高め",
};

export function DataQualityBadge({ report }: { report: DataQualityReport }) {
  const { period7, duplicateDates } = report;
  const { missingFields, anomalies, pendingMeals = [] } = period7;
  const missing = [
    { name: "体重", days: period7.weightMissingDays },
    { name: "カロリー", days: period7.caloriesMissingDays },
    { name: "便通", days: missingFields.bowelMovementDays },
    { name: "勤務形態", days: missingFields.workModeDays },
    { name: "トレーニング", days: missingFields.trainingTypeDays },
  ].filter(item => item.days > 0);
  const checks = [
    missing.length && `未入力の${missing.length}項目`,
    anomalies.length && `異常値候補${anomalies.length}件`,
    duplicateDates.length && `重複${duplicateDates.length}日`,
  ].filter(Boolean).join("・");
  const score = <span className="font-semibold tabular-nums">{period7.score} / 100</span>;

  if (!checks && !pendingMeals.length) {
    return <p className="px-2 text-xs text-slate-600 dark:text-slate-300">直近7日のデータ品質　{score}</p>;
  }

  return (
    <details className="group/quality rounded-xl border border-slate-200 bg-white text-sm dark:border-slate-700 dark:bg-slate-900">
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-4 py-2 text-xs sm:text-sm focus-visible:outline-2 focus-visible:outline-blue-500 [&::-webkit-details-marker]:hidden">
        <span>直近7日のデータ品質</span>
        {score}
        {checks && <span className="font-medium text-amber-800 dark:text-amber-300">{checks}を確認</span>}
        {!!pendingMeals.length && <span className="text-blue-700 dark:text-blue-300">食事入力中 {pendingMeals.length}日</span>}
        <ChevronDown aria-hidden size={16} className="ml-auto group-open/quality:rotate-180" />
      </summary>
      <ul className="space-y-1 border-t border-slate-100 px-4 py-3 text-slate-700 dark:border-slate-700 dark:text-slate-200">
        {missing.map(({ name, days }) => <li key={name}>{name}の未入力　{days}日</li>)}
        {anomalies.map(({ date, type, detail }) => (
          <li key={date + type}>{date}　{anomalyLabels[type]}　{detail}</li>
        ))}
        {!!duplicateDates.length && <li>記録の重複（全期間）　{duplicateDates.join("、")}</li>}
        {!!pendingMeals.length && (
          <li>
            入力中の食事は減点せず、週の食事平均から除外します。<br />
            {pendingMeals.map(meal => `${meal.date}（${formatNutrient(meal.calories, 0)} kcal）`).join("、")}
          </li>
        )}
      </ul>
    </details>
  );
}
