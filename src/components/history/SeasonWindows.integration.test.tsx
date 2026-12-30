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
const props = { currentSeason: "今季", seasons: ["過去", "今季"], isCut: true,
  deadlineLabel: "大会日", seasonMeta: [], milestoneRows: [{ label: "30日前", windows: entries }] };

it("同じ時点の体重と差が要約と両方の表で揃う", () => {
  render(<>
    <TodayWindowComparison {...props} entries={entries} label="今日" />
    <SeasonComparisonTable {...props} />
    <SeasonComparisonAccordion {...props} />
  </>);
  expect(screen.getAllByText("70.3 kg")).toHaveLength(6);
  expect(screen.getAllByText("0.0 kg")).toHaveLength(3);
  expect(screen.getByText(/測定 6日/)).toBeInTheDocument();
  expect(screen.getByText(/測定 7日/)).toBeInTheDocument();
  expect(screen.queryByText(/先行|遅れ/)).not.toBeInTheDocument();
});

it("比較先が未到来なら平均と差を作らない", () => {
  render(<TodayWindowComparison {...props} label="今日"
    entries={[{ ...entries[0]!, count: 0, avgWeight: null, status: "future" }, entries[1]!]} />);
  expect(within(screen.getByText("過去", { selector: "span" }).parentElement!).getByText("未到来")).toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
});
