/**
 * settings テーブルの read 責務を集約する。
 *
 * - fetchSettings()     : 全キーを AppSettings ドメイン型に変換して返す（page 用）
 * - fetchSettingsRows() : settings テーブルの行配列を返す（SettingsForm などフォーム用）
 * - fetchMacroTargets() : マクロ目標値キーだけをピンポイント取得する（MacroPage 用）
 *
 * write 系（upsert / insert / update）はここに含めない。
 * UI 固有の表示文言はここに含めない。
 */
import { createClient } from "@/lib/supabase/server";
import type { Setting } from "@/lib/supabase/types";
import type { MacroTargets } from "@/lib/utils/calcMacro";
import { mapToAppSettings } from "@/lib/domain/settings";
import type { AppSettings } from "@/lib/domain/settings";
import type { QueryResult } from "./queryResult";

/**
 * settings テーブルを全件取得し、AppSettings ドメイン型に変換して返す。
 *
 * - DB row[] → AppSettings の変換は mapToAppSettings (lib/domain/settings.ts) に委譲する。
 * 戻り値:
 *   kind: "ok"    — 取得成功。data の全フィールド null = 設定未入力（正常な空状態）。
 *   kind: "error" — DB フェッチ失敗。呼び出し側で error banner を表示すること。
 */
export async function fetchSettings(): Promise<QueryResult<AppSettings>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("settings").select("key, value_num, value_str");
  if (error) {
    console.error("[fetchSettings] settings fetch error:", error.message, { code: error.code });
    return { kind: "error", message: error.message };
  }
  const rows = (data as Setting[] | null) ?? [];
  return { kind: "ok", data: mapToAppSettings(rows) };
}

/**
 * settings テーブルを全件取得し、行配列をそのまま返す。
 * SettingsForm など、個別の key / value_num / value_str にアクセスする場面で使う。
 *
 * 戻り値:
 *   kind: "ok"    — 取得成功。data が空配列 = 設定未入力（正常な空状態）。
 *   kind: "error" — DB フェッチ失敗。呼び出し側で error banner を表示すること。
 */
export async function fetchSettingsRows(): Promise<QueryResult<Setting[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("settings").select("*");
  if (error) {
    console.error("[fetchSettingsRows] settings fetch error:", error.message, { code: error.code });
    return { kind: "error", message: error.message };
  }
  return { kind: "ok", data: (data as Setting[]) ?? [] };
}

export type MacroTargetResult = MacroTargets & {
  kind: "ok" | "error";
  calorieSource: "current" | "legacy" | null;
};

/** 栄養画面の各表示で共有する現在の目標。取得失敗時は実績のみで閲覧を継続する。 */
export async function fetchMacroTargets(): Promise<MacroTargetResult> {
  const supabase = await createClient();
  const keys = ["target_calories_kcal", "target_protein_g", "target_fat_g", "target_carbs_g", "goal_calories"];
  const { data, error } = await supabase
    .from("settings")
    .select("key, value_num")
    .in("key", keys);
  if (error) {
    console.error("[fetchMacroTargets] settings fetch error:", error.message, { code: error.code });
    return { kind: "error", calorieSource: null, calories: null, protein: null, fat: null, carbs: null };
  }
  const map: Record<string, number | null> = {};
  for (const row of (data as { key: string; value_num: number | null }[]) ?? []) {
    map[row.key] = row.value_num;
  }
  const current = map["target_calories_kcal"];
  const legacy = map["goal_calories"];
  return {
    kind: "ok",
    calorieSource: current != null ? "current" : legacy != null ? "legacy" : null,
    calories: current ?? legacy ?? null,
    protein:  map["target_protein_g"]     ?? null,
    fat:      map["target_fat_g"]         ?? null,
    carbs:    map["target_carbs_g"]       ?? null,
  };
}
