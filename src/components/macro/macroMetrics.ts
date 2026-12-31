import type { MacroPeriodStats } from "@/lib/utils/calcMacro";

export const macroMetrics = [
  { key: "calories", label: "カロリー", unit: "kcal", average: "avgCalories" },
  { key: "protein", label: "タンパク質", unit: "g", average: "avgProtein" },
  { key: "fat", label: "脂質", unit: "g", average: "avgFat" },
  { key: "carbs", label: "炭水化物", unit: "g", average: "avgCarbs" },
] as const;

export type MacroMetric = (typeof macroMetrics)[number];

export function displayedAverage(stats: MacroPeriodStats, metric: MacroMetric) {
  const value = stats[metric.average];
  return value === null ? null : Math.round(value);
}
export function signedAmount(value: number) {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return sign + Math.abs(value).toLocaleString("ja-JP");
}
