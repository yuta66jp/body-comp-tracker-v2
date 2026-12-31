/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TdeeKpiCard } from "./TdeeKpiCard";

const props = {
  phase: "Cut" as const, avgTdee14d: 2650, avgTdee: 2540, theoreticalTdee: 2561,
  avgCalories: 2200, balance: -450, today: "2026-12-30",
  errors: { raw: false, estimate: false, settings: false, season: false },
  evidence: { start: "2026-12-17", end: "2026-12-30", weightDays: 7, foodDays: 6, pairedDays: 6, estimatedDays: 11,
    draft: 1, legacy: 1, confirmed: 5, confidence: { level: "high" as const, reason: "記録が揃っています。" } },
  theoreticalWeightChange: -0.44, measuredWeightChange: -0.37, interpretation: "参考値です。",
};

it("初期は3指標だけ。補助情報は展開時に読める", () => {
  render(<TdeeKpiCard {...props} />);
  expect(screen.getAllByRole("group")).toHaveLength(3);
  expect(screen.getAllByText("kcal/日")).toHaveLength(3);
  expect(screen.getByText("信頼度 高")).toBeVisible();
  expect(screen.getByText("消費が摂取を上回っています")).toBeVisible();
  for (const [label, value] of [["推定TDEE", "2,650"], ["平均摂取", "2,200"], ["エネルギー収支", "−450"]] as const) {
    expect(within(screen.getByRole("group", { name: label })).getByText(value)).toBeVisible();
  }
  const button = screen.getByRole("button", { name: "集計の詳細" });
  expect(button).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText(/2,561/)).toBeNull();
  fireEvent.click(button);
  expect(screen.getByText(/2,561/)).toBeVisible();
  expect(screen.getByText(/2,540/)).toBeVisible();
  expect(screen.getByText("11/14日")).toBeVisible();
  expect(screen.getAllByText("6/7日")).toHaveLength(2);
  expect(screen.getByText("7/7日")).toBeVisible();
  expect(screen.getByText(/入力中の1日は集計外/)).toHaveTextContent("旧記録1日を含みます");
  expect(screen.getByText("12/17〜12/30")).toBeVisible();
  expect(screen.getByText("12/24〜12/30")).toBeVisible();
  expect(screen.getByText(/記録が揃っています/)).toBeVisible();
  fireEvent.click(button);
  expect(screen.queryByText(/2,561/)).toBeNull();
});

it("未算出は保留、7日平均・設定推定では補完しない", () => {
  render(<TdeeKpiCard {...props} avgTdee14d={null} balance={null} evidence={{ ...props.evidence, confidence: { level: "pending", reason: "不足" } }} />);
  expect(screen.getAllByText("—")).toHaveLength(2);
  expect(screen.getByText("判定保留")).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/NaN|undefined|実測 TDEE|ほぼ均衡/);
});

it("増量期と均衡、前回の推定を区別する", () => {
  const view = render(<TdeeKpiCard {...props} phase="Bulk" avgCalories={2890} balance={240} />);
  expect(screen.getByText("+240")).toHaveClass("text-emerald-700");
  expect(screen.getByText("摂取が消費を上回っています")).toBeInTheDocument();
  view.rerender(<TdeeKpiCard {...props} balance={75} />);
  expect(screen.getByText("収支はほぼ均衡")).toBeInTheDocument();
  view.rerender(<TdeeKpiCard {...props} evidence={{ ...props.evidence, confidence: { level: "previous", reason: "未反映" } }} />);
  expect(screen.getByText("前回の収支を表示中")).toBeInTheDocument();
});
