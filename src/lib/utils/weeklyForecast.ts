import definition from "../../../ml-pipeline/weekly.json";
import { addDaysStr, isValidDateParam } from "./date";

export type Horizon = 7 | 14 | 30;
export type ForecastRole = "primary" | "candidate" | "baseline";
export type ForecastStatus = "ready" | "held" | "failed" | "ineligible";
export const weeklyDefinition = definition;
export const horizonNames = { 7: "翌週", 14: "翌々週", 30: "30日先" } as const;

export function isHorizon(value: number): value is Horizon {
  return definition.horizons.includes(value);
}

export function targetWeek(origin: string, horizon: number) {
  if (!isValidDateParam(origin) || !isHorizon(horizon)) return null;
  const start = addDaysStr(origin, horizon - 6);
  const end = addDaysStr(origin, horizon);
  if (!start || !end) return null;
  const day = new Date(origin + "T00:00:00Z").getUTCDay() || 7;
  return { start, end, representative: day === definition.representativeIsoDay };
}
