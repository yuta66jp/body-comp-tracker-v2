"use server";

import { createClient, requireCurrentUser } from "@/lib/supabase/server";
import { AUTH_REQUIRED_MESSAGE, authRequiredMessage } from "@/lib/auth/actionErrors";
import { revalidateAfterDailyLogMutation } from "@/lib/cache/revalidate";
import { isValidTrainingType, isValidWorkMode } from "@/lib/utils/trainingType";
import { dailyLogNumberError } from "@/lib/schemas/dailyLogNumbers";
import { buildUpdatePayload } from "./buildUpdatePayload";
import { parseLocalDateStr, toJstDateStr } from "@/lib/utils/date";

/**
 * フィールドの意味:
 *   undefined  — 今回更新しない（ペイロードに含めない）
 *   null       — 明示的に値を空にする
 *   値あり      — その値に更新する
 *
 * leg_flag はユーザー入力不可。training_type から buildUpdatePayload 内で導出される。
 */
export type NutritionOperation = {
  mode: "append" | "replace" | "status" | "clear";
  requestId: string;
  expectedRevision: string | null;
};

export type SaveDailyLogInput = {
  nutritionOperation?: NutritionOperation;
  log_date: string;
  weight?: number | null;
  nutrition_status?: "draft" | "confirmed";
  calories?: number | null;
  protein?: number | null;
  fat?: number | null;
  carbs?: number | null;
  note?: string | null;
  is_cheat_day?: boolean;
  is_refeed_day?: boolean;
  is_eating_out?: boolean;
  is_travel_day?: boolean;
  is_tanning_day?: boolean;
  is_posing_day?: boolean;
  // ── Phase 2.5 追加 ──
  /** null = 明示クリア（未記録に戻す） */
  had_bowel_movement?: boolean | null;
  /** 'off' | 'chest' | 'back' | 'shoulders' | 'arms' | 'glutes_hamstrings' | 'quads' */
  training_type?: string | null;
  /** 'off' | 'office' | 'remote' */
  work_mode?: string | null;
  // leg_flag はユーザーから受け取らない。training_type から導出する。
};

/** DB に渡す更新ペイロード（undefined フィールドを除去したもの）*/
export type DailyLogPayload = Omit<SaveDailyLogInput, "log_date" | "nutritionOperation"> & {
  /** training_type から導出される派生値。buildUpdatePayload が自動で追加する。 */
  leg_flag?: boolean | null;
};

export type SaveDailyLogResult =
  | { ok: true; alreadyApplied?: boolean }
  | { ok: false; message: string; reason?: "auth_required" | "unknown" | "conflict" | "invalid" };

/**
 * saveDailyLog のオプション。
 *
 * skipRevalidate: true を渡すと保存後の revalidatePath 呼び出しを省略する。
 * CSV バッチインポートなど、複数行を連続保存する場合に呼び出し元で
 * 1 回だけ revalidate したいときに使う。通常の単体保存では渡さなくてよい。
 */
export type SaveDailyLogOptions = {
  skipRevalidate?: boolean;
};

