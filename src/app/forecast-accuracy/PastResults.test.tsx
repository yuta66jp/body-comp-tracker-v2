/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { PastResults } from "./PastResults";
import type { PastRun } from "@/lib/queries/backtest";

function past(id: string) {
  return { run: { id }, dates: {}, minimumDays: 5, metrics: [7, 14, 30, 60, 90].map(h => ({
    id: String(h), model_name: id + h, horizon_days: h, eval_policy: "all_days",
    n_predictions: h === 30 ? 0 : 4, n_excluded: 0, mae: 0, bias: -.1, rmse: .2, mape: .3,
  })) } as unknown as PastRun;
}

it("7日平均から単日へ切り替え、保存済みの期間と評価状況を反映する", () => {
  const view = render(<PastResults data={{ sma7: past("avg"), daily: past("day"), failures: [] }} />);
  expect(screen.getByText("avg7")).toBeVisible();
  expect(screen.getByText(/5日以上/)).toBeVisible();
  fireEvent.click(screen.getByText("90日先"));
  fireEvent.click(screen.getByText("単日"));
  expect(screen.getByText("day90")).toBeVisible();
  fireEvent.click(screen.getByText("30日先"));
  expect(screen.getByText("未算出")).toBeVisible();
  view.rerender(<PastResults data={{ sma7: past("only"), daily: null, failures: ["単日"] }} />);
  expect(screen.getByText("only30")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("単日");
});
