/**
 * csvParser.ts — CSV パース共通ユーティリティ
 * parseNum は parseStrictNumber を使用して部分成功パースを排除している。
 *
 * - RFC 4180 準拠のクォート付きセル（"value with, comma"）に対応
 * - クォートフィールド内の改行（multiline フィールド）に対応
 * - CRLF / LF / CR の改行コードに対応
 * - 必須列（log_date）が欠損している場合はエラーを返す
 *
 * 制限事項:
 * - 列数不足の行（実際のセル数 < ヘッダー数）はスキップし、errors に記録する。
 *   列数が多い場合（実際のセル数 > ヘッダー数）の余剰列は無視する。
 */

import { parseStrictNumber } from "./parseNumber";
import { parseLocalDateStr, toJstDateStr } from "./date";
import { isValidTrainingType, isValidWorkMode } from "./trainingType";
import { normalizeNutritionFields } from "./nutritionRecord";
import { dailyLogNumberError } from "@/lib/schemas/dailyLogNumbers";

/** ヘッダーにない項目は省略して既存値を保持する。 */
export interface ParsedRow {
  log_date: string;
  weight?: number | null;
  nutrition_status?: "draft" | "confirmed" | null;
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
  /** null=未記録, true=便通あり, false=便通なし */
  had_bowel_movement?: boolean | null;
  training_type?: string | null;
  work_mode?: string | null;
  leg_flag?: boolean | null;
}

export interface ParseResult {
  columns: { name: string; key: keyof ParsedRow | null }[];
  rows: ParsedRow[];
  errors: string[];
}

/** 列名の正規化（エクスポート形式 / 旧版 CSV など複数フォーマットに対応） */
const ALIASES: Record<string, keyof ParsedRow> = {
  log_date: "log_date", date: "log_date",
  nutrition_status: "nutrition_status",
  weight: "weight", "weight(kg)": "weight",
  calories: "calories", "calories(kcal)": "calories", kcal: "calories",
  protein: "protein", "protein(g)": "protein", p: "protein",
  fat: "fat", "fat(g)": "fat", f: "fat",
  carbs: "carbs", "carbs(g)": "carbs", c: "carbs",
  note: "note", memo: "note",
  is_cheat_day: "is_cheat_day",
  is_refeed_day: "is_refeed_day",
  is_eating_out: "is_eating_out",
  is_travel_day: "is_travel_day",
  is_tanning_day: "is_tanning_day",
  is_posing_day: "is_posing_day",
  had_bowel_movement: "had_bowel_movement",
  training_type: "training_type",
  work_mode: "work_mode",
  leg_flag: "leg_flag",
};

export function normalizeKey(raw: string): keyof ParsedRow | null {
  const name = raw.toLowerCase().trim().replace(/\s+/g, "");
  return Object.hasOwn(ALIASES, name) ? ALIASES[name]! : null;
}

export function parseNum(v: string): number | null {
  return parseStrictNumber(v, { allowNegative: true });
}

type NullableBoolParseResult =
  | { ok: true; value: boolean | null }
  | { ok: false; raw: string };

/** "true"/"1" → true, "false"/"0" → false, "" → null, その他 → invalid */
function parseBoolNullable(v: string): NullableBoolParseResult {
  const s = v.trim().toLowerCase();
  if (s === "") return { ok: true, value: null };
  if (s === "true" || s === "1") return { ok: true, value: true };
  if (s === "false" || s === "0") return { ok: true, value: false };
  return { ok: false, raw: v };
}

/**
 * RFC 4180 準拠の CSV 行をセルの配列に分割する。
 * クォートで囲まれたフィールド内のカンマや改行を正しく扱う。
 * ※ 単一行を渡す用途向け。multiline 対応は tokenizeCSV を使うこと。
 */
export function splitCSVLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        // エスケープされたダブルクォート ("") の処理
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        cells.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
  }
  cells.push(cur);
  return cells;
}

