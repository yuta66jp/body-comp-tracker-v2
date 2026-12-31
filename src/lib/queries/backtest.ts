/**
 * forecast_backtest_runs / forecast_backtest_metrics テーブルの read 責務を集約する。
 *
 * - fetchLatestRuns()          : 系列ごとに最新と前回の実行を返す
 * - fetchMetrics()             : 指定 run_id のメトリクスを取得する
 * - fetchFlaggedLogsForRun()   : 指定日付範囲の cheat / travel フラグ付き daily_logs を取得する
 *                                (除外日一覧の再導出に使用)
 *
 * write 系はここに含めない。
 * UI 固有の表示文言はここに含めない。
 */
import { buildExclusionList, buildLongEventBlocks, buildLongEventExclusionList, parseRunConfig, type LongEventBlock } from "@/lib/utils/backtestExclusion";
import { createClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/queries/fetchAllPages";
import type { ForecastBacktestRun, ForecastBacktestMetric, Json } from "@/lib/supabase/types";
import type { QueryResult } from "./queryResult";

/**
 * config.series_type を安全に読み出す。
 * 旧来の run (series_type なし) は "daily" として扱う。
 */
function getSeriesType(run: ForecastBacktestRun): string {
  const cfg = run.config;
  if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) {
    const st = (cfg as Record<string, Json>)["series_type"];
    if (typeof st === "string") return st;
  }
  return "daily";
}

/** config JSON から文字列フィールドを安全に読み出す。存在しない場合は null。 */
function cfgStr(run: ForecastBacktestRun, key: string): string | null {
  const cfg = run.config;
  if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) {
    const v = (cfg as Record<string, Json>)[key];
    if (typeof v === "string") return v;
  }
  return null;
}

/** config JSON から数値フィールドを安全に読み出す。存在しない場合は null。 */
function cfgNum(run: ForecastBacktestRun, key: string): number | null {
  const cfg = run.config;
  if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) {
    const v = (cfg as Record<string, Json>)[key];
    if (typeof v === "number") return v;
  }
  return null;
}

/**
 * prev run の実行条件が current run と比較可能か判定する。
 *
 * 判定フィールド:
 *   - horizons         : 評価ホライズンセットが異なると同じホライズンの MAE を比較できない
 *   - feature_set      : 使用特徴量セットが異なると別実験とみなす
 *   - origin_step_days : 評価ウィンドウのサンプリング間隔が異なると評価精度の分母が変わる
 *
 * フィールドが旧 run に存在しない場合は比較可能とみなす (graceful fallback)。
 * eval_policies は BacktestComparison が all_days のみ参照するため判定不要。
 */
function isRunComparable(current: ForecastBacktestRun, prev: ForecastBacktestRun): boolean {
  // horizons: top-level number[] カラムで比較 (順序不同)
  const curH = [...(current.horizons ?? [])].sort((a, b) => a - b);
  const preH = [...(prev.horizons    ?? [])].sort((a, b) => a - b);
  if (curH.length !== preH.length || curH.some((v, i) => v !== preH[i])) return false;

  // feature_set: config JSON フィールド (どちらかが読めない場合はスキップ)
  const curFs = cfgStr(current, "feature_set");
  const preFs = cfgStr(prev,    "feature_set");
  if (curFs !== null && preFs !== null && curFs !== preFs) return false;

  // origin_step_days: config JSON フィールド (どちらかが読めない場合はスキップ)
  const curStep = cfgNum(current, "origin_step_days");
  const preStep = cfgNum(prev,    "origin_step_days");
  if (curStep !== null && preStep !== null && curStep !== preStep) return false;

  return true;
}

/**
 * 正の件数の指標がある実行を、系列で絞ってから2件ずつ読む。
 * 旧来の run (config.series_type なし) は daily として扱う。
 *
 * 戻り値:
 *   kind: "ok"    — 取得成功。各 run が null = バックテスト未実行 / 前回なし（正常な空状態）。
 *   kind: "error" — DB フェッチ失敗。呼び出し側で error banner を表示すること。
 *
 * エラー時に null を返すと「バックテスト未実行」と誤表示されるため QueryResult を使用する。
 */
