/**
 * daily_logs テーブルの **front SSR 専用 projection query** を集約する。
 *
 * ## このモジュールのスコープ
 *
 * - Server Components / Server Actions / Route Handlers が Next.js SSR 時に呼ぶ read query
 * - すべての関数は「画面が必要とする列のみ」の projection query であり、全列 full read は含まない
 * - write 系・UI 固有文言はここに含めない
 *
 * ## full read が必要な箇所（このモジュール外で管理）
 *
 * | 経路 | 場所 | 用途 |
 * |---|---|---|
 * | Client SWR hook    | `src/lib/hooks/useDailyLogs.ts`    | MealLogger フォーム hydration 用クライアント全列取得 |
 * | CSV export route   | `src/app/api/export/route.ts`      | CSV ダウンロード用全列取得（全列が必要）              |
 * | ML/batch (Python)  | `ml-pipeline/enrich.py`              | TDEE 推定バッチ。supabase-py 経由で直接読む          |
 *
 * front 側の Server Component ページがこれらの経路を使わないようにすること。
 * 新しい画面を追加する場合は、必要な列を絞った専用 query をここに追加すること。
 *
 * ## 現行クエリ一覧
 *
 * | 関数 | 取得列 | 用途 | 戻り値型 |
 * |---|---|---|---|
 * | fetchDashboardDailyLogs()   | 19列（season_id含む）       | Dashboard 専用 (#165, #765)          | QueryResult |
 * | fetchMacroDailyLogs(days, end)   | 8列・指定期間・DESC LIMIT days         | Macro 専用 (#166)                    | QueryResult |
 * | fetchTdeeDailyLogs(days, end) | 5列・指定期間・DESC LIMIT days | TDEE 専用 (#1046)        | QueryResult |
 * | fetchLatestUpdatedAt()      | updated_at 1行               | TDEE stale 判定用                    | 0件は null、失敗は undefined |
 * | fetchSeasonHistoryDailyLogs() | log_date, weight, season_id | History ページのシーズン所属判定     | QueryResult |
 * | fetchDailyLogsForSettings() | 8列（食事状態・所属含む）            | Settings DataQuality 計算            | QueryResult |
 *
 * 詳細: docs/daily-logs-read-inventory.md
 */
import { createClient } from "@/lib/supabase/server";
import { addDaysStr, daysBetween, toJstDateStr } from "@/lib/utils/date";
import { fetchAllPages } from "@/lib/queries/fetchAllPages";
import type { DailyLog, DashboardDailyLog, MacroDailyLog, TdeeDailyLog, CareerLog, Prediction } from "@/lib/supabase/types";
import type { DataQualityLog } from "@/lib/utils/calcDataQuality";
import type { QueryResult } from "./queryResult";

// 段階リリース中、列が未導入の場合だけ旧投影で再取得する。権限や通信エラーは隠さない。
async function withNutritionStatus<T extends { error: { message: string; code: string } | null }>(
  read: (suffix: string) => PromiseLike<T>,
  includeRevision = false,
): Promise<T> {
  let result = await read(includeRevision ? ", nutrition_status, nutrition_revision" : ", nutrition_status");
  if (includeRevision && result.error?.code === "42703" && result.error.message.includes("nutrition_revision")) {
    result = await read(", nutrition_status");
  }
  if (result.error?.code === "42703" && result.error.message.includes("nutrition_status")) {
    return read("");
  }
  return result;
}

