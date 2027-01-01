export const macroMetrics = [
  { key: "calories", label: "カロリー", unit: "kcal", digits: 0, average: "avgCalories" },
  { key: "protein", label: "タンパク質", unit: "g", digits: 1, average: "avgProtein" },
  { key: "fat", label: "脂質", unit: "g", digits: 1, average: "avgFat" },
  { key: "carbs", label: "炭水化物", unit: "g", digits: 1, average: "avgCarbs" },
] as const;

export type MacroMetric = (typeof macroMetrics)[number];

export const pfcSeries = [
  { key: "proteinPct", label: "タンパク質", color: "bg-[#447df3] dark:bg-[#679bff]", fill: "fill-[#447df3] dark:fill-[#679bff]" },
  { key: "fatPct", label: "脂質", color: "bg-[#eca62f] dark:bg-[#f1b353]", fill: "fill-[#eca62f] dark:fill-[#f1b353]" },
  { key: "carbsPct", label: "炭水化物", color: "bg-[#14af93] dark:bg-[#33c7a7]", fill: "fill-[#14af93] dark:fill-[#33c7a7]" },
] as const;
export type TrendMetric = MacroMetric["key"] | "ratio";

export const intakeColors = {
  calories: "fill-[#3979e6] dark:fill-[#72a6ff]",
  protein: "fill-[#447df3] dark:fill-[#679bff]",
  fat: "fill-[#eca62f] dark:fill-[#f1b353]",
  carbs: "fill-[#14af93] dark:fill-[#33c7a7]",
};