export async function fetchLatestRuns(): Promise<QueryResult<{
  dailyRun: ForecastBacktestRun | null;
  sma7Run: ForecastBacktestRun | null;
  prevDailyRun: ForecastBacktestRun | null;
  prevSma7Run: ForecastBacktestRun | null;
  /** true = 前回 daily run と実行条件が一致し、前回比として比較可能。false = 条件が異なり比較不可。 */
  prevDailyRunComparable: boolean;
  /** true = 前回 sma7 run と実行条件が一致し、前回比として比較可能。false = 条件が異なり比較不可。 */
  prevSma7RunComparable: boolean;
  dailyError: boolean;
  sma7Error: boolean;
}>> {
  const supabase = await createClient();
  async function series(name: "daily" | "sma7") {
    try {
      const query = supabase.from("forecast_backtest_runs")
        .select("*, forecast_backtest_metrics!inner(n_predictions)")
        .gt("forecast_backtest_metrics.n_predictions", 0);
      const filter = name === "daily"
        ? "config->>series_type.is.null,config->>series_type.eq.daily"
        : "config->>series_type.eq.sma7";
      const result = await query.or(filter).order("created_at", { ascending: false })
        .order("id", { ascending: false }).limit(2);
      return { rows: (result.data ?? []).filter(r => getSeriesType(r) === name), error: result.error };
    } catch {
      return { rows: [], error: { message: "検証履歴を取得できませんでした" } };
    }
  }
  const [daily, sma7] = await Promise.all([series("daily"), series("sma7")]);
  if (daily.error && sma7.error) return { kind: "error", message: daily.error.message };
  const dailyRuns = daily.rows;
  const sma7Runs = sma7.rows;

  // 前回 run が存在する場合のみ比較可能性を判定する。
  // 前回 run が存在しない場合は true にしておくが、prev metrics が空なので MaeDeltaBadge は表示されない。
  const prevDailyRunComparable =
    dailyRuns[0] && dailyRuns[1] ? isRunComparable(dailyRuns[0], dailyRuns[1]) : true;
  const prevSma7RunComparable =
    sma7Runs[0] && sma7Runs[1] ? isRunComparable(sma7Runs[0], sma7Runs[1]) : true;

  return {
    kind: "ok",
    data: {
      dailyError: !!daily.error,
      sma7Error: !!sma7.error,
      dailyRun:              dailyRuns[0] ?? null,
      sma7Run:               sma7Runs[0]  ?? null,
      prevDailyRun:          dailyRuns[1] ?? null,
      prevSma7Run:           sma7Runs[1]  ?? null,
      prevDailyRunComparable,
      prevSma7RunComparable,
    },
  };
}

/**
 * 指定 run_id のメトリクスを horizon_days 昇順で取得する。
 *
 * 戻り値:
 *   kind: "ok"    — 取得成功。data が空配列 = 指標データ未生成（正常な空状態）。
 *   kind: "error" — DB フェッチ失敗。呼び出し側で error banner を表示すること。
 *
 * run の存在は fetchLatestRuns で確認済みのうえで呼ばれるため、
 * エラー時に空配列を返すと「指標データが見つかりませんでした」と誤表示されるおそれがある。
 */
export async function fetchMetrics(runId: string): Promise<QueryResult<ForecastBacktestMetric[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("forecast_backtest_metrics")
    .select("*")
    .eq("run_id", runId)
    .order("horizon_days", { ascending: true });
  if (error) {
    console.error("[fetchMetrics] forecast_backtest_metrics fetch error:", error.message);
    return { kind: "error", message: error.message };
  }
  return { kind: "ok", data: (data as ForecastBacktestMetric[]) ?? [] };
}

/**
 * 指定日付範囲の daily_logs から cheat / travel フラグのある行を取得する。
 *
 * 用途: BacktestExcludedDates コンポーネントが除外日一覧を再導出するために使用する。
 *       (除外日は DB に保存されていないため、フロント側で run.config + daily_logs から再構築する)
 *
 * タグの取得失敗は除外日のない正常な状態と区別する。
 *
 * @param minDate - 取得開始日 (YYYY-MM-DD、含む)
 * @param maxDate - 取得終了日 (YYYY-MM-DD、含む)
 */
export async function fetchFlaggedLogsForRun(
  minDate: string,
  maxDate: string,
): Promise<QueryResult<Array<{ log_date: string; is_cheat_day: boolean | null; is_travel_day: boolean | null }>>> {
  const supabase = await createClient();
  const { data, error } = await fetchAllPages((from, to) =>
    supabase
      .from("daily_logs")
      .select("log_date, is_cheat_day, is_travel_day", { count: "exact" })
      .gte("log_date", minDate)
      .lte("log_date", maxDate)
      .order("log_date", { ascending: true })
      .range(from, to)
  );

  return error ? { kind: "error", message: "イベントを取得できませんでした" } : { kind: "ok", data };
}

