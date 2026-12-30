// @jest-environment jest-environment-jsdom

import React from "react";
import { render, screen, within } from "@testing-library/react";
import type { SeasonWindow } from "@/lib/utils/seasonComparison";
import { TodayWindowComparison } from "./TodayWindowComparison";
import { SeasonComparisonTable } from "./SeasonComparisonTable";
import { SeasonComparisonAccordion } from "./SeasonComparisonAccordion";

const entries: SeasonWindow[] = [1, 2].map((seasonId) => ({
  seasonId, status: "ok", targetDate: "2026-05-01", dateFrom: "2026-04-25", dateTo: "2026-05-01",
  count: seasonId === 1 ? 6 : 7, avgWeight: 70.3, lastMeasuredDate: "2026-05-01",
}));
const series = [{ id: 2, name: "今季", index: 0 }, { id: 1, name: "過去", index: 1 }];
const targets = [68, 67].map((targetWeight) => ({ phase: "Cut" as const, startWeight: 76, targetWeight }));
const table = { metric: "weight" as const, seasons: targets, series, legend: series, onToggle: jest.fn() };
const props = { currentSeason: "今季", seasons: ["過去", "今季"], isCut: true,
  deadlineLabel: "大会日", seasonMeta: [], milestoneRows: [{ label: "30日前", windows: entries }] };

it("同じ時点の体重と差が要約と両方の表で揃う", () => {
  render(<>
    <TodayWindowComparison {...table} entries={[...entries].reverse()} label="今日" />
    <SeasonComparisonTable {...props} />
    <SeasonComparisonAccordion {...props} />
  </>);
  const summary = within(screen.getByLabelText("2シーズンの比較要約"));
  expect(summary.getByText("70.3 kg")).toBeInTheDocument();
  expect(summary.getByText("0.0 kg")).toBeInTheDocument();
  expect(screen.getAllByText("70.3 kg", { selector: "td" })).toHaveLength(4);
  expect(screen.getAllByText("70.3")).toHaveLength(2);
  expect(screen.getAllByText("0.0 kg")).toHaveLength(3);
  expect(screen.getByText(/測定 6日/)).toBeInTheDocument();
  expect(screen.getByText(/測定 7日/)).toBeInTheDocument();
  expect(screen.queryByText(/先行|遅れ/)).not.toBeInTheDocument();
});

it("比較先が未到来なら平均と差を作らない", () => {
  render(<TodayWindowComparison {...table} label="今日"
    entries={[entries[1]!, { ...entries[0]!, count: 0, avgWeight: null, status: "future" }]} />);
  expect(within(screen.getByRole("button", { name: /過去/ }).closest("tr")!).getByText("未到来")).toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
  expect(screen.queryByLabelText("2シーズンの比較要約")).not.toBeInTheDocument();
});

it("同じ比較時点の目標差と超過・未設定を識別する", () => {
  const point = [{ ...entries[1]!, avgWeight: 70.8 }, { ...entries[0]!, avgWeight: 70 }];
  const view = (goal: number | null) => <TodayWindowComparison {...table} label="大会30日前" metric="left"
    seasons={[{ ...targets[0]!, targetWeight: goal }, targets[1]!]} entries={point} />;
  const { rerender } = render(view(68));
  expect(screen.getByText("−0.2")).toBeInTheDocument();
  expect(screen.getByText("今季はあと2.8 kg、過去はあと3.0 kg")).toBeInTheDocument();
  rerender(view(71));
  expect(screen.getByText("到達（0.2 kg超過）")).toBeInTheDocument();
  rerender(view(null));
  expect(screen.getByText("未設定")).toBeInTheDocument();
  expect(screen.getByText("3.0")).toBeInTheDocument();
  expect(screen.queryByLabelText("2シーズンの比較要約")).not.toBeInTheDocument();
});
