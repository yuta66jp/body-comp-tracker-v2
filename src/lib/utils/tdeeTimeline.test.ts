import { timeline, tdeePeriods, type TimelineSource } from "./tdeeTimeline";
import { dateRangeStr } from "./date";

const today = "2026-12-30";
const dates = dateRangeStr("2023-12-30", "2027-01-01");
const source: TimelineSource = {
  today, phase: "Cut", season: null, theoretical: null, fresh: true,
  logs: dates.map((log_date, i) => ({ log_date, weight: 72, calories: 2000 + i })),
  estimates: dates.map(log_date => ({ log_date, weight_sma7: 72, tdee_estimated: 2600 })),
};

it.each(tdeePeriods)("直近%d日を暦日で切り、開始日も同じ平均", period => {
  const result = timeline(source, period);
  const first = result[0]!;
  expect(result).toHaveLength(period);
  expect(result.at(-1)?.date).toBe(today);
  expect(first.tdee14d).toBe(2600);
  expect(first.intake).toBe(first.calories! - 3);
  if (period === 30) expect(first.date).toBe("2026-12-01");
});

it("全期間で1000件を超える履歴の年・閏日・欠測・未反映を維持", () => {
  const result = timeline({ ...source,
    logs: source.logs.filter(d => d.log_date !== "2024-02-29"),
    estimates: source.estimates.filter(d => d.log_date !== today && d.log_date !== "2024-02-29"),
  }, "all");
  expect(result).toHaveLength(dates.length - 2);
  expect(result[0]?.date).toBe("2023-12-30");
  const leap = result.find(r => r.date === "2024-02-29");
  expect(leap).toMatchObject({ state: "missing", calories: null, tdee: null, tdee14d: null, dailyBalance: null });
  expect(leap?.intake).not.toBeNull();
  expect(result.at(-1)).toMatchObject({ date: today, tdee14d: null, balance: null });
  expect(result.at(-1)?.calories).not.toBeNull();
});

it("入力中の当日値は確認用。平均、日別収支、欠損した推定には使わない", () => {
  const single = { ...source, logs: [{ log_date: today, weight: 72, calories: 620, nutrition_status: "draft" as const }], estimates: [] };
  expect(timeline(single, 14)).toMatchObject([{ calories: 620, intake: null, dailyBalance: null }]);
  expect(timeline({ ...single, logs: [] }, "all")).toEqual([]);
});

it.each([-450, -100, 0, 75, 100, 240])("平均収支 %i と単日の差を分ける", balance => {
  const logs = dates.slice(-9, -2).map(log_date => ({ log_date, weight: 72, calories: 2650 + balance }));
  const estimates = [{ log_date: today, tdee_estimated: 2100, avg_tdee_14d: 2650, weight_sma7: 72 }];
  const last = timeline({ ...source, logs, estimates }, 14).at(-1);
  expect(last?.balance).toBe(balance);
  expect(last?.dailyBalance).toBe(balance + 550);
});
