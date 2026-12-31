import { currentBalance, tdeeEvidence, tdeeWeek, summaryAmounts } from "./tdeeSummary";
import type { TdeeDailyLog } from "@/lib/supabase/types";

const end = "2026-12-30";
const rows: TdeeDailyLog[] = [1892, 2080, 2046, null, 2080, 2043, 620, 3850].map((calories, i) => ({
  log_date: "2026-12-" + (24 + i), calories, weight: 72, season_id: 5,
  nutrition_status: i === 0 ? null : i === 6 ? "draft" : "confirmed",
}));

it("集計例Aで確定・解除だけが摂取平均を変え、未来は含まない", () => {
  const week = tdeeWeek(rows, end, null);
  expect(week.intake).toBe(2028.2);
  expect(week.mealDays).toEqual({ confirmed: 4, draft: 1, legacy: 1 });
  expect(week.days).toHaveLength(7);
  expect(tdeeWeek(rows.map(r => r.log_date === end ? { ...r, nutrition_status: "confirmed" } : r), end, null).intake).toBe(1793.5);
  expect(tdeeWeek(rows, end, null).intake).toBe(2028.2);
});

it("増量開始・月次計画開始の遅い日以降で所属も一致する食事だけ", () => {
  const season = { phase: "Bulk", startDate: "2026-12-24", monthlyPlanStartDate: "2026-12-28", id: 5 } as const;
  const logs = rows.map(r => r.log_date.endsWith("28") ? { ...r, season_id: 4 } : r);
  expect(tdeeWeek(logs, end, season).intake).toBe(2043);
  expect(tdeeWeek(logs, end, { ...season, startDate: end }).intake).toBeNull();
  expect(tdeeWeek(logs, end, undefined).intake).toBeNull();
});

it("時点が合わない収支は保留", () => {
  expect(currentBalance(2200, 2650, true)).toBe(-450);
  expect(currentBalance(2200, 2650, false)).toBeNull();
  expect(currentBalance(2200, null, true)).toBeNull();
  expect(currentBalance(null, 2650, true)).toBeNull();
});

it("同じ末日でも編集後の摂取と前回の推定を混ぜない", () => {
  const last = { date: end, avg14: 2650, rows: [{ avg_calories_7d: 1793.5 }] };
  expect(summaryAmounts(rows, end, null, last, false)).toMatchObject({ intake: 2028.2, balance: null, previous: false });
  expect(summaryAmounts(rows, end, null, last, true)).toMatchObject({ intake: 2028.2, balance: -622 });
  const saved = { ...last, rows: [{ avg_calories_7d: 2028.2 }] };
  expect(summaryAmounts(rows, end, null, saved, false)).toMatchObject({ balance: -622, previous: true });
});

it("体重4日・食事4日でも同日が1日なら信頼度は低い", () => {
  const logs = rows.slice(0, 7).map((row, i) => ({
    ...row, weight: i < 4 ? 70 : 0, calories: i >= 3 ? 2100 : null, nutrition_status: null,
  }));
  const evidence = tdeeEvidence(tdeeWeek(logs, end, null), [], end, true, true);
  expect(evidence).toMatchObject({ weightDays: 4, foodDays: 4, pairedDays: 1, confidence: { level: "low" } });
});

it("推定日数と同日記録を分け、計算待ちを高にしない", () => {
  const week = tdeeWeek(rows.map(row => ({ ...row, calories: 2150 })), end, null);
  const estimates = Array.from({ length: 11 }, (_, i) => ({
    log_date: "2026-12-" + (19 + i), weight_sma7: 72, tdee_estimated: 2650,
  }));
  expect(tdeeEvidence(week, estimates, end, true, true)).toMatchObject({
    weightDays: 7, foodDays: 6, pairedDays: 6, estimatedDays: 11, draft: 1, legacy: 1, confidence: { level: "high" },
  });
  expect(tdeeEvidence(week, estimates, end, true, false).confidence.level).toBe("previous");
  expect(tdeeEvidence(week, estimates.slice(-4), end, false, true).confidence.level).toBe("pending");
});