export type Target = { model_name: string; horizon_days: number; target_date: string };
export async function fetchTargets(runId: string): Promise<QueryResult<Target[]>> {
  const db = await createClient();
  const { data, error } = await fetchAllPages((from, to) => db.from("forecast_backtest_predictions")
    .select("model_name,horizon_days,target_date", { count: "exact" }).eq("run_id", runId)
    .order("target_date").order("id").range(from, to));
  return error ? { kind: "error", message: "対象日を取得できませんでした" } : { kind: "ok", data };
}

export function verifiedTargets(m: Pick<ForecastBacktestMetric, "model_name" | "horizon_days" | "n_predictions" | "eval_policy">,
  targets: Target[], excluded?: Set<string>) {
  if (!m.n_predictions || (m.eval_policy !== "all_days" && !excluded)) return null;
  const dates = targets.filter(t => t.model_name === m.model_name && t.horizon_days === m.horizon_days &&
    (m.eval_policy === "all_days" || !excluded?.has(t.target_date))).map(t => t.target_date).sort();
  return dates.length === m.n_predictions && new Set(dates).size === dates.length ? dates : null;
}

export type PastRun = {
  run: ForecastBacktestRun;
  metrics: ForecastBacktestMetric[];
  dates: Record<string, string[] | null>;
  targetError: boolean;
  minimumDays: number | null;
  exclusions: Record<string, string[] | null>;
  blocks: LongEventBlock[];
  tagError: boolean;
};
export type PastData = { daily: PastRun | null; sma7: PastRun | null; failures: string[] };

export async function fetchPast(): Promise<PastData> {
  const failed = { daily: null, sma7: null, failures: ["単日", "7日平均"] };
  const runs = await fetchLatestRuns().catch(() => null);
  if (!runs || runs.kind === "error") return failed;
  const failures: string[] = [];
  async function load(run: ForecastBacktestRun | null, name: string, error: boolean) {
    if (error) failures.push(name);
    if (!run) return null;
    const [metrics, targets] = await Promise.all([
      fetchMetrics(run.id).catch(() => null), fetchTargets(run.id).catch(() => null),
    ]);
    if (metrics?.kind !== "ok") {
      failures.push(name);
      return null;
    }
    const config = parseRunConfig(run.config);
    const tags = run.train_min_date && run.train_max_date
      ? await fetchFlaggedLogsForRun(run.train_min_date, run.train_max_date).catch(() => null) : null;
    const excluded = "exclude_flagged_plus_recovery", long = "exclude_long_event_blocks";
    const exclusions: PastRun["exclusions"] = {};
    let blocks: LongEventBlock[] = [];
    const settings = run.config;
    if (tags?.kind === "ok" && settings && typeof settings === "object" && !Array.isArray(settings)
      && Array.isArray(settings.manual_event_periods)) {
      const { manualEventPeriods, recoveryDays, longEventThreshold, longEventRecoveryDays } = config;
      if (cfgNum(run, "recovery_days") !== null) {
        exclusions[excluded] = buildExclusionList(tags.data, recoveryDays, manualEventPeriods).map(x => x.date);
      }
      if (cfgNum(run, "long_event_threshold") !== null && cfgNum(run, "long_event_recovery_days") !== null) {
        blocks = buildLongEventBlocks(tags.data, manualEventPeriods, longEventThreshold);
        exclusions[long] = buildLongEventExclusionList(tags.data, manualEventPeriods,
          longEventThreshold, longEventRecoveryDays).map(x => x.date);
      }
    }
    const dates: PastRun["dates"] = {};
    for (const metric of metrics.data) {
      const excludedDays = exclusions[metric.eval_policy];
      dates[metric.id] = targets?.kind === "ok"
        ? verifiedTargets(metric, targets.data, excludedDays ? new Set(excludedDays) : undefined) : null;
    }
    return { run, metrics: metrics.data, dates, minimumDays: cfgNum(run, "sma7_min_periods"),
      targetError: targets?.kind !== "ok", blocks, exclusions,
      tagError: !!run.train_min_date && !!run.train_max_date && tags?.kind !== "ok" };
  }
  const { dailyRun, dailyError, sma7Run, sma7Error } = runs.data;
  const [daily, sma7] = await Promise.all([load(dailyRun, "単日", dailyError), load(sma7Run, "7日平均", sma7Error)]);
  return { daily, sma7, failures };
}
