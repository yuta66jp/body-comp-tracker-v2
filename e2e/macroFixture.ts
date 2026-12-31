import type { MacroDailyLog } from "../src/lib/supabase/types";
import { addDaysStr } from "../src/lib/utils/date";

// #904 の架空例。実行日の異なるブラウザテストでも曜日や年を固定しない。
export function macroFixture(end: string): MacroDailyLog[] {
  type Row = [number | null, number | null, number | null, number | null, MacroDailyLog["nutrition_status"]];
  const empty: Row = [null, null, null, null, null];
  const rows: Row[] = [
    [2000, 150, 50, 200, "confirmed"],
    [2037, 150, 61, 222, null],
    [2046, 142, 62, 230, null],
    [2129, 172, 49, 250, "confirmed"],
    empty,
    [2043, 132, 75, 210, "confirmed"],
    [1890, 130, 70, 185, "confirmed"],
    [1856, 120, 56, 218, "confirmed"],
    [1892, 128, 68, 192, null],
    [2080, null, null, null, "confirmed"],
    [2046, 142, 62, 230, "confirmed"],
    empty,
    [2080, 158, 52, 245, "confirmed"],
    [2043, 132, 75, 210, "confirmed"],
    [620, 50, 20, 60, "draft"],
  ];
  return rows.map(([calories, protein, fat, carbs, nutrition_status], index) => ({
    log_date: addDaysStr(end, index - 14)!,
    weight: index < 8 ? 72.4 : 72,
    calories, protein, fat, carbs, nutrition_status,
  }));
}