/**
 * Dashboard 専用: daily_logs を 19 列・全期間・日付昇順で取得する。
 *
 * ## 取得列と除外列の根拠（#165 棚卸し済み、#710 で旧歩数・睡眠・断食列を削除）
 *
 * 取得列 (19列、#765 で season_id 追加):
 *   log_date, weight, calories, protein, fat, carbs,
 *   is_cheat_day, is_refeed_day, is_eating_out, is_travel_day,
 *   is_tanning_day, is_posing_day,
 *   had_bowel_movement, training_type, work_mode, updated_at, season_id, nutrition_status, nutrition_revision
 *
 * 除外列:
 *   - note          : Dashboard のいずれの関数・コンポーネントでも参照されない
 *   - leg_flag      : Dashboard では参照されない（training_type から導出される派生値）
 *   - step_count / sleep_hours / last_meal_end_time : #710 で daily_logs から削除
 *
 * ## 用途別の列対応
 *   - TodayMealCard          : log_date, calories, protein, fat, carbs, nutrition_status, nutrition_revision（追記可否）
 *   - calcReadiness          : log_date, weight
 *   - calcWeeklyReview       : log_date, calories, protein, fat, carbs, nutrition_status,
 *                              is_cheat_day, is_refeed_day, is_eating_out, is_travel_day
 *   - calcDataQuality        : log_date, weight, calories
 *   - monthlyGoalVisualization: log_date, weight
 *   - calendarUtils          : log_date, weight, calories, had_bowel_movement, training_type, work_mode,
 *                              is_cheat_day, is_refeed_day, is_eating_out, is_travel_day
 *   - RecentLogsTable        : log_date, weight, calories, had_bowel_movement,
 *                              training_type, work_mode, is_cheat_day, is_refeed_day,
 *                              is_eating_out, is_travel_day
 *   - ForecastChart          : log_date, weight
 *   - buildMonthStats        : log_date, weight, calories, protein
 *   - monthlySeasonSummary   : log_date, season_id
 *   - stale 判定             : updated_at (MAX を page.tsx で算出して fetchEnrichedLogs に渡す)
 *
 * ## 全期間が必要な理由
 *   - calcReadiness のトレンド計算（14日・30日平均）
 *   - monthlyGoalVisualization の月次実績集計（大会月まで全月必要）
 *   - ForecastChart の全期間体重プロット
 *   - stale 判定の MAX(updated_at) は全ログ走査が必要
 *
 * 戻り値:
 *   kind: "ok"    — 取得成功。data が空配列 = ログ未入力（正常な空状態）。
 *   kind: "error" — DB フェッチ失敗。呼び出し側で error banner を表示すること。
 */
export async function fetchDashboardDailyLogs(): Promise<QueryResult<DashboardDailyLog[]> & { legacyNutrition?: boolean }> {
  let legacyNutrition = false;
  const supabase = await createClient();
  const { data, error } = await withNutritionStatus((suffix) => {
    legacyNutrition = !suffix;
    return fetchAllPages((from, to) => supabase
      .from("daily_logs")
      .select(
        "log_date, weight, calories, protein, fat, carbs, " +
        "is_cheat_day, is_refeed_day, is_eating_out, is_travel_day, " +
        "is_tanning_day, is_posing_day, " +
        "had_bowel_movement, training_type, work_mode, updated_at, season_id" + suffix,
        { count: "exact" }
      )
      .order("log_date", { ascending: true })
      .range(from, to)
    );
  }, true);
  if (error) {
    console.error("[fetchDashboardDailyLogs] daily_logs fetch error:", error.message, { code: error.code });
    return { kind: "error", message: error.message };
  }
  // 列を明示指定すると supabase-js が戻り値型を絞り込むため unknown 経由でキャストする。
  // DashboardDailyLog は取得列と 1:1 対応しており、未取得の note / leg_flag は含まない。
  return { kind: "ok", data: (data as unknown as DashboardDailyLog[]) ?? [], ...(legacyNutrition ? { legacyNutrition } : {}) };
}

/**
 * Macro ページ専用: 表示末日を含む days 暦日の daily_logs を、8 列で取得する。
 *
 * 取得列: log_date, weight, calories, protein, fat, carbs, season_id, nutrition_status
 * 並び順: 日付降順で LIMIT {days} 取得後、昇順に並び直して返す。
 *
 * stale 判定: updated_at は取得しない。stale 判定が必要な場合は fetchLatestUpdatedAt() を別途呼ぶこと。
 *
 * 戻り値:
 *   kind: "ok"    — 取得成功。data が空配列 = ログ未入力（正常な空状態）。
 *   kind: "error" — DB フェッチ失敗。呼び出し側で error banner を表示すること。
 */
export async function fetchMacroDailyLogs(days = 60, end = toJstDateStr()): Promise<QueryResult<MacroDailyLog[]>> {
  const supabase = await createClient();
  const { data, error } = await withNutritionStatus((suffix) => supabase
    .from("daily_logs")
    .select("log_date, weight, calories, protein, fat, carbs, season_id" + suffix)
    .gte("log_date", addDaysStr(end, 1 - days) ?? end)
    .lte("log_date", end)
    .order("log_date", { ascending: false })
    .limit(days));
  if (error) {
    console.error("[fetchMacroDailyLogs] daily_logs fetch error:", error.message, { code: error.code });
    return { kind: "error", message: error.message };
  }
  // 列を明示指定すると supabase-js が戻り値型を絞り込むため unknown 経由でキャストする。
  // MacroDailyLog は取得列と 1:1 対応しており、未取得列は含まない。
  const sorted = ((data as unknown as MacroDailyLog[]) ?? []).reverse();
  return { kind: "ok", data: sorted };
}

