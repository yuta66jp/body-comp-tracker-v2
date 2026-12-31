import { Flame } from "lucide-react";
import type { MacroMetric } from "./macroMetrics";

const badges = {
  calories: "bg-orange-50 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
  protein: "bg-blue-50 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300",
  fat: "bg-amber-50 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  carbs: "bg-teal-50 text-teal-700 dark:bg-teal-900/50 dark:text-teal-300",
};

export function MacroLabel({ metric }: { metric: MacroMetric }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-left text-balance font-medium text-slate-700 md:gap-2 md:text-sm dark:text-slate-200">
      <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-md text-xs font-bold md:size-6 ${badges[metric.key]}`}>
        {metric.key === "calories" ? <Flame size={15} /> : metric.key[0]?.toUpperCase()}
      </span>
      {metric.label}
    </span>
  );
}
