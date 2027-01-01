/**
 * ForecastChart 結合テスト
 *
 * 検証内容:
 * 1. predictions = [] のとき empty state メッセージが表示される
 * 2. predictions = [] のとき ResponsiveContainer（チャート）が描画されない
 * 3. predictions が 1 件以上あるとき ResponsiveContainer が描画される
 * 4. predictions が 1 件以上あるとき empty state メッセージが表示されない
 */

// @jest-environment jest-environment-jsdom

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

// recharts をモック
jest.mock("recharts", () => ({
  ComposedChart: ({ children, data }: { children: React.ReactNode; data: unknown }) => (
    <div data-testid="recharts-composed-chart" data-series={JSON.stringify(data)}>{children}</div>
  ),
  Line:               () => <div data-testid="recharts-line" />,
  XAxis:              () => <div data-testid="recharts-xaxis" />,
  YAxis:              ({ domain }: { domain: number[] }) => <div data-testid="recharts-yaxis">{domain.join(",")}</div>,
  CartesianGrid:      () => <div data-testid="recharts-grid" />,
  Tooltip:            () => <div data-testid="recharts-tooltip" />,
  ReferenceLine:      () => <div data-testid="recharts-ref-line" />,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="recharts-container">{children}</div>
  ),
}));

import { ForecastChart } from "@/components/charts/ForecastChart";
import type { DashboardDailyLog, Prediction } from "@/lib/supabase/types";
import { addDaysStr, toJstDateStr } from "@/lib/utils/date";

// ─── テストフィクスチャ ──────────────────────────────────────────────────────

const basePrediction: Prediction = {
  id: 1,
  ds: "2025-06-01",
  yhat: 68.5,
  model_version: "neuralprophet-v1",
  created_at: "2025-05-01T00:00:00Z",
};

const today = toJstDateStr();
const day = (offset: number) => addDaysStr(today, offset)!;
const log = (offset: number, weight: number) => ({ log_date: day(offset), weight }) as DashboardDailyLog;
const series = (): { date: string; actual?: number; forecast?: number; ewTrend?: number }[] =>
  JSON.parse(screen.getByTestId("recharts-composed-chart").dataset.series!);

it("未来の行と無効な体重で実測日や予測開始日が変わらない", () => {
  const predictions = [0, 1, 2].map(i => ({ ...basePrediction, ds: day(i) }));
  const chart = (logs: DashboardDailyLog[]) => <ForecastChart logs={logs} sma7={[]} predictions={predictions} />;
  const view = render(chart([log(0, 71)]));
  const before = series();
  view.rerender(chart([log(2, 73), log(0, 71)]));
  expect(series()).toEqual(before);
  expect(series().find(r => r.date === day(1))?.forecast).toBe(68.5);
  view.rerender(chart([log(2, 73)]));
  expect(series().some(r => r.actual != null)).toBe(false);
  expect(series().find(r => r.date === day(1))?.forecast).toBe(68.5);
  view.rerender(chart([log(-1, 71), log(0, 0), log(0, NaN), log(2, 73)]));
  expect(series().find(r => r.date === today)?.forecast).toBe(68.5);
});

it("112日空いた再開直後は古い傾きを延長せず、更新・実測4日で再開する", () => {
  const old = Array.from({ length: 30 }, (_, i) => ({ date: day(i - 141), value: 75 - i * 0.12 }));
  const chart = (count: number) => {
    const recent = Array.from({ length: count }, (_, i) => ({ date: day(-i), value: 78 }));
    const resumed = Array.from({ length: Math.max(1, count) }, (_, i) => log(-i, 78));
    return <ForecastChart logs={[...old.map((_, i) => log(i - 141, 75)), ...resumed]}
      sma7={[...old, ...recent]} predictions={[{ ...basePrediction, ds: day(1) }]} />;
  };
  const view = render(chart(0));
  expect(screen.getByText(/7日平均の更新待ち/)).toBeVisible();
  expect(series().some(r => r.ewTrend != null)).toBe(false);
  expect(series().find(r => r.date === day(1))?.forecast).toBe(68.5);
  view.rerender(chart(3));
  expect(screen.getByText(/現在3日/)).toBeVisible();
  expect(series().some(r => r.ewTrend != null)).toBe(false);
  view.rerender(chart(4));
  expect(screen.getByText("直近トレンド予測")).toBeVisible();
  expect(series().find(r => r.date === day(1))?.ewTrend).toBeCloseTo(78, 6);
});

