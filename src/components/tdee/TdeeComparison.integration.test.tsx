/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { dateRangeStr } from "@/lib/utils/date";
import { tdeeComparison } from "@/lib/utils/tdeeComparison";
import type { TimelineSource } from "@/lib/utils/tdeeTimeline";
import { TdeeComparison } from "./TdeeComparison";

const today = "2026-12-30";
const dates = dateRangeStr("2026-12-01", today);
const source: TimelineSource = {
  today, season: null, fresh: true, phase: "Cut", theoretical: null,
  logs: dates.map((log_date, i) => ({
    log_date, weight: i < 23 ? 72.37 : 72, calories: i === 29 ? 620 : i < 23 ? 2300 : 2200,
    nutrition_status: i === 29 ? "draft" : "confirmed",
  })),
  estimates: dates.map((log_date, i) => ({
    log_date, weight_sma7: 72, tdee_estimated: 2450, avg_tdee_14d: i < 16 ? 2780 : 2650,
  })),
};

it("表示例Bの末日比較と2種類の体重変化は開いたときだけ表示", () => {
  render(<TdeeComparison comparison={tdeeComparison(source, today)} />);
  expect(screen.queryByRole("table")).toBeNull();
  const toggle = screen.getByRole("button", { name: "期間比較・体重変化" });
  fireEvent.click(toggle);
  const table = screen.getByRole("table");
  for (const v of ["12/16", "12/30", "−130", "−100", "+30", "−450", "−480"]) expect(table).toHaveTextContent(v);
  expect(screen.getByText("−0.44 kg")).toBeVisible();
  expect(screen.getByText("−0.37 kg")).toBeVisible();
  fireEvent.click(toggle);
  expect(screen.queryByRole("table")).toBeNull();
});

it("14日前が欠損しても前後で埋めず、前の週の体重がない場合は保留する", () => {
  const comparison = tdeeComparison({ ...source, logs: source.logs.slice(-7),
    estimates: source.estimates.filter(r => r.log_date !== "2026-12-16") }, today);
  expect(comparison.before).toEqual({ date: "2026-12-16", tdee: null, intake: null, balance: null });
  expect(comparison.measured).toBeNull();
  expect(tdeeComparison({ ...source, fresh: false }, "2026-12-29").now.balance).toBeNull();
  expect(tdeeComparison(source, "2027-01-03").before.date).toBe("2026-12-20");
});