/** TDEE専用。記録が疎なときも末日を含む指定暦日だけを取得する。 */
export async function fetchTdeeDailyLogs(days = 180, end = toJstDateStr()): Promise<QueryResult<TdeeDailyLog[]>> {
  const supabase = await createClient();
  const { data, error } = await withNutritionStatus((suffix) => supabase
    .from("daily_logs")
    .select("log_date, weight, calories, season_id" + suffix)
    .gte("log_date", addDaysStr(end, 1 - days) ?? end)
    .lte("log_date", end)
    .order("log_date", { ascending: false })
    .limit(days));
  if (error) {
    console.error("[fetchTdeeDailyLogs] daily_logs fetch error:", error.message, { code: error.code });
    return { kind: "error", message: error.message };
  }
  // 列を明示指定すると supabase-js が戻り値型を絞り込むため unknown 経由でキャストする。
  // TdeeDailyLog は取得列と 1:1 対応しており、未取得列は含まない。
  const sorted = ((data as unknown as TdeeDailyLog[]) ?? []).reverse();
  return { kind: "ok", data: sorted };
}

/** 長期の表示を選んだときだけ全期間を読み、途中までの結果は返さない。 */
export async function fetchTdeeHistory(end: string): Promise<QueryResult<TdeeDailyLog[]>> {
  const supabase = await createClient();
  const { data, error } = await withNutritionStatus(suffix =>
    fetchAllPages((from, to) => supabase.from("daily_logs")
      .select("log_date, weight, calories, season_id" + suffix, { count: "exact" })
      .lte("log_date", end)
      .order("log_date", { ascending: true })
      .range(from, to)));
  if (error) return { kind: "error", message: "履歴を取得できませんでした。" };
  return { kind: "ok", data: (data ?? []) as unknown as TdeeDailyLog[] };
}

/**
 * daily_logs の最終更新日時を取得する。
 *
 * TDEE ページの analytics_cache stale 判定用。
 * MAX(log_date) ではなく MAX(updated_at) を使うことで、
 * 過去日ログの更新でも正しく stale を検知できる。
 *
 * ログ0件は null、確認失敗は undefined として区別する。
 */
export async function fetchLatestUpdatedAt(end = toJstDateStr()): Promise<string | null | undefined> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("daily_logs")
    .select("updated_at")
    .lte("log_date", end)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error) {
    console.error("[fetchLatestUpdatedAt] daily_logs fetch error:", error.message);
    return undefined;
  }
  if (!data || data.length === 0) return data ? null : undefined;
  return data[0]?.updated_at ?? undefined;
}

export type SeasonHistoryDailyLog = Pick<
  DailyLog,
  "log_date" | "weight" | "season_id"
>;

/**
 * History ページ専用: season所属を含む全日次ログを取得する。
 *
 * season_id が null の行も取得し、履歴画面で未所属件数を案内する。
 * current settings のシーズン名を後付けする用途には使用しない。
 */
export async function fetchSeasonHistoryDailyLogs(): Promise<
  QueryResult<SeasonHistoryDailyLog[]>
> {
  const supabase = await createClient();
  const { data, error } = await fetchAllPages((from, to) =>
    supabase
      .from("daily_logs")
      .select("log_date, weight, season_id", { count: "exact" })
      .order("log_date", { ascending: true })
      .range(from, to)
  );

  if (error) {
    console.error("[fetchSeasonHistoryDailyLogs] daily_logs fetch error:", error.message, {
      code: error.code,
    });
    return { kind: "error", message: error.message };
  }

  return {
    kind: "ok",
    data: (data as SeasonHistoryDailyLog[] | null) ?? [],
  };
}

type SettingsLog = DataQualityLog & Pick<DailyLog, "season_id">;

/**
 * daily_logs から設定画面に必要な列を取得する。
 *
 * 利用画面: Settings ページ専用（DataQuality 計算 + currentWeight 取得）。
 * 他画面への流用禁止（用途が混在するとクエリ責務が不明確になる）。
 *
 * 取得列: log_date, weight, calories, had_bowel_movement, work_mode, training_type, nutrition_status, season_id
 * 必須項目の未入力検知とシーズン終了体重の確認に必要な列を含む。
 *
 * 戻り値:
 *   kind: "ok"    — 取得成功。data が空配列 = ログ未入力（正常な空状態）。
 *   kind: "error" — DB フェッチ失敗。呼び出し側で error banner を表示すること。
 */
