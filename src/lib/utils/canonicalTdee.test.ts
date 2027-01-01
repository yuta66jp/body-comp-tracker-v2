import { batchTdeeAverage, tdeeAsOf } from "./calcTdee";
import type { EnrichedLogPayloadRow } from "@/lib/supabase/types";

const rows: EnrichedLogPayloadRow[] = Array.from({ length: 14 }, (_, i) => ({
  log_date: "2026-12-" + (17 + i), weight_sma7: 70, tdee_estimated: 2400,
}));
const today = "2026-12-30";

it("未計算・全件未来なら推定を返さず、未来が混じっても当日までを参照", () => {
  const future = { ...rows[0]!, log_date: "2027-01-01", avg_tdee_14d: 9999 };
  expect(tdeeAsOf([future], today).date).toBeNull();
  expect(tdeeAsOf([], today).avg14).toBeNull();
  const last = { ...rows.at(-1)!, avg_tdee_7d: 2550, avg_tdee_14d: 2650 };
  const result = tdeeAsOf([...rows.slice(0, -1), last, future], today);
  expect(result).toMatchObject({ date: today, avg7: 2550, avg14: 2650 });
  expect(result.rows).toHaveLength(14);
});

it.each([-786, 0, Infinity, NaN])("不正な日別推定 %d を含む旧平均と直近14日の収支を使わない", value => {
  const broken = rows.map((row, i) => i === 0 ? { ...row, tdee_estimated: value } : row);
  expect(tdeeAsOf(broken, today)).toMatchObject({ invalid: true, avg7: 2400, avg14: null });
  expect(tdeeAsOf([...broken, { ...rows[0]!, log_date: "2026-12-31" }], "2026-12-31").invalid).toBe(false);
});

it("明示的な欠損を旧形式や過去の推定で補わない", () => {
  const last = { ...rows.at(-1)!, avg_tdee_7d: 2510, avg_tdee_14d: null };
  expect(tdeeAsOf([...rows.slice(0, -1), last], today).avg14).toBeNull();
  expect(tdeeAsOf(rows.slice(0, -1), today)).toMatchObject({ date: "2026-12-29", avg14: 2400 });
  expect(batchTdeeAverage([{ ...last, avg_tdee_7d: NaN }], 7)).toBeNull();
});

it.each([[7, 3], [14, 7]] as const)("旧形式の%d暦日平均は最低%d日。期間外の行を補充しない", (days, min) => {
  const old = { ...rows[0]!, log_date: "2026-11-30", tdee_estimated: 3500 };
  expect(batchTdeeAverage([old, ...rows.slice(-min + 1)], days)).toBeNull();
  expect(batchTdeeAverage([old, ...rows.slice(-min)], days)).toBe(2400);
});
