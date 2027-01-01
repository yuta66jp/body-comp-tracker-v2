import type { Week, WeekModel } from "@/lib/queries/weeklyForecasts";
import { daysBetween } from "./date";
import { accuracy, evaluate, historyFor, representatives, stageOf, targetPhaseOf, type Evaluated, type Stage } from "./weekMetrics";
import { weeklyDefinition, type Horizon } from "./weeklyForecast";

type Stats = ReturnType<typeof accuracy> & { p90: number | null };
export function stats(values: Evaluated[]): Stats {
  const sorted = values.map(v => Math.abs(v.error)).sort((a, b) => a - b);
  return { ...accuracy(values), p90: sorted[Math.ceil(sorted.length * .9) - 1] ?? null };
}

export type Comparison = {
  key: string; id: string; model: WeekModel; opportunities: number;
  offered: number; coverage: number | null; common: Stats; individual: Stats;
};
const signature = (id: string, model: WeekModel, definition: string) =>
  JSON.stringify([id, definition, model.version, model.config.daily_version, model.role]);

function modelRows(weeks: Week[], h: Horizon) {
  const models = new Map<string, { id: string; model: WeekModel; entries: Map<Week, WeekModel> }>();
  for (const w of weeks) {
    for (const [id, model] of Object.entries(w.models)) {
      const key = signature(id, model, w.definition);
      if (!models.has(key)) models.set(key, { id, model, entries: new Map() });
      models.get(key)!.entries.set(w, model);
    }
  }
  const current = weeklyDefinition.primary[String(h) as "7" | "14" | "30"];
  const rank = (id: string) => id === current ? 0 : id === "mean" ? 2 : 1;
  return [...models].sort(([, a], [, b]) => rank(a.id) - rank(b.id));
}

export function comparisonFor(rows: Week[], h: Horizon, season: number | null, stage: Stage, spaced = false) {
  const selected = (w: Week) => stage === "all" || stageOf(w) === stage;
  const reps = representatives(rows, h, null);
  const unresolved = reps.filter(w => !targetPhaseOf(w)?.season_id || stageOf(w) === "unknown").length;
  const ordered = h === 30 && spaced
    ? historyFor(rows, h, season).filter(selected).sort((a, b) => a.origin.localeCompare(b.origin)) : [];
  // The sensitivity check takes exact 30-day offsets, independent of weekday.
  const first = ordered[0]?.origin;
  const weeks = h === 30 && spaced && first
    ? ordered.filter(w => (daysBetween(first, w.origin) ?? -1) % 30 === 0)
    : historyFor(reps, h, season).filter(selected);
  const groups = modelRows(weeks, h).map(([key, { id, model, entries }]) => {
    const individual = new Map<Week, Evaluated>();
    let opportunities = 0, offered = 0;
    for (const [w, m] of entries) {
      if (m.status === "ineligible") continue;
      opportunities++;
      if (m.status === "ready") offered++;
      const result = evaluate(w, m);
      if (result) individual.set(w, result);
    }
    return { key, id, model, opportunities, offered, individual };
  });
  const eligible = groups.filter(g => g.opportunities === weeks.length);
  const common = weeks.filter(w => eligible.some(g => g.model.role === "primary") && eligible.every(g => g.individual.has(w)));
  const items: Comparison[] = groups.map(g => ({
    ...g, individual: stats([...g.individual.values()]),
    common: stats(eligible.includes(g) ? common.map(w => g.individual.get(w)!) : []),
    coverage: g.opportunities ? g.offered / g.opportunities : null,
  }));
  const minimum = common.length ? Math.min(...items.flatMap(r => r.common.mae ?? [])) : null;
  return { items, minimum, common, unresolved, reviewDue: common.length >= 12 };
}

export function reviewAgainst(row: Comparison, used?: Comparison, baseline?: Comparison) {
  if (!used || !baseline || row.common.mae == null || used.common.mae == null || baseline.common.mae == null) return null;
  const improvement = used.common.mae - row.common.mae;
  const againstMean = baseline.common.mae - row.common.mae;
  const ratio = used.common.mae > 0 ? improvement / used.common.mae : null;
  const tail = row.common.p90! <= used.common.p90!;
  const bias = Math.abs(row.common.bias!) <= Math.abs(used.common.bias!);
  const availability = row.coverage! >= used.coverage!;
  return { improvement, againstMean, ratio, tail, bias, availability,
    meets: row.common.count >= 12 && improvement >= .05 - 1e-12 && ratio != null &&
      ratio >= .1 - 1e-12 && againstMean > 0 && tail && bias && availability };
}