it.each([-16, -60, -65, 0, 30, null])("目標日が今日から%s日の全体表示と拡大・復帰", offset => {
  const predictions = Array.from({ length: 180 }, (_, i) => ({ ...basePrediction, ds: day(i + 1) }));
  render(<ForecastChart logs={[log(0, 70)]} sma7={[]} predictions={predictions}
    contestDate={offset === null ? undefined : day(offset)} />);
  const end = offset !== null && offset >= 0 ? offset + 15 : 180;
  const checkRange = (first: number, last: number) => {
    const dateLabel = (d: number) => day(d).replaceAll("-", "/");
    expect(screen.getByText(`${dateLabel(first)}〜${dateLabel(last)}`)).toBeVisible();
    expect(series()[0]?.date).toBe(day(first));
    expect(series().at(-1)?.date).toBe(day(last));
    expect(series().find(r => r.date === today)?.actual).toBe(70);
  };
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  checkRange(-45, end);
  expect(series().at(-1)?.forecast).toBe(68.5);
  click("縦軸を拡大");
  checkRange(-45, end);
  click("7日");
  checkRange(-6, 0);
  click("31日");
  checkRange(-30, 0);
  click("60日");
  checkRange(-30, 29);
  click("全体");
  click("縦軸を拡大中 ・ 元に戻す");
  checkRange(-45, end);
});

it("期限超過後の末日は、古い予測だけなら今日、より先の参考線があればその末日", () => {
  const predictions = [{ ...basePrediction, ds: day(-80) }];
  const view = render(<ForecastChart contestDate={day(-65)} logs={[]} sma7={[]} predictions={predictions} />);
  expect(series().at(-1)?.date).toBe(today);
  const logs = [0, -1, -2, -3].map(i => log(i, 72));
  view.rerender(<ForecastChart contestDate={day(-65)} logs={logs} predictions={predictions}
    sma7={logs.map(r => ({ date: r.log_date, value: 72 }))} />);
  expect(series().at(-1)?.date).toBe(day(30));
  expect(series().at(-1)?.forecast).toBeUndefined();
});

it("凡例は描画領域の外に置き、期間に合わせて予測の表示を切り替える", () => {
  render(<ForecastChart logs={[]} sma7={[]} predictions={[basePrediction]} />);
  const legend = screen.getByRole("list", { name: "グラフの凡例" });
  expect(screen.getByTestId("recharts-container")).not.toContainElement(legend);
  expect(legend).toHaveTextContent("NeuralProphet");
  for (const name of ["7日", "31日", "60日", "全体"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(legend.textContent?.includes("AI予測")).toBe(["全体", "60日"].includes(name));
  }
});

it("拡大は表示中の移動平均と目標を含め、期間別の標準縮尺に戻せる", () => {
  const date = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  render(<ForecastChart logs={[]} sma7={[{ date, value: 70.7 }]}
    predictions={[{ ...basePrediction, ds: date }]} goalWeight={65} />);
  const domain = () => screen.getByTestId("recharts-yaxis").textContent!.split(",").map(Number);
  const initial = domain();
  const toggle = screen.getByRole("button", { name: "縦軸を拡大" });
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(domain()[0]).toBeLessThan(65);
  expect(domain()[1]).toBeGreaterThan(70.7);
  fireEvent.click(screen.getByRole("button", { name: "7日" }));
  expect(domain()[0]).toBeGreaterThan(70);
  fireEvent.click(screen.getByRole("button", { name: "全体" }));
  fireEvent.click(toggle);
  expect(domain()).toEqual(initial);
});

const baseProps = {
  logs: [],
  sma7: [],
  predictions: [] as Prediction[],
};

// ─── テスト ─────────────────────────────────────────────────────────────────

describe("ForecastChart empty state", () => {
  it("predictions が空のとき empty state メッセージを表示する", () => {
    render(<ForecastChart {...baseProps} predictions={[]} />);
    expect(screen.getByText("予測データがありません")).toBeInTheDocument();
    expect(screen.getByText("予測が利用できるようになると、ここに推移が表示されます。")).toBeInTheDocument();
  });

  it("predictions が空のとき ResponsiveContainer を描画しない", () => {
    render(<ForecastChart {...baseProps} predictions={[]} />);
    expect(screen.queryByTestId("recharts-container")).not.toBeInTheDocument();
  });

  it("predictions が 1 件以上あるとき ResponsiveContainer を描画する", () => {
    render(<ForecastChart {...baseProps} predictions={[basePrediction]} />);
    expect(screen.getByTestId("recharts-container")).toBeInTheDocument();
  });

  it("predictions が 1 件以上あるとき empty state メッセージを表示しない", () => {
    render(<ForecastChart {...baseProps} predictions={[basePrediction]} />);
    expect(screen.queryByText("予測データがありません")).not.toBeInTheDocument();
  });
});
