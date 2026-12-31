import type { Season } from "@/lib/domain/season";
import { previewSeasonGoalChange, type GoalChangePreview } from "@/lib/utils/seasonMonthlyPlan";

export function SeasonPlanReview({ season, preview }: { season: Season; preview: GoalChangePreview }) {
  const before = season.targetWeight !== null && season.monthlyPlanStartMonth && season.monthlyPlanStartWeight !== null
    ? previewSeasonGoalChange({
        phase: season.phase, startDate: season.startDate, startWeight: season.startWeight,
        planStartDate: season.monthlyPlanStartDate ?? season.startDate, planStartMonth: season.monthlyPlanStartMonth,
        planStartWeight: season.monthlyPlanStartWeight, targetDate: season.targetDate,
        targetWeight: season.targetWeight, overrides: season.monthlyPlanOverrides,
      }, season.targetDate, season.targetWeight)
    : null;
  const previous = new Map(before?.entries.map(e => [e.month, e.targetWeight]));
  const removed = before?.entries.filter(e => !preview.entries.some(next => e.month === next.month));
  return (
    <div className="mt-4">
      <p className="font-semibold">再計算後の月別目標</p>
      {preview.removedOverrides.length > 0 && (
        <p className="mt-2 rounded-xl bg-amber-100 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          保存時に解除される手動設定: {preview.removedOverrides.map(item => item.month).join("、")}
        </p>
      )}
      {preview.retainedOverrides.length > 0 && (
        <p className="mt-2">保持する手動設定　{preview.retainedOverrides.map(item => item.month).join("、")}</p>
      )}
      {removed && removed.length > 0 && <p className="mt-2">計画から外れる月　{removed.map(e => e.month).join("、")}</p>}
      <ul className="mt-3 divide-y divide-slate-200 tabular-nums dark:divide-slate-700">
        {preview.entries.map((entry, index) => {
          const old = previous.get(entry.month);
          const kind = index === preview.entries.length - 1 ? "最終目標" : entry.source === "manual" ? "手動" : "自動";
          return (
            <li key={entry.month} className="flex flex-wrap justify-between gap-x-3 py-2">
              <span>{entry.month}: {entry.targetWeight.toFixed(1)} kg（{kind}）</span>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {old === undefined ? (before ? "新規" : "変更前の値なし") :
                  old === entry.targetWeight ? "体重の変更なし" : "変更前 " + old.toFixed(1) + " kg"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
