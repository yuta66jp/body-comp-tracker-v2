import type { Week } from "@/lib/queries/weeklyForecasts";
import { weeklyDefinition } from "@/lib/utils/weeklyForecast";

export const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900 md:p-6";
export const muted = "text-sm text-slate-600 dark:text-slate-400";
export const optionClass = "min-h-11 rounded-lg px-2 text-sm font-semibold text-slate-600 aria-pressed:bg-blue-600 aria-pressed:text-white dark:text-slate-300 md:px-5";

export function shortDay(d: string) {
  return Number(d.slice(5, 7)) + "/" + Number(d.slice(8));
}
export function range(w: Week) {
  return shortDay(w.week_start) + "〜" + shortDay(w.week_end);
}
export function modelName(id: string) {
  return Object.hasOwn(weeklyDefinition.models, id)
    ? weeklyDefinition.models[id as keyof typeof weeklyDefinition.models] : id;
}

export function reasonText(w: Week) {
  return new Map([
    ["stale", "最後の測定から7日以上経過しています"],
    ["no_weight", "体重の記録がありません"],
    ["too_few", "直近7日の測定が4日未満です"],
    ["theta:short_history", "計算に必要な期間の記録が不足しています"],
  ]).get(w.primary.reason ?? "") ?? "予測値を算出できませんでした";
}

const parts = new Map([["kalman", "カルマン"], ["theta", "Theta"], ["mean", "直近7日平均"],
  ["np", "NeuralProphet"], ["holt", "減衰Holt"], ["local", "局所線形"]]);

export const exceptionReason = new Map([["gap", "測定の間隔"], ["jump", "急な変化"]]);

export function recipe(weights?: Record<string, number>) {
  return Object.entries(weights ?? {}).map(([key, v]) => (parts.get(key) ?? key) + " " + v * 100 + "%").join(" ＋ ");
}
