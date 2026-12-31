/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { PastResults } from "./PastResults";
import type { PastRun } from "@/lib/queries/backtest";

jest.mock("@/components/charts/ForecastAccuracyRefreshButton", () => ({ ForecastAccuracyRefreshButton: () => <button>再試行</button> }));

function past(id: string) {
  return { run: { id, created_at: "2026-01-01T00:00:00Z" }, exclusions: {}, blocks: [], dates: {}, minimumDays: 5, metrics: [7, 14, 30, 60, 90].map(h => ({
    id: String(h), model_name: id + h, horizon_days: h, eval_policy: "all_days",
    n_predictions: h === 30 ? 0 : 4, n_excluded: 0, mae: 0, bias: -.1, rmse: .2, mape: .3,
  })) } as unknown as PastRun;
}

it("7日平均から単日へ切り替え、保存済みの期間と評価状況を反映する", () => {
  const view = render(<PastResults data={{ sma7: past("avg"), daily: past("day"), failures: [] }} />);
  expect(screen.getByText("avg7", { selector: "summary *" })).toBeVisible();
  expect(screen.getByText(/5日以上/)).toBeVisible();
  fireEvent.click(screen.getByText("90日先"));
  fireEvent.click(screen.getByText("単日"));
  expect(screen.getByText("day90", { selector: "summary *" })).toBeVisible();
  fireEvent.click(screen.getByText("30日先"));
  expect(screen.getByText("未算出", { selector: "summary *" })).toBeVisible();
  view.rerender(<PastResults data={{ sma7: past("only"), daily: null, failures: ["単日"] }} />);
  expect(screen.getByText("only30", { selector: "summary *" })).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("単日");
});

it("保存済みの条件、全件除外、再構成失敗を分ける", () => {
  const run = past("avg");
  run.metrics.push({ ...run.metrics[0]!, id: "no", eval_policy: "exclude_long_event_blocks", n_predictions: 0 });
  run.tagError = true;
  render(<PastResults data={{ sma7: run, daily: null, failures: [] }} />);
  fireEvent.change(screen.getByLabelText("検証条件"), { target: { value: "exclude_long_event_blocks" } });
  expect(screen.getByText("評価できる記録がありません")).toBeVisible();
  fireEvent.click(screen.getByText("除外日と長期イベント"));
  expect(screen.getByText("再試行")).toBeVisible();
});
