/**
 * importPreflight.ts — CSV インポート前の事前集計ロジック
 *
 * DB の既存データと CSV パース結果を照合し、
 * 新規追加 / 既存更新 / スキップ件数を算出する純粋関数を提供する。
 *
 * UI (ImportSection.tsx) から分離することでユニットテスト可能にする。
 */

import { deduplicateByLogDate, type ParsedRow } from "./csvParser";
import { isRecordedCalories } from "./nutritionRecord";

export type ImportExistingDay = Pick<ParsedRow, "log_date" | "nutrition_status">;

/** 状態を指定しない場合、既存の入力中・確定済みは旧記録に変換されない。 */
export function reviewMealImport(rows: ParsedRow[], existing: ImportExistingDay[], today: string) {
  const statuses = new Map(existing.map(day => [day.log_date, day.nutrition_status]));
  const errors: string[] = [];
  const valid = rows.filter(row => {
    const future = row.log_date > today;
    const hasMeal = isRecordedCalories(row.calories);
    if (!statuses.has(row.log_date) && (future ? !hasMeal : row.weight == null)) {
      errors.push(`${row.log_date} の新規登録には${future ? "食事予定" : "体重"}が必要です — スキップ`);
      return false;
    }
    return true;
  });
  // 新規日の登録条件を満たさない最終行で、同じ日の有効な行を失わないようにする。
  const { deduped: accepted, duplicateCount } = deduplicateByLogDate(valid);
  const legacyCount = accepted.filter(row =>
    row.log_date <= today && isRecordedCalories(row.calories) &&
    row.nutrition_status == null && statuses.get(row.log_date) == null
  ).length;
  return { accepted, errors, legacyCount, duplicateCount };
}

/** CSV インポートの事前集計結果 */
export interface ImportPreflightSummary {
  /** 新規追加予定件数（CSV 行のうち DB に存在しない log_date） */
  newCount: number;
  /** 既存データ更新予定件数（CSV 行のうち DB に既存の log_date） */
  updateCount: number;
  /** CSV の形式・新規日の登録条件でスキップする行数。重複の除外件数は別に扱う。 */
  skipCount: number;
  /** CSV 内の log_date の最小値〜最大値。行順は問わず実際の min/max を使う */
  dateRange: { from: string; to: string } | null;
}

/**
 * CSV インポートの事前集計を計算する純粋関数。
 *
 * @param parsedRows      CSV パース成功行（log_date 必須、かつ deduplicateByLogDate で重複排除済みであること）
 * @param parseErrorCount CSV 解析・照合でスキップする行数
 * @param existingDates   DB に存在する log_date の集合
 */
export function computeImportPreflight(
  parsedRows: { log_date: string }[],
  parseErrorCount: number,
  existingDates: Set<string>
): ImportPreflightSummary {
  let newCount = 0;
  let updateCount = 0;
  for (const row of parsedRows) {
    if (existingDates.has(row.log_date)) {
      updateCount++;
    } else {
      newCount++;
    }
  }

  // min/max は行順に依存せず実際の日付文字列比較で求める
  const dateRange =
    parsedRows.length > 0
      ? (() => {
          const sorted = parsedRows.map((r) => r.log_date).sort();
          return { from: sorted[0]!, to: sorted[sorted.length - 1]! };
        })()
      : null;

  return { newCount, updateCount, skipCount: parseErrorCount, dateRange };
}