export async function fetchDailyLogsForSettings(): Promise<QueryResult<SettingsLog[]>> {
  const supabase = await createClient();
  const { data, error } = await withNutritionStatus((suffix) => fetchAllPages((from, to) =>
    supabase
      .from("daily_logs")
      .select(
        "log_date, weight, calories, " +
        "had_bowel_movement, work_mode, training_type, season_id" + suffix,
        { count: "exact" }
      )
      .order("log_date", { ascending: true })
      .range(from, to)
  ));
  if (error) {
    console.error("[fetchDailyLogsForSettings] daily_logs fetch error:", error.message, { code: error.code });
    return { kind: "error", message: error.message };
  }
  // 複数列を明示指定すると supabase-js が戻り値型を絞り込むため unknown 経由でキャストする。
  return { kind: "ok", data: (data as unknown as SettingsLog[]) ?? [] };
}

/**
 * career_logs を全カラム・日付昇順で取得する。
 * History ページの主データとして使われる。
 *
 * 戻り値:
 *   kind: "ok"    — 取得成功。data が空配列 = 過去シーズンデータ未登録（正常な空状態）。
 *   kind: "error" — DB フェッチ失敗。呼び出し側で error banner を表示すること。
 */
export async function fetchCareerLogs(): Promise<QueryResult<CareerLog[]>> {
  const supabase = await createClient();
  const { data, error } = await fetchAllPages((from, to) =>
    supabase
      .from("career_logs")
      .select("*", { count: "exact" })
      .order("log_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  if (error) {
    console.error("[fetchCareerLogs] career_logs fetch error:", error.message, { code: error.code });
    return { kind: "error", message: error.message };
  }
  return { kind: "ok", data: (data as CareerLog[]) ?? [] };
}

/**
 * career_logs から log_date / season / target_date のみを取得する。
 * Dashboard ページのシーズンマップ構築用（全カラム不要）。
 *
 * フォールバック: エラー時は空配列を返す（ベストエフォート）。
 * シーズンバッジは補助表示のため、取得失敗時は非表示になるだけで主要機能は維持される。
 */
export async function fetchCareerLogsForDashboard(): Promise<Pick<CareerLog, "log_date" | "season" | "target_date">[]> {
  const supabase = await createClient();
  const { data, error } = await fetchAllPages((from, to) =>
    supabase
      .from("career_logs")
      .select("log_date, season, target_date", { count: "exact" })
      .order("log_date")
      .order("id", { ascending: true })
      .range(from, to)
  );
  if (error) return [];
  return (data as Pick<CareerLog, "log_date" | "season" | "target_date">[]) ?? [];
}

// ml-pipeline/predict.py の FORECAST_DAYS と合わせる。
const FORECAST_DAYS = 180;

/** 最新の計算回を1クエリで読む。起点が戻ると以前の末尾が残るので混在させない。 */
export async function readLatestPredictions(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase
    .from("predictions")
    .select("*")
    .order("created_at", { ascending: false })
    .order("ds", { ascending: true })
    .limit(FORECAST_DAYS);
  const first = data?.[0];
  const complete = first && data.length === FORECAST_DAYS && data.every((row, i) =>
    row.created_at === first.created_at && Number.isFinite(row.yhat) && daysBetween(first.ds, row.ds) === i
  );
  return { data: complete ? data : [], error };
}

/** ホームでは取得失敗と、完全な予測がまだない場合を区別する。 */
export async function fetchDashboardPredictions(): Promise<QueryResult<Prediction[]>> {
  try {
    const supabase = await createClient();
    const { data, error } = await readLatestPredictions(supabase);
    if (!error) return { kind: "ok", data };
    console.error("predictions fetch error:", error.message);
  } catch {
    console.error("predictions request failed");
  }
  return { kind: "error", message: "体重予測を取得できませんでした。" };
}

/** 既存の呼び出し元には従来どおり取得失敗時も空配列を返す。 */
export async function fetchPredictions(): Promise<Prediction[]> {
  const result = await fetchDashboardPredictions();
  return result.kind === "ok" ? result.data : [];
}
