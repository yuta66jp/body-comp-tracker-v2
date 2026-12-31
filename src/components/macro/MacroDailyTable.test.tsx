/** @jest-environment jsdom */

import { fireEvent, render, screen, within } from "@testing-library/react";
import { calcDailyMacro } from "@/lib/utils/calcMacro";
import { MacroDailyTable } from "./MacroDailyTable";

const row = { log_date: "2026-12-29", weight: 70, calories: 2043, protein: 0, fat: null, carbs: 210 };
const days = calcDailyMacro([row, { ...row, log_date: "2026-12-30", calories: 620, nutrition_status: "draft" }], 3, "2026-12-30").reverse();
const props = {
  days, targets: { calories: 2200, protein: 160, fat: 60, carbs: 255 }, selected: null, page: 0,
  open: true, toggle: jest.fn(), setPage: jest.fn(), onSelect: jest.fn(),
};

it("閉じた一覧には表も閲覧用の日付ボタンもない", () => {
  render(<MacroDailyTable {...props} open={false} />);
  expect(screen.queryByRole("table", { hidden: true })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "日別の内訳" }));
  expect(props.toggle).toHaveBeenCalled();
});

it("未記録・入力中に目標差を作らず、実量のゼロと未入力を区別する", () => {
  render(<MacroDailyTable {...props} selected="2026-12-29" />);
  const [, draft, recorded, missing] = screen.getAllByRole("row");
  expect(draft).toHaveTextContent("入力中");
  expect(draft).toHaveTextContent("620 kcal");
  expect(draft).not.toHaveTextContent(/1,580/);
  expect(missing).toHaveTextContent("未記録");
  expect(missing).not.toHaveTextContent("2,200");
  expect(recorded).toHaveTextContent("−157 kcal");
  expect(recorded).toHaveTextContent("P 0 gF —C 210 g");
  expect(recorded).not.toHaveTextContent("%");
  const select = within(recorded!).getByRole("button");
  expect(select).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(select);
  expect(props.onSelect).toHaveBeenCalledWith("2026-12-29");
});
