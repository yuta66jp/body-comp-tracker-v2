import { addDecimal, formatNutrient, signedNutrient } from "@/lib/utils/nutritionPrecision";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import { getNutritionState, nutritionStateLabels, nutritionUsage } from "@/lib/utils/nutritionRecord";

type Meal = Pick<DashboardDailyLog, "log_date" | "calories" | "nutrition_status">;

interface Props {
  log: Meal;
  ascending: Meal[];
  today: string;
}

export function RecentMeal({ log, ascending, today }: Props) {
  const state = getNutritionState(log, today);
  const previous = ascending[ascending.findIndex(row => row.log_date === log.log_date) - 1];
  const difference = previous && nutritionUsage(state).weekly &&
    nutritionUsage(getNutritionState(previous, today)).weekly &&
    log.calories != null && previous.calories != null
    ? addDecimal(log.calories, -previous.calories) : null;

  return (
    <div className="text-xs text-slate-600 dark:text-slate-300">
      {state !== "missing" && <span className="tabular-nums">{formatNutrient(log.calories, 0)} kcal</span>}
      <div className={state === "draft" ? "text-blue-700 dark:text-blue-300" : undefined}>
        {nutritionStateLabels[state]}
      </div>
      {previous && difference !== null && (
        <div>前回比（{previous.log_date}）<wbr />{signedNutrient(difference, 0)} kcal</div>
      )}
    </div>
  );
}
