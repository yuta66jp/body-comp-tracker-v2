import { formatNutrient } from "@/lib/utils/nutritionPrecision";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import type { WeeklyReviewData } from "@/lib/utils/calcWeeklyReview";

interface Props {
  data: WeeklyReviewData;
  progress: string;
  warning?: string;
  children: ReactNode;
}

export function WeeklySummary({ data, progress, warning, children }: Props) {
  const { avgCalories, daysLogged, mealDays } = data.nutrition;
  const days = !mealDays || mealDays.legacy || !daysLogged ? `集計${daysLogged}日` : `確定${mealDays.confirmed}日`;
  const period = data.weekLabel.split("〜").map(date => date.slice(5).replace("-", "/")).join("〜");

  return (
    <details className="group/week rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <summary className="grid min-h-11 cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 rounded-2xl px-4 py-3 focus-visible:outline-2 focus-visible:outline-blue-500 sm:grid-cols-[1fr_auto_auto] sm:gap-x-5 sm:px-5 sm:py-4 [&::-webkit-details-marker]:hidden">
        <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold">
          直近7日
          <span className="text-xs font-normal tabular-nums text-slate-600 dark:text-slate-300">{period}</span>
        </span>
        <span className="col-span-2 row-start-2 text-balance text-sm font-medium sm:col-span-1">{progress}</span>
        <span className="col-span-2 flex flex-wrap items-baseline gap-x-2 text-xs text-slate-600 sm:col-span-1 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:flex-row sm:items-baseline lg:text-sm dark:text-slate-300">
          平均摂取量
          <strong className="text-base tabular-nums text-slate-900 dark:text-white">
            {avgCalories === null ? "未集計" : formatNutrient(avgCalories, 0) + " kcal"}
          </strong>
          {days}
        </span>
        <span className="col-start-2 row-start-1 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 sm:col-start-3 sm:row-span-2 dark:text-blue-300">
          <span className="group-open/week:hidden">詳細</span>
          <span className="hidden group-open/week:inline">閉じる</span>
          <ChevronDown aria-hidden size={16} className="group-open/week:rotate-180" />
        </span>
        {warning && <span className="col-span-full text-xs text-amber-800 dark:text-amber-300">{warning}</span>}
      </summary>
      <div className="space-y-3 border-t border-slate-100 p-1 sm:p-3 dark:border-slate-700">
        {children}
      </div>
    </details>
  );
}