export async function saveDailyLog(
  input: SaveDailyLogInput,
  options?: SaveDailyLogOptions
): Promise<SaveDailyLogResult> {
  // --- サーバー側バリデーション ---
  // parseLocalDateStr は形式・月範囲・実在日付をローカル解釈で厳密検証する。
  // Date.parse は環境依存・実在日未検証のため使用しない。
  if (parseLocalDateStr(input.log_date) === null) {
    return { ok: false, message: "日付の形式が正しくありません" };
  }

  const future = input.log_date > toJstDateStr();
  if (future && input.weight != null) {
    return { ok: false, reason: "invalid", message: "体重は当日以降に入力してください。" };
  }

  const op = input.nutritionOperation;
  if (op !== undefined) {
    const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
    const values = [input.calories, input.protein, input.fat, input.carbs];
    if (!op || !uuid.test(op.requestId) || (op.expectedRevision !== null && !uuid.test(op.expectedRevision))
        || !["append", "replace", "status", "clear"].includes(op.mode)
        || (op.mode === "clear" && (input.nutrition_status !== undefined || values.some(v => v !== null)))
        || (op.mode === "status" && (!input.nutrition_status || values.some(v => v !== undefined)))
        || ((op.mode === "append" || op.mode === "replace") &&
          (values.some(v => !Number.isFinite(v)) || !input.calories || input.calories <= 0))
        || dailyLogNumberError(input)) {
      return { ok: false, reason: "invalid", message: "食事の操作・合計・数量を確認してください。" };
    }
  }

  if (input.nutrition_status !== undefined) {
    if (input.nutrition_status !== "draft" && input.nutrition_status !== "confirmed") {
      return { ok: false, message: "食事の状態が不正です" };
    }
    if (input.calories === null || input.calories === 0) {
      return { ok: false, message: "食事を記録してから確定してください" };
    }
    if (input.nutrition_status === "confirmed" && future) {
      return { ok: false, message: "未来日の食事は確定できません" };
    }
  }

  const numberError = dailyLogNumberError(input);
  if (numberError) return { ok: false, message: numberError };

  if (input.note !== undefined && input.note !== null && input.note.length > 500) {
    return { ok: false, message: "メモは 500 文字以内で入力してください" };
  }

  if (input.training_type !== undefined && input.training_type !== null) {
    if (!isValidTrainingType(input.training_type)) {
      return { ok: false, message: "training_type の値が不正です" };
    }
  }

  if (input.work_mode !== undefined && input.work_mode !== null) {
    if (!isValidWorkMode(input.work_mode)) {
      return { ok: false, message: "work_mode の値が不正です" };
    }
  }

  try {
    await requireCurrentUser();
  } catch (error) {
    const message = authRequiredMessage(error);
    if (message) return { ok: false, message, reason: "auth_required" };
    throw error;
  }

  const supabase = await createClient();

  const payload = buildUpdatePayload(input);
  const hasBasePayload = Object.keys(payload).length > 0;

  if (!hasBasePayload) {
    return { ok: false, message: "保存するデータがありません" };
  }

  if (process.env.NODE_ENV !== "production") {
    console.log("[saveDailyLog]", input.log_date, "fields:", Object.keys(payload).join(", "));
  }

  const args = { p_log_date: input.log_date, p_fields: payload };
  const unknown = { ok: false, reason: "unknown", message: "保存結果を確認できませんでした。" } as const;
  let response;
  try {
    response = op
      ? await supabase.rpc("save_daily_nutrition_once", {
        ...args, p_mode: op.mode, p_request_id: op.requestId, p_expected_revision: op.expectedRevision,
      })
      : await supabase.rpc(input.nutrition_status ? "save_daily_log_with_status" : "save_daily_log_partial", args);
  } catch (error) {
    if (op) return unknown;
    throw error;
  }
  const { data, error: saveError, status } = response;

  if (saveError) {
    if (status === 401 || status === 403) {
      return { ok: false, reason: "auth_required", message: AUTH_REQUIRED_MESSAGE };
    }
    if (status === 0 || status >= 500) {
      return { ok: false, reason: "unknown", message: "保存結果を確認できませんでした。" };
    }
    if (saveError.message === "nutrition_conflict") {
      return { ok: false, reason: "conflict", message: "別の操作で記録が更新されました。最新の合計を確認してください。" };
    }
    if (["invalid_nutrition_request", "request_reused", "nutrition_overflow"].includes(saveError.message)) {
      return { ok: false, reason: "invalid", message: saveError.message === "nutrition_overflow"
        ? "合計が上限を超えます。数量を確認してください。" : "食事の操作内容を確認してください。" };
    }
    if (saveError.message === "nutrition_required") {
      return { ok: false, message: "食事が未記録です。合計を確認してください。" };
    }
    if (saveError.message === "season_plan_start_log_required") {
      return { ok: false, message: "増量計画開始日の体重は空にできません。先に設定で開始日を変更してください。" };
    }
    if (saveError.message === "future_weight") {
      return { ok: false, reason: "invalid", message: "体重は当日以降に入力してください。" };
    }
    if (saveError.message === "new_log_requires_weight" && future) {
      return { ok: false, message: "未来日の食事予定を保存できませんでした。食事内容と保存先を確認してください。" };
    }
    if (saveError.message === "new_log_requires_weight") {
      return { ok: false, message: "新しい日付を作成するには体重の入力が必要です" };
    }
    console.error("[saveDailyLog] rpc error:", saveError.message, "| payload keys:", Object.keys(payload));
    return { ok: false, message: "保存に失敗しました: " + saveError.message };
  }

  if (op && data !== "applied" && data !== "already_applied") return unknown;

  // --- On-demand revalidation ---
  // skipRevalidate: true の場合は呼び出し元で一括 revalidate するため省略する
  if (!options?.skipRevalidate) {
    revalidateAfterDailyLogMutation();
  }

  return op && data === "already_applied" ? { ok: true, alreadyApplied: true } : { ok: true };
}
