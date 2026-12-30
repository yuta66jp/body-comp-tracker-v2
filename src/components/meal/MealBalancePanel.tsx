import { mealBalance, type MealGoals } from "@/lib/utils/mealBalance";
import type { NutritionFields } from "@/lib/utils/nutritionRecord";

export function MealBalancePanel({ goals, meal, preview, clearing, date }: {
  goals: MealGoals | null;
  meal: NutritionFields | null;
  preview: boolean;
  clearing: boolean;
  date: string;
}) {
  const balance = mealBalance(goals, meal);
  const energy = balance.calories;
  return (
    <section aria-label="設定目標と残量" className="rounded-xl bg-blue-50 p-3 text-xs text-slate-700 dark:bg-blue-950/50 dark:text-slate-200">
      <p className="mb-1 font-medium">{date} ・ {preview ? "保存後の見込み" : meal ? "保存済みの記録" : "食事は未入力です"}</p>
      {!goals ? <p>設定目標を取得できませんでした。</p>
        : clearing ? <p>食事合計を消去すると、残量は未入力になります。</p>
        : Object.values(goals).every(target => target === null)
          ? <p>目標が未設定です。設定の「目標マクロ」で入力できます。</p>
        : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <span>設定目標 {energy.target}</span>
              {goals.goalCalories !== null && <strong className={`text-sm ${(energy.remaining ?? 0) < 0 ? "text-amber-700 dark:text-amber-300" : "text-blue-700 dark:text-blue-200"}`}>{energy.text}</strong>}
            </div>
            {energy.ratio !== null && (
              <div className="my-2 h-1.5 overflow-hidden rounded-full bg-blue-100 dark:bg-slate-700">
                <div className="h-full rounded-full bg-blue-600 dark:bg-blue-400" style={{ width: `${energy.ratio * 100}%` }} />
              </div>
            )}
            <div className="mt-2 flex flex-wrap justify-between gap-x-2 gap-y-1 tabular-nums">
              <span>P {balance.protein.text}</span>
              <span>F {balance.fat.text}</span>
              <span>C {balance.carbs.text}</span>
            </div>
          </>
        )}
    </section>
  );
}
