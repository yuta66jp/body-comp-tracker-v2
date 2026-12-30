import type { Season } from "@/lib/domain/season";
import { addDaysStr } from "./date";
import { buildSeasonCalendar, seasonWindow } from "./seasonComparison";

const cut: Season = {
  id: 1,
  userId: "test",
  name: "夏",
  phase: "Cut",
  startDate: "2025-12-01",
  startWeight: 75,
  targetDate: "2026-03-31",
  targetWeight: 68,
  status: "active",
  endDate: null,
  endWeight: null,
  monthlyPlanStartDate: null,
  monthlyPlanStartMonth: null,
  monthlyPlanStartWeight: null,
  monthlyPlanOverrides: [],
  monthlyPlanSnapshot: null,
  createdAt: "2025-12-01",
  updatedAt: "2025-12-01",
};

function log(date: string, weight: number, seasonId = cut.id) {
  return {
    id: 1,
    season_id: seasonId,
    season: cut.name,
    target_date: cut.targetDate,
    log_date: date,
    weight,
    note: null,
  };
}

describe("seasonWindow", () => {
  it("同じ推移なら30日前以降の記録が過去側だけにあっても、30日前までの平均は一致する", () => {
    const past = { ...cut, id: 2, startDate: "2024-12-01", targetDate: "2025-03-31" };
    function onDay30(season: Season, days: number) {
      const logs = Array.from({ length: days }, (_, i) =>
        log(addDaysStr(season.targetDate, i - 43)!, 71.3 - i / 10, season.id)
      );
      const calendar = buildSeasonCalendar({ season, logs }, "2026-03-01");
      return seasonWindow(calendar, addDaysStr(season.targetDate, -30)!);
    }
    const current = onDay30(cut, 14);
    const previous = onDay30(past, 21);
    expect(current).toMatchObject({
      status: "ok",
      dateFrom: "2026-02-23",
      dateTo: "2026-03-01",
      lastMeasuredDate: "2026-03-01",
      count: 7,
      seasonId: 1,
    });
    expect(previous.count).toBe(7);
    expect(previous.seasonId).toBe(2);
    expect(current.avgWeight).toBeCloseTo(70.3);
    expect(previous.avgWeight).toBe(current.avgWeight);
  });

  it("年越しを含む7日間から同日を1回、同名の別シーズン・期間外を除いて集計する", () => {
    const logs = [
      log("2025-12-25", 90),
      log("2025-12-26", 80),
      log("2025-12-31", 72),
      log("2026-01-01", 71),
      log("2026-01-01", 70.1),
      log("2026-01-01", 0),
      log("2026-01-02", 64, 2),
      log("2026-01-03", 65),
    ];
    const result = seasonWindow(buildSeasonCalendar({ season: cut, logs }, "2026-01-03"), "2026-01-02");
    expect(result).toMatchObject({ count: 2, lastMeasuredDate: "2026-01-01", dateFrom: "2025-12-27" });
    expect(result.avgWeight).toBeCloseTo(71.05);
  });

  it("開始日までで窓を区切り、未到来・期間外・7日間の欠測を区別する", () => {
    const logs = [log("2025-11-30", 78), log("2025-12-01", 77), log("2025-12-10", 76)];
    const calendar = buildSeasonCalendar({ season: cut, logs }, "2025-12-09");
    expect([...calendar.weights.entries()]).toEqual([["2025-12-01", 77]]);
    expect(seasonWindow(calendar, cut.startDate)).toMatchObject({
      count: 1, avgWeight: 77, dateFrom: cut.startDate, dateTo: cut.startDate,
    });
    expect(seasonWindow(calendar, "2025-12-07").avgWeight).toBe(77);
    for (const [date, status] of [
      ["2025-11-30", "outside"],
      ["2025-12-08", "empty"],
      ["2025-12-10", "future"],
      ["2025-02-30", "outside"],
    ] as const) {
      expect(seasonWindow(calendar, date)).toMatchObject({
        status, count: 0, avgWeight: null, lastMeasuredDate: null,
      });
    }
  });

  it("終了翌日は終了日の実測があっても対象外になる", () => {
    const season: Season = { ...cut, status: "completed", endDate: "2026-01-01" };
    const logs = [log("2026-01-01", 70), log("2026-01-02", 71)];
    const calendar = buildSeasonCalendar({ season, logs }, "2026-01-10");
    expect(calendar.weights.size).toBe(1);
    expect(seasonWindow(calendar, "2026-01-01").avgWeight).toBe(70);
    expect(seasonWindow(calendar, "2026-01-02")).toMatchObject({ status: "outside", avgWeight: null });
  });
});
