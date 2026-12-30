// @jest-environment jest-environment-jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Season } from "@/lib/domain/season";
import type { SeasonCalendar } from "@/lib/utils/seasonComparison";
import { buildSeasonTimeline, CUT_MILESTONES } from "@/lib/utils/seasonTimeline";
import { SeasonResults } from "./SeasonResults";

function calendar(overrides: Partial<Season>, weights: [string, number][]): SeasonCalendar {
  return {
    season: {
      id: 3, name: "夏", userId: "test", phase: "Cut", status: "completed",
      startDate: "2026-07-01", targetDate: "2026-07-31", endDate: "2026-08-02",
      startWeight: 73, targetWeight: 68, endWeight: 69,
      monthlyPlanStartDate: null, monthlyPlanStartMonth: null, monthlyPlanStartWeight: null,
      monthlyPlanOverrides: [], monthlyPlanSnapshot: null, createdAt: "", updatedAt: "",
      ...overrides,
    },
    today: "2026-09-01",
    weights: new Map(weights),
  };
}

function review(...calendars: SeasonCalendar[]) {
  const { points } = buildSeasonTimeline(calendars);
  const rows = calendars[0]?.season.phase === "Bulk" ? points
    : points.filter(({ position }) => CUT_MILESTONES.some((day) => position === day));
  render(
    <SeasonResults calendars={calendars} seasons={calendars.map((c) => c.season.name)} milestoneRows={rows} />
  );
  fireEvent.click(screen.getByText("時点別の比較とシーズン結果"));
}

const summer = calendar({}, [
  ["2026-07-20", 68], ["2026-07-27", 69.3], ["2026-07-28", 68.8],
  ["2026-07-31", 68.5], ["2026-08-01", 69.8],
]);
const spring = calendar({
  id: 2, name: "春", startDate: "2026-03-01", targetDate: "2026-05-31",
  endDate: "2026-06-01", endWeight: null,
}, [["2026-05-30", 67.5]]);

it("大会当日の実測・7日平均・終了時・最低体重と日付を分け、当日未測定を代替しない", () => {
  review(summer, spring);
  const table = within(screen.getByRole("table", { name: "時点別の比較と実績" }));
  expect(table.getByRole("row", { name: /大会当日までの7日平均/ })).toHaveTextContent("68.9 kg");
  const day = table.getByRole("row", { name: /大会当日実測/ });
  expect(day).toHaveTextContent("68.5 kg2026-07-31");
  expect(day).toHaveTextContent("未測定2026-05-31");
  const end = table.getByRole("row", { name: /終了体重/ });
  expect(end).toHaveTextContent("69.0 kg2026-08-02");
  expect(end).toHaveTextContent("未記録2026-06-01");
  expect(table.getByRole("row", { name: /期間最低体重/ })).toHaveTextContent("68.0 kg2026-07-20");

  const mobile = screen.getByRole("heading", { name: "各時点の7日平均と結果" }).closest("section")!;
  fireEvent.click(within(mobile).getByText("春"));
  expect(within(mobile).getByRole("row", { name: /大会当日実測/ })).toHaveTextContent("未測定");
  expect(within(mobile).getByRole("row", { name: /期間最低体重/ })).toHaveTextContent("+0.5 kg");
});

it("同年と年を飛ばした季を設定開始日順で比較し、差の相手と向きを明示する", () => {
  const early = calendar({
    id: 1, name: "一昨季", startDate: "2023-04-01", targetDate: "2023-06-30",
    endDate: "2023-07-03", endWeight: 68.6,
  }, [["2023-05-01", 68.2]]);
  review(summer, early, spring);
  const rows = screen.getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("2023-04-01 〜 2023-07-03");
  expect(rows[0]).not.toHaveTextContent("前シーズン差");
  expect(rows[1]).toHaveTextContent("前シーズン差 −0.7 kg（春 − 一昨季）");
  expect(rows[2]).toHaveTextContent("前シーズン差 +0.5 kg（夏 − 春）");
  expect(screen.queryByText(/前年差|前年比/)).not.toBeInTheDocument();
});

it("増量は最高体重を表示し、未測定の相手を飛ばさず進行中の終了体重を作らない", () => {
  const active = calendar({
    phase: "Bulk", status: "active", endDate: null, targetDate: "2026-10-31",
  }, [["2026-08-06", 77], ["2026-08-01", 77], ["2026-08-07", 76]]);
  const empty = calendar({ ...spring.season, phase: "Bulk" }, []);
  const old = calendar({
    phase: "Bulk", id: 1, name: "冬", startDate: "2026-01-01",
    endDate: "2026-02-28", targetDate: "2026-02-28",
  }, [["2026-02-27", 73]]);
  const completed = calendar({
    phase: "Bulk", id: 4, name: "梅雨", startDate: "2026-06-02",
    endDate: "2026-06-30", targetDate: "2026-06-30",
  }, [["2026-06-20", 74]]);
  review(active, empty, old, completed);
  expect(screen.getByRole("heading", { name: "シーズン別の最高体重の推移" })).toBeVisible();
  expect(screen.queryByText(/最低体重|大会当日/)).not.toBeInTheDocument();
  const table = within(screen.getByRole("table", { name: "時点別の比較と実績" }));
  expect(table.getByRole("row", { name: /目標日実測/ })).toHaveTextContent("未到来");
  expect(table.getByRole("row", { name: /終了体重/ })).toHaveTextContent("進行中");
  const rows = screen.getAllByRole("listitem");
  expect(rows[1]).toHaveTextContent("未測定");
  expect(rows[2]).toHaveTextContent("74.0 kg");
  expect(rows[3]).toHaveTextContent("77.0 kg（暫定） 測定日 2026-08-01");
  for (const row of rows) expect(row).not.toHaveTextContent("前シーズン差");
});

it("単独の履歴でも時点と結果を確認できる", () => {
  review(summer);
  expect(screen.getByRole("row", { name: /大会30日前/ })).toBeVisible();
  expect(screen.getByRole("row", { name: /大会当日実測/ })).toHaveTextContent("68.5 kg");
  expect(screen.queryByText(/差 ＝ 基準|前シーズン差/)).not.toBeInTheDocument();
});
