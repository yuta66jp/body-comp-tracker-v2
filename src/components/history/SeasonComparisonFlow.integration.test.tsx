// @jest-environment jest-environment-jsdom

import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { SeasonHistoryExplorer } from "./SeasonHistoryExplorer";
import { buildSeasonFixture, type SeasonFixtureScene } from "./seasonComparisonFixtures";

jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock("@/app/history/actions", () => ({ updateCompletedSeason: jest.fn() }));

function show(scene: SeasonFixtureScene) {
  return render(<SeasonHistoryExplorer {...buildSeasonFixture(scene)} seasonsUnavailable={scene === "error"} />);
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const table = () => within(screen.getByRole("table", { name: /の比較$/ }));
const row = (name: string) => table().getByRole("row", { name: new RegExp(name) });
const slider = () => screen.getByRole("slider");
const summary = () => screen.queryByLabelText("2シーズンの比較要約");

// グラフの系列と選択点を実際の描画結果で照合する。線の座標や描画順には依存しない。
function series() {
  return Array.from(slider().parentElement!.querySelectorAll("g > title")).map((title) => ({
    name: title.textContent,
    point: !!title.parentElement!.querySelector("svg[x]"),
    line: title.parentElement!.querySelector("path")?.getAttribute("d"),
  }));
}

it("同じ推移は同じ日までの7日で一致し、未到来の値を作らない", () => {
  show("equal");
  expect(slider()).toHaveAttribute("aria-valuetext", "大会30日前");
  expect(table().getAllByText("70.3")).toHaveLength(2);
  expect(table().getByText("0.0")).toBeVisible();
  expect(series().every((s) => s.point)).toBe(true);
  click("当日");
  expect(slider()).toHaveAttribute("aria-valuetext", "大会当日");
  expect(row("2026 夏")).toHaveTextContent("未到来");
  expect(series().some((s) => s.point)).toBe(false);
});

it("30日前の指標変更でグラフと表が切り替わり、基準を交換すると差が反転する", () => {
  show("mock");
  const weight = series().find((s) => s.name === "2026 夏");
  expect(weight?.point).toBe(true);
  expect(row("2026 夏")).toHaveTextContent("70.8");
  expect(row("2025 夏")).toHaveTextContent("70.0+0.8");
  fireEvent.click(screen.getByText("集計期間・測定日数"));
  expect(screen.getByText(/測定 6日/)).toBeVisible();
  expect(screen.getByText(/測定 7日/)).toBeVisible();
  click("目標まで");
  expect(row("2025 夏")).toHaveTextContent("−0.2");
  expect(summary()).toHaveTextContent(/2\.8 kg.*−0\.2 kg/);
  expect(series().find((s) => s.name === "2026 夏")?.line).not.toEqual(weight?.line);
  fireEvent.change(screen.getByRole("combobox", { name: "基準シーズン" }), { target: { value: "5" } });
  expect(slider()).toHaveAttribute("aria-valuetext", "大会30日前");
  expect(row("2026 夏")).toHaveTextContent("+0.2");
  expect(summary()).toHaveTextContent(/3\.0 kg.*\+0\.2 kg/);
  click("体重");
  expect(row("2026 夏")).toHaveTextContent("−0.8");
  click("14日前");
  expect(screen.getByRole("table", { name: "大会14日前の比較" })).toBeVisible();
  expect(row("2026 夏")).not.toHaveTextContent("70.8");
});

it("52日目は両方とも46〜52日目。過去の53〜56日目や未来の入力を使わない", () => {
  show("bulk");
  expect(slider()).toHaveAttribute("aria-valuetext", "第8週（52日目）");
  expect(row("2026 冬")).toHaveTextContent("71.8");
  expect(row("2025 冬")).toHaveTextContent("70.8+1.0");
  fireEvent.click(screen.getByText("集計期間・測定日数"));
  for (const year of [2025, 2026]) {
    expect(screen.getByText(`${year}-12-16 〜 ${year}-12-22`)).toBeVisible();
  }
  click("開始比");
  expect(table().getAllByText("+1.8")).toHaveLength(2);
  expect(table().getByText("0.0")).toBeVisible();
});

it("未所属ログの件数と除外を示し、減量期の2件比較では選択時点の基準値と差の向きを示す", () => {
  render(<SeasonHistoryExplorer {...buildSeasonFixture("default")} unassignedLogCount={1234} />);
  expect(summary()).not.toBeInTheDocument();
  click("減量期 6");
  click("30日前");
  expect(screen.getByText("シーズン未所属の日次ログが 1234 件（比較対象外）")).toBeVisible();
  expect(summary()).toHaveTextContent("基準70.8 kg");
  expect(summary()).toHaveTextContent("差（基準 − 比較先）");
  expect(summary()).toHaveTextContent("+0.8 kg");
  click("全6件");
  expect(summary()).not.toBeInTheDocument();
});

it("単独→2件→任意→全件、凡例からの非表示・復帰で線と行を同期する", () => {
  show("default");
  expect(series().map((s) => s.name)).toEqual(["2026 冬"]);
  expect(screen.getByText("あと2.2 kg")).toBeVisible();
  const phase = screen.getByRole("button", { name: "減量期 6" });
  phase.focus();
  fireEvent.click(phase);
  expect(phase).toHaveFocus();
  expect(series()).toHaveLength(2);
  click("複数選択");
  expect(series()).toHaveLength(4);
  const panel = within(screen.getByRole("group", { name: "表示するシーズン" }));
  fireEvent.click(panel.getByRole("checkbox", { name: "2022 秋" }));
  click("閉じる");
  expect(series().some((s) => s.name === "2022 秋")).toBe(true);
  expect(row("2022 秋")).toHaveTextContent("67.8");
  click("全6件");
  expect(series()).toHaveLength(6);
  expect(row("2024 秋")).toHaveTextContent("71.2−0.4");
  click("2024 秋を非表示");
  expect(series().some((s) => s.name === "2024 秋")).toBe(false);
  expect(row("2024 秋")).toHaveTextContent("非表示");
  expect(row("2024 秋")).not.toHaveTextContent("71.2");
  click("2024 秋を表示");
  expect(series()).toHaveLength(6);
  click("増量期 1");
  expect(series()).toHaveLength(1);
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

it("同名・一部欠測・最終目標未設定でも他の比較を消さない", () => {
  show("long");
  click("全7件");
  click("30日前");
  const names = series().map((s) => s.name);
  expect(new Set(names).size).toBe(7);
  expect(names.filter((name) => name?.startsWith("同名の大会"))).toHaveLength(2);
  expect(row("決勝大会")).toHaveTextContent("記録なし");
  expect(series().find((s) => s.name?.startsWith("決勝大会"))?.point).toBe(false);
  click("目標まで");
  expect(row("2023 夏")).toHaveTextContent("未設定");
  expect(row("2022 秋")).toHaveTextContent("2.8");
  click("体重");
  expect(row("2023 夏")).toHaveTextContent("72.6");
});

it.each(["missing", "empty", "error"] as const)("実測なし・未登録・取得失敗で案内を分ける (%s)", (scene) => {
  show(scene);
  const link = screen.queryByRole("link", { name: /設定から/ });
  if (scene === "empty") expect(link).toBeVisible();
  else expect(link).toBeNull();
  if (scene === "error") expect(screen.getByText(/履歴を読み込めません/)).toBeVisible();
  if (scene === "missing") {
    expect(screen.getByText(/ホームで体重を記録/)).toBeVisible();
    expect(screen.queryByText("79.9 kg")).not.toBeInTheDocument();
  }
  expect(screen.queryByRole("table", { name: /の比較$/ })).not.toBeInTheDocument();
});

it("共通の記録が1点もなければ全体の不足を伝え、欠測を0として差を出さない", () => {
  const fixture = buildSeasonFixture("mock");
  const records = fixture.records.map((r) => r.season.id === 6 ? { ...r, logs: [] } : r);
  render(<SeasonHistoryExplorer {...fixture} records={records} />);
  expect(screen.getByText(/全シーズンで記録がそろう時点がありません/)).toBeVisible();
  expect(row("2026 夏")).toHaveTextContent("記録なし");
  expect(row("2025 夏")).toHaveTextContent("—");
});
