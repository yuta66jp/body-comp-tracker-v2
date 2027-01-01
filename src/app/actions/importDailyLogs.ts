"use server";

import { saveDailyLog } from "./saveDailyLog";
import type { SaveDailyLogInput } from "./saveDailyLog";
import type { ParsedRow } from "@/lib/utils/csvParser";
import { getCurrentUser } from "@/lib/supabase/server";
import { AUTH_REQUIRED_MESSAGE } from "@/lib/auth/actionErrors";
import { revalidateAfterDailyLogMutation } from "@/lib/cache/revalidate";

export type ImportDailyLogsResult =
  | { ok: true; count: number; skipped: number }
  | { ok: false; message: string; count: number; skipped: number; unknown: number };

/**
 * CSV パース済みの行を 1 件ずつ saveDailyLog 経由で保存する Server Action。
 *
 * 前提: rows は log_date が一意であること（呼び出し元 ImportSection.tsx で
 * deduplicateByLogDate により重複排除済み）。同日行が複数あると最後の行が
 * DBに残るが、その場合は preflight の件数表示と不一致になるため渡さないこと。
 *
 * 通常保存 (saveDailyLog) との整合:
 * - 日付 / 数値範囲 / enum バリデーションを通常保存と同じ経路で実施
 * - leg_flag は training_type から buildUpdatePayload 内で導出（CSV の値を使わない）
 * - 状態を指定した食事は save_daily_log_with_status、他は save_daily_log_partial で保存
 *
 * revalidate の扱い:
 * - この action は revalidate を一切行わない
 * - 行単位の revalidate は skipRevalidate: true を渡すことで抑止
 * - import 全体の完了後に呼び出し元 (ImportSection.tsx) が
 *   revalidateAfterImport() を 1 回だけ呼ぶ責務を持つ
 *
 * 途中停止時も確定した件数を返す。応答のない1行だけを結果不明とし、後続行は送らない。
 * @returns ok:true の場合は count（成功件数）、skipped（日次ログスキップ件数）を返す
 */
export async function importDailyLogs(
  rows: ParsedRow[]
): Promise<ImportDailyLogsResult> {
  if (rows.length === 0) return { ok: true, count: 0, skipped: 0 };

  let count = 0;
  let skipped = 0;

  for (const row of rows) {
    // ParsedRow → SaveDailyLogInput 変換
    // - leg_flag は saveDailyLog 内の buildUpdatePayload で training_type から導出するため除外
    const input: SaveDailyLogInput = {
      log_date: row.log_date,
      weight: row.weight,
      // 状態列なし・空欄は部分更新。既存の入力中を旧記録へ変換しない。
      nutrition_status: row.nutrition_status ?? undefined,
      calories: row.calories,
      protein: row.protein,
      fat: row.fat,
      carbs: row.carbs,
      note: row.note,
      is_cheat_day:   row.is_cheat_day,
      is_refeed_day:  row.is_refeed_day,
      is_eating_out:  row.is_eating_out,
      is_travel_day:  row.is_travel_day,
      is_tanning_day: row.is_tanning_day,
      is_posing_day:  row.is_posing_day,
      had_bowel_movement: row.had_bowel_movement,
      training_type: row.training_type,
      work_mode: row.work_mode,
    };

    // skipRevalidate: true でバッチ中の行単位 revalidate を抑止する
    let result;
    try {
      result = await saveDailyLog(input, { skipRevalidate: true });
    } catch {
      return { ok: false, message: "保存結果を確認できませんでした。", count, skipped, unknown: 1 };
    }
    if (result.ok) {
      count++;
    } else {
      if (result.reason === "auth_required" || result.reason === "unknown") {
        return { ok: false, message: result.message, count, skipped, unknown: result.reason === "unknown" ? 1 : 0 };
      }
      skipped++;
    }
  }

  return { ok: true, count, skipped };
}

/**
 * CSV インポート全体の完了後に呼ぶ Server Action。
 * ImportSection.tsx がバッチループを終えた後に 1 回だけ呼ぶことで、
 * import 完了後に必要なページを一括再検証する。
 */
export async function revalidateAfterImport() {
  if (!(await getCurrentUser())) {
    return { ok: false, message: AUTH_REQUIRED_MESSAGE, reason: "auth_required" } as const;
  }
  revalidateAfterDailyLogMutation();
  return { ok: true } as const;
}