/**
 * CSV テキスト全体を走査し、空行・セル内改行を含めた開始行番号とセルを返す。
 * クォートフィールド内の改行（multiline）に対応する。
 */
function tokenizeCSV(text: string) {
  const rows: { line: number; cells: string[] }[] = [];
  let line = 1;
  let rowStart = line;
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  const s = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\n") line++;
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < s.length && s[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch; // フィールド内改行もそのまま保持
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n") {
        row.push(cell);
        cell = "";
        rows.push({ line: rowStart, cells: row });
        rowStart = line;
        row = [];
      } else {
        cell += ch;
      }
    }
  }
  // 末尾の残りをフラッシュ（末尾改行なしのファイルに対応）
  row.push(cell);
  if (row.length > 1 || (row.length === 1 && row[0] !== "")) {
    rows.push({ line: rowStart, cells: row });
  }

  return rows;
}

/**
 * CSV の rows 配列から log_date の重複を除去する。
 *
 * 同一 CSV 内に同じ log_date が複数行ある場合、**各日付の最終値（最後に出現した行の値）を採用**する。
 * 出力配列の順序は各 log_date の最初の出現順になる（値は最後の行だが順序は先頭出現順）。
 * これにより preflight 集計・保存件数が一致する。
 *
 * @returns deduped: 重複排除後の行（log_date が一意）、duplicateCount: 排除された行数
 */
export function deduplicateByLogDate(rows: ParsedRow[]): {
  deduped: ParsedRow[];
  duplicateCount: number;
} {
  const map = new Map<string, ParsedRow>();
  for (const row of rows) {
    map.set(row.log_date, row); // 後から来た行で上書き → 各日付の最終値が残る
  }
  const deduped = Array.from(map.values());
  return { deduped, duplicateCount: rows.length - deduped.length };
}

/**
 * CSV テキストを ParsedRow の配列に変換する。
 *
 * @param text - CSV 文字列（UTF-8 想定）
 * @returns columns: ヘッダーと対応先（未対応は null）、rows: 有効な行、errors: スキップされた行の説明
 */
