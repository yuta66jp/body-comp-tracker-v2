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
export const pfcSeries = [
  { key: "proteinPct", label: "タンパク質", color: "bg-[#447df3] dark:bg-[#679bff]" },
  { key: "fatPct", label: "脂質", color: "bg-[#eca62f] dark:bg-[#f1b353]" },
  { key: "carbsPct", label: "炭水化物", color: "bg-[#14af93] dark:bg-[#33c7a7]" },
] as const;
