import { addDecimal, formatNutrient } from "@/lib/utils/nutritionPrecision";
import type { DailyLog } from "@/lib/supabase/types";

export type MealTotal = Pick<DailyLog, "calories" | "protein" | "fat" | "carbs">;
export type MealMode = "append" | "replace";

export function afterMeal(saved: MealTotal | null, current: MealTotal, mode: MealMode): MealTotal {
  if (!saved || mode === "replace") return current;
  function add(a: number | null, b: number | null) {
    return a === null || b === null ? null : addDecimal(a, b);
  }
  return {
    calories: add(saved.calories, current.calories),
    protein: add(saved.protein, current.protein),
    fat: add(saved.fat, current.fat),
    carbs: add(saved.carbs, current.carbs),
  };
}

export function MealPreview({ saved, current, after, mode }: {
  saved: MealTotal | null;
  current: MealTotal;
  after: MealTotal;
  mode: MealMode;
}) {
  const row = (label: string, total: MealTotal, accent = false) => (
    <tr className={accent ? "bg-blue-50 font-bold text-blue-800 dark:bg-blue-950/70 dark:text-blue-200" : "border-b border-slate-100 dark:border-slate-700"}>
      <th scope="row" className="py-2 pl-2 text-left font-medium">{label}</th>
      {(["calories", "protein", "fat", "carbs"] as const).map(k =>
        <td key={k} className="py-2 pr-1.5 [overflow-wrap:anywhere]" title={total[k]?.toString()}>
          {total[k] == null ? "不明" : formatNutrient(total[k], k === "calories" ? 0 : 1)}
        </td>
      )}
    </tr>
  );
  return (
    <section id="meal-preview" aria-label="保存後の見込み" className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">保存後の見込み</h3>
      {saved && mode === "replace" && (
        <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          保存済みの {formatNutrient(saved.calories, 0)} kcal を上書きします。
        </p>
      )}
      <table className="mt-2 w-full text-right text-xs tabular-nums text-slate-600 dark:text-slate-300">
        <thead className="text-[11px] text-slate-500 dark:text-slate-400">
          <tr>{["内訳", "kcal", "P(g)", "F(g)", "C(g)"].map((key, i) =>
            <th scope="col" key={key} className={i ? "pr-1.5 font-medium" : "pl-2 text-left font-medium"}>{key}</th>
          )}</tr>
        </thead>
        <tbody>
          {saved && row("保存済み", saved)}
          {row("今回分", current)}
          {row("保存後", after, true)}
        </tbody>
      </table>
    </section>
  );
}