export function parseCSV(text: string): ParseResult {
  // multiline 対応のトークナイザーで全セルを取得
  const allRows = tokenizeCSV(text);
  // 全セルが空文字の行は除外
  const nonEmpty = allRows.filter(({ cells }) => cells.some((c) => c.trim() !== ""));

  const columns = (nonEmpty[0]?.cells ?? []).map((cell) => ({
    name: cell.trim(), key: normalizeKey(cell),
  }));
  if (nonEmpty.length < 2) return { columns, rows: [], errors: ["データ行がありません"] };

  const keyMap = columns.map(({ key }) => key);
  const today = toJstDateStr();

  if (!keyMap.includes("log_date")) {
    return {
      columns,
      rows: [],
      errors: ["日付列（log_date または date）が見つかりません"],
    };
  }

  const duplicate = keyMap.find((key, i) => key !== null && keyMap.indexOf(key) !== i);
  if (duplicate) {
    return { columns, rows: [], errors: [`行 ${nonEmpty[0]!.line}: ${duplicate} の列が重複しています`] };
  }

  const rows: ParsedRow[] = [];
  const errors: string[] = [];

  records: for (let i = 1; i < nonEmpty.length; i++) {
    const { cells, line } = nonEmpty[i]!;

    // 列数不足の行はスキップして errors に記録する。
    // 余剰列（cells.length > columns.length）は keyMap の範囲外として自然に無視される。
    if (cells.length < columns.length) {
      errors.push(
        `行 ${line}: 列数が不足しています（期待 ${columns.length} 列、実際 ${cells.length} 列）— スキップ`
      );
      continue;
    }

    const raw: Record<string, string> = {};
    keyMap.forEach((key, idx) => {
      if (key) raw[key] = (cells[idx] ?? "").trim();
    });

    const dateStr = raw["log_date"]?.trim() ?? "";

    // YYYY-MM-DD または YYYY/MM/DD を受け入れる
    // parseLocalDateStr で実在日付まで検証する（"2026-02-30" 等を弾く）
    const normalized = /^\d{4}\/\d{2}\/\d{2}$/.test(dateStr) ? dateStr.replace(/\//g, "-") : dateStr;
    if (parseLocalDateStr(normalized) === null) {
      errors.push(`行 ${line}: 日付が不正（${dateStr}）— スキップ`);
      continue;
    }

    // 書き出し時に日次記録がなかった日は、既存の体重や食事を空欄で上書きしない。
    if (columns.some(({ name }, idx) => name.startsWith("google_health_") && cells[idx]?.trim()) &&
        Object.entries(raw).every(([key, value]) => key === "log_date" || !value)) {
      errors.push(`行 ${line}: Google Health のみの行 — スキップ`);
      continue;
    }
    const row: ParsedRow = { log_date: normalized };
    for (const key of ["weight", "calories", "protein", "fat", "carbs"] as const) {
      const value = raw[key];
      if (value === undefined) continue;
      const parsed = parseNum(value);
      if (value !== "" && parsed === null) {
        errors.push(`行 ${line}: ${key} の数値が不正（${value}）— スキップ`);
        continue records;
      }
      // 未来の食事予定は既存の体重を消去しない。数値を指定した場合は下で拒否する。
      if (key === "weight" && normalized > today && parsed === null) continue;
      row[key] = parsed;
    }
    const numberError = dailyLogNumberError(row);
    if (numberError) {
      errors.push(`行 ${line}: ${numberError} — スキップ`);
      continue;
    }

    const status = raw.nutrition_status;
    if (status !== undefined) {
      if (status !== "" && status !== "draft" && status !== "confirmed") {
        errors.push(`行 ${line}: nutrition_status は draft・confirmed・空欄のいずれかを指定してください — スキップ`);
        continue;
      }
      if (status && !(row.calories != null && row.calories > 0)) {
        errors.push(`行 ${line}: 食事状態を指定する場合はカロリーが必要です — スキップ`);
        continue;
      }
      row.nutrition_status = status || null;
    }
    if (normalized > today && (row.weight != null || status === "confirmed")) {
      errors.push(`行 ${line}: 未来日の体重と食事の確定は登録できません — スキップ`);
      continue;
    }

    // training_type: 許容値以外はエラーに記録してスキップする（通常保存と同じ扱い）
    const rawTrainingType = raw["training_type"] || null;
    if (rawTrainingType !== null && !isValidTrainingType(rawTrainingType)) {
      errors.push(`行 ${line}: training_type の値が不正（${rawTrainingType}）— スキップ`);
      continue;
    }
    if (raw.training_type !== undefined) row.training_type = rawTrainingType;

    // work_mode: 許容値以外はエラーに記録してスキップする（通常保存と同じ扱い）
    const rawWorkMode = raw["work_mode"] || null;
    if (rawWorkMode !== null && !isValidWorkMode(rawWorkMode)) {
      errors.push(`行 ${line}: work_mode の値が不正（${rawWorkMode}）— スキップ`);
      continue;
    }
    if (raw.work_mode !== undefined) row.work_mode = rawWorkMode;
    if (raw.note !== undefined) row.note = raw.note || null;

    for (const key of [
      "is_cheat_day", "is_refeed_day", "is_eating_out", "is_travel_day",
      "is_tanning_day", "is_posing_day", "had_bowel_movement", "leg_flag",
    ] as const) {
      const value = raw[key];
      if (value === undefined) continue;
      const parsed = parseBoolNullable(value);
      if (!parsed.ok) {
        errors.push(`行 ${line}: ${key} の値が不正（${parsed.raw}）— true/false/1/0/空欄 のいずれかを指定してください — スキップ`);
        continue records;
      }
      if (key === "had_bowel_movement" || key === "leg_flag") row[key] = parsed.value;
      else row[key] = parsed.value ?? false;
    }

    rows.push({ ...row, ...normalizeNutritionFields(row) });
  }

  return { columns, rows, errors };
}
