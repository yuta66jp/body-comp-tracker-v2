import type { Season } from "@/lib/domain/season";
import { addDaysStr } from "./date";
import type { SeasonCalendar } from "./seasonComparison";
import { buildSeasonTimeline } from "./seasonTimeline";

function calendar(
  values: Partial<Season>,
  today: string,
  dates: string[] = []
): SeasonCalendar {
  return {
    season: {
      id: 1, userId: "test", name: "夏", phase: "Cut", status: "completed",
      startDate: "2025-01-01", startWeight: 75, targetDate: "2025-07-31", targetWeight: 70,
      endDate: "2025-07-31", endWeight: null, monthlyPlanStartDate: "2025-02-01",
      monthlyPlanStartMonth: "2025-02", monthlyPlanStartWeight: 73,
      monthlyPlanOverrides: [], monthlyPlanSnapshot: null, createdAt: "", updatedAt: "",
      ...values,
    },
    today,
    weights: new Map(dates.map((date) => [date, 71])),
  };
}

describe("buildSeasonTimeline", () => {
  const today = "2026-11-01";
  const past = calendar({}, today, ["2025-07-01", "2025-07-31"]);
  const recent = calendar({
    id: 2, startDate: "2026-04-01", targetDate: "2026-09-30", endDate: "2026-09-30",
  }, today, ["2026-08-31", "2026-09-30"]);

  it("異なる大会日をそろえ、共通の30日前を初期候補にする", () => {
    const timeline = buildSeasonTimeline([recent, past]);
    expect(timeline.initialPosition).toBe(-30);
    expect(timeline.todayPosition).toBeNull();
    expect(timeline.pointAt(-30)?.windows.map((w) => w.dateTo)).toEqual(["2026-08-31", "2025-07-01"]);
    expect(timeline.pointAt(0)?.windows.map((w) => w.dateTo)).toEqual(["2026-09-30", "2025-07-31"]);
    expect(timeline.pointAt(0)?.label).toBe("大会当日");
    expect(timeline.pointAt(-180)?.label).toBe("大会180日前");
    expect(timeline.pointAt(-181)?.label).toBe("大会181日前");
    expect(timeline.pointAt(-11)?.windows.map((w) => w.status)).toEqual(["empty", "empty"]);
    expect(timeline.pointAt(1)).toBeNull();
  });

  it("進行中なら共通の記録がなくても今日を選び、未到来を実績扱いしない", () => {
    const active = calendar({ status: "active", endDate: null }, "2025-05-15");
    const timeline = buildSeasonTimeline([active, recent]);
    expect(timeline.hasCommonData).toBe(false);
    expect(timeline.initialPosition).toBe(-77);
    expect(timeline.pointAt(-30)?.windows.map((w) => w.status)).toEqual(["future", "ok"]);
    const after = buildSeasonTimeline([{ ...active, today: "2025-08-03" }]);
    expect(after.todayPosition).toBe(3);
    expect(after.pointAt(3)?.label).toBe("大会3日後");
  });

  const bulk = calendar({
    phase: "Bulk", endDate: "2025-03-20",
  }, today, ["2025-02-15", "2025-02-21", "2025-02-22", "2025-02-25", "2025-03-04"]);
  const activeBulk = { id: 2, phase: "Bulk", status: "active", startDate: "2026-04-01", endDate: null } as const;

  it("第8週の途中は両方とも46〜52日目、完了後は50〜56日目を使う", () => {
    const active = calendar(activeBulk, "2026-05-22", ["2026-05-22"]);
    const timeline = buildSeasonTimeline([bulk, active]);
    expect(timeline.initialPosition).toBe(8);
    expect(timeline.pointAt(8)?.label).toBe("第8週（52日目）");
    expect(timeline.pointAt(8)?.windows.map((w) => [w.dateFrom, w.dateTo, w.count])).toEqual([
      ["2025-02-15", "2025-02-21", 2],
      ["2026-05-16", "2026-05-22", 1],
    ]);
    expect(timeline.pointAt(9)?.windows.map((w) => w.status)).toEqual(["ok", "future"]);
    const complete = buildSeasonTimeline([{ ...active, today: "2026-05-26" }, bulk]);
    expect(complete.pointAt(8)?.label).toBe("第8週");
    expect(complete.pointAt(8)?.windows.map((w) => [w.dateFrom, w.dateTo])).toEqual([
      ["2026-05-20", "2026-05-26"],
      ["2025-02-19", "2025-02-25"],
    ]);
  });

  it("開始直後は開始日までで区切り、計画開始日を変更しても同じ時点を保つ", () => {
    const active = calendar({ ...activeBulk, monthlyPlanStartDate: "2026-04-02" }, "2026-04-03");
    const timeline = buildSeasonTimeline([active, bulk]);
    expect(timeline.pointAt(1)?.windows.map((w) => [w.dateFrom, w.dateTo])).toEqual([
      ["2026-04-01", "2026-04-03"],
      ["2025-01-01", "2025-01-03"],
    ]);
  });

  it("終了同士は共通の直近週を選び、期間の短い季を補完しない", () => {
    const second = calendar({
      ...activeBulk, status: "completed", endDate: "2026-05-28",
    }, today, ["2026-05-26"]);
    const timeline = buildSeasonTimeline([bulk, second]);
    expect(timeline.initialPosition).toBe(8);
    expect(timeline.pointAt(9)?.windows[1]?.status).toBe("outside");
    const empty = buildSeasonTimeline([bulk, { ...second, weights: new Map() }]);
    expect(empty.hasCommonData).toBe(false);
    expect(empty.initialPosition).toBeNull();
  });

  it("極端な期間は欠測を省いて描画し、省略区間も日付指定で引ける", () => {
    const distant = calendar({ startDate: "1300-01-01" }, today, ["2025-01-01"]);
    const timeline = buildSeasonTimeline([distant]);
    expect(timeline.points.length).toBeLessThan(50);
    expect(timeline.pointAt(-5000)?.windows[0]?.dateTo).toBe(addDaysStr("2025-07-31", -5000));
    expect(timeline.points.find((p) => p.position === -205)?.windows[0]?.status).toBe("ok");
    expect(timeline.points.find((p) => p.position === -204)?.windows[0]?.status).toBe("empty");
  });

  it("空配列、フェーズ混在、不正な日付は時間軸を作らない", () => {
    for (const items of [[], [past, bulk], [calendar({ targetDate: "invalid" }, today)]]) {
      expect(buildSeasonTimeline(items).points).toEqual([]);
    }
  });
});
