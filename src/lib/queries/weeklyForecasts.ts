import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/types";
import type { ForecastRole, ForecastStatus, Horizon } from "@/lib/utils/weeklyForecast";
import { isHorizon, targetWeek, weeklyDefinition } from "@/lib/utils/weeklyForecast";
import type { QueryResult } from "./queryResult";
import { fetchAllPages } from "./fetchAllPages";
import { fetchSeasons } from "./seasons";
import { toJstDateStr } from "@/lib/utils/date";
import { unscoredPhase } from "@/lib/utils/weekMetrics";

export type WeekModel = {
  role: ForecastRole;
  status: ForecastStatus;
  version: string;
  value?: number;
  reason?: string;
  config: { weights?: Record<string, number>; branch?: string; daily_version?: string };
};
type Season = Pick<Tables<"seasons">, "id" | "name" | "phase" | "start_date" | "end_date" | "start_weight" |
  "target_date" | "target_weight" | "monthly_plan_start_date" | "monthly_plan_start_month" |
  "monthly_plan_start_weight" | "monthly_plan_overrides">;
type Score = Omit<Tables<"forecast_week_scores">, "user_id" | "phase"> & {
  phase: { season_id?: number | null; name?: string; phase?: string; crosses?: boolean; transition?: boolean; unknown?: boolean };
  rescored?: boolean;
};
type Row = Tables<"forecast_weeks"> & {
  latest_score?: Tables<"forecast_week_scores">[];
  first_scored?: { revision: number }[];
};
export type Week = Omit<Row, "user_id" | "latest_score" | "first_scored" | "horizon" | "models" | "context"> & {
  horizon: Horizon;
  models: Record<string, WeekModel>;
  primary: WeekModel;
  primaryId: string;
  context: { season?: Season; stage?: string; plan_version?: string; gap?: number; recent_days?: number };
  score: Score | null;
  /** 未採点の試行にも付ける閲覧時の対象週情報。予測時点の context は保持する。 */
  targetPhase?: Score["phase"];
};
export type WeekHistory = { weeks: Week[]; scoreError: boolean; seasonError?: boolean };

function decode(row: Row): Week {
  const { user_id: owner, horizon, models, context, latest_score: scores, first_scored, ...base } = row;
  const week = targetWeek(row.origin, horizon);
  if (!isHorizon(horizon) || !owner || !week || week.start !== row.week_start || week.end !== row.week_end ||
      week.representative !== row.representative || !context || typeof context !== "object" || !models ||
      !["served", "attempt"].includes(row.mode)) throw Error("invalid weekly target");

  const entries = Object.entries(models as Record<string, WeekModel>);
  const primary = entries.filter(([, m]) => m.role === "primary");
  for (const [, m] of entries) {
    if (!m.version || !m.config || (m.status === "ready" ? !(Number.isFinite(m.value) && m.value! > 0)
      : !["failed", "held", "ineligible"].includes(m.status) || !m.reason)) throw Error("invalid model");
  }
  if (primary.length !== 1 || (row.mode === "served" && primary[0]![1].status !== "ready")) throw Error("invalid primary");
  const score = scores?.reduce((a, b) => !a || b.revision > a.revision ? b : a, null as NonNullable<typeof scores>[number] | null);
  if (score && (score.user_id !== owner || score.forecast_id !== row.id || score.week_start !== week.start ||
      score.week_end !== week.end || !score.phase || !["scored", "pending", "insufficient"].includes(score.status) ||
      (score.status === "scored" ? score.valid_days !== 7 || !Number.isFinite(score.actual) || score.actual! <= 0
        : score.actual !== null))) throw Error("invalid score");
  const [primaryId, main] = primary[0]!;
  const { user_id: scoreOwner, ...details } = score ?? {};
  const scored = first_scored ?? scores?.filter(s => s.status === "scored" && s.user_id === owner && s.forecast_id === row.id);
  const rescored = score?.status === "scored" && !!scored?.some(s => s.revision < score.revision);
  return { ...base, horizon, models: Object.fromEntries(entries), primary: main, primaryId,
    context: context as Week["context"], score: scoreOwner ? { ...details as Score, rescored } : null };
}

// Each origin has at most one served set. Until then expose its most recent attempt.
export function selectWeeks(rows: Row[]): Week[] {
  const selected = new Map<string, Week>();
  const owner = rows[0]?.user_id;
  for (const row of rows) {
    if (row.user_id !== owner) throw Error("mixed weekly owners");
    if (row.mode === "preview") continue;
    const item = decode(row);
    const key = item.origin + "/" + item.horizon;
    const prior = selected.get(key);
    if (!prior || (prior.mode !== "served" && (item.mode === "served" || item.cutoff > prior.cutoff))) {
      selected.set(key, item);
    }
  }
  return [...selected.values()].sort((a, b) => b.origin.localeCompare(a.origin) || a.horizon - b.horizon);
}

const failure = { kind: "error", message: "週平均予測を取得できませんでした" } as const;
const missing = (code: string) => code === "PGRST205" || code === "42P01";

export async function fetchWeekHistory(): Promise<QueryResult<WeekHistory>> {
  try {
    const db = await createClient();
    const read = (withScores: boolean) => fetchAllPages<Row>((from, to) => {
      const table = db.from("forecast_weeks");
      // 進捗更新でも版は増えるため、最新の詳細に加えて最初の確定版番号だけ取得する。
      // PostgREST で両方に別名を付け、同じ関連の並び順と件数指定が混ざらないようにする。
      const source = withScores ? table.select("*,latest_score:forecast_week_scores(*),first_scored:forecast_week_scores(revision)", { count: "exact" })
        : table.select("*", { count: "exact" });
      const query = source.neq("mode", "preview").order("origin", { ascending: false }).order("horizon")
        .order("cutoff", { ascending: false }).order("id").range(from, to);
      return withScores ? query.order("revision", { referencedTable: "latest_score", ascending: false })
        .limit(1, { referencedTable: "latest_score" })
        .eq("first_scored.status", "scored").order("revision", { referencedTable: "first_scored", ascending: true })
        .limit(1, { referencedTable: "first_scored" }) : query;
    });
    const first = await read(true);
    const result = first.error ? await read(false) : first;
    if (result.error && !missing(result.error.code)) return failure;
    const weeks = selectWeeks(result.data ?? []);
    const today = toJstDateStr();
    const unscored = weeks.filter(w => !w.score && w.origin <= today);
    if (!first.error && unscored.length) {
      const seasons = await fetchSeasons();
      if (seasons.kind === "error") return { kind: "ok", data: { weeks, scoreError: false, seasonError: true } };
      for (const w of unscored) w.targetPhase = unscoredPhase(w, seasons.data, today);
    }
    return { kind: "ok", data: { weeks, scoreError: !!first.error && !result.error } };
  } catch {
    return failure;
  }
}

export async function fetchHomeWeeks(): Promise<QueryResult<Week[]>> {
  try {
    const db = await createClient();
    const rows = await Promise.all(weeklyDefinition.horizons.map(async (h) => {
      const { data, error } = await db.from("forecast_weeks").select("*")
        .eq("horizon", h).neq("mode", "preview").order("origin", { ascending: false })
        .order("mode", { ascending: false }).order("cutoff", { ascending: false }).order("id").limit(1);
      if (error && !missing(error.code)) throw Error("weekly read");
      return data ?? [];
    }));
    const weeks = selectWeeks(rows.flat());
    return { kind: "ok", data: weeks.map(w => ({ ...w, models: { [w.primaryId]: w.primary } })) };
  } catch {
    return failure;
  }
}
