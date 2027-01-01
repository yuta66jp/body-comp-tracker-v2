/** @jest-environment jsdom */

import { fireEvent, render, screen, within } from "@testing-library/react";
import { MacroKpiCards } from "./MacroKpiCards";
import { MacroDayDetail } from "./MacroDayDetail";
import { calcDailyMacro, calcMacroKpi, calcMacroDiff } from "@/lib/utils/calcMacro";
import { filterMacroDays } from "./macroDayFilter";
import { MacroDailyTable } from "./MacroDailyTable";

const row = { log_date: "2026-12-29", weight: 70, calories: 2043, protein: 0, fat: null, carbs: 210 };
const days = calcDailyMacro([row, { ...row, log_date: "2026-12-30", calories: 620, nutrition_status: "draft" }], 3, "2026-12-30").reverse();
const props = {
  filter: "すべての日" as const, onFilter: jest.fn(),
  days, targets: { kind: "ok" as const, calorieSource: "current" as const, calories: 2200, protein: 160, fat: 60, carbs: 255 }, selected: null, page: 0,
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
it("目標未満は確定と旧記録から個別0gを含めて抽出する。増量の週次対象外は日別に残す", () => {
  const data = calcDailyMacro([140, 150, 0, 160, 50, null, -1].map((protein, i) => ({
    ...row, protein, log_date: "2026-12-" + (20 + i), season_id: 1,
    nutrition_status: i === 4 ? "draft" : i === 1 ? null : "confirmed",
  })), 8, "2026-12-27", { id: 1, phase: "Bulk", startDate: "2026-12-22", monthlyPlanStartDate: null });
  expect(filterMacroDays(data, "タンパク質が目標未満", 160).map(d => d.protein)).toEqual([140, 150, 0]);
  expect(filterMacroDays(data, "確定済み・旧記録", 160)).toHaveLength(6);
  expect(filterMacroDays(data, "確定済み・旧記録", 160)[0]?.excluded).toBe("増量開始前");
  expect(filterMacroDays(data, "週平均に採用した日", 160).map(d => d.date))
    .toEqual(["12-22", "12-23", "12-25", "12-26"]);
  expect(filterMacroDays(data, "未記録", 160)).toHaveLength(1);
  expect(filterMacroDays(data, "入力中", 160)).toHaveLength(1);
});

it("計画前の確定食事は状態で探せるが週平均には入らない。長期表示でも選択週の7日だけを採用", () => {
  const plan = { id: 1, phase: "Bulk" as const, startDate: "2027-01-02", monthlyPlanStartDate: null };
  const past = calcDailyMacro([row], 7, row.log_date, plan);
  expect(filterMacroDays(past, "確定済み・旧記録", null)).toHaveLength(1);
  expect(filterMacroDays(past, "週平均に採用した日", null)).toHaveLength(0);
  const all = calcDailyMacro([row, { ...row, log_date: "2026-12-22" }], 30, row.log_date);
  expect(filterMacroDays(all.reverse(), "週平均に採用した日", null).map(d => d.fullDate)).toEqual([row.log_date]);
  render(<MacroDailyTable {...props} weekLabel={null} />);
  expect(screen.getByRole("option", { name: "週平均に採用した日" })).toBeDisabled();
});

it.each(["ok", "error"] as const)("目標なし（%s）では目標未満だけ選択不可にする", kind => {
  render(<MacroDailyTable {...props} targets={{ ...props.targets, kind, protein: null }} />);
  expect(screen.getByRole("option", { name: "タンパク質が目標未満" })).toBeDisabled();
  expect(screen.getByRole("option", { name: "入力中" })).toBeEnabled();
  expect(screen.getByText(/絞り込みは使えません/)).toHaveTextContent(kind === "ok" ? "未設定" : "取得できない");
});

it("日別と平均は最後に丸め、目標差と前週差は元の摂取量から表示する", () => {
  const targets = { ...props.targets, calories: 21, protein: 1 };
  const intake = { ...row, calories: 20.8, protein: 0.8, fat: 0.000001, carbs: 0 };
  const kpi = calcMacroKpi([intake, { ...intake, log_date: "2026-12-22", calories: 20.45, protein: 0.751 }], intake.log_date);
  const data = calcDailyMacro([intake], 1, intake.log_date);
  render(<>
    <MacroKpiCards kpi={kpi} targets={targets} days={data} diff={calcMacroDiff(kpi.weekly, targets)} emptyReason="" />
    <MacroDailyTable {...props} days={data} targets={targets} />
    <MacroDayDetail day={data[0]!} targets={targets} metric="protein" first last move={jest.fn()} close={jest.fn()} />
  </>);
  const energy = screen.getByRole("group", { name: "カロリーの1日平均" });
  const protein = screen.getByRole("group", { name: "タンパク質の1日平均" });
  expect(energy).toHaveTextContent("21 kcal");
  expect(energy).toHaveTextContent("−(<1) kcal");
  expect(protein).toHaveTextContent("0.8 g");
  expect(protein).toHaveTextContent("−0.2 g");
  expect(screen.getByRole("table")).toHaveTextContent("P 0.8 gF <0.1 gC 0 g");
  expect(screen.getByRole("region", { name: "選択日の栄養内訳" })).toHaveTextContent("目標差 −0.2 g");
  fireEvent.click(screen.getByRole("button", { name: "前7日比" }));
  expect(energy).toHaveTextContent("+(<1) kcal");
  expect(protein).toHaveTextContent("+(<0.1) g");
  fireEvent.change(screen.getByRole("combobox", { name: "平均の比較対象" }), { target: { value: "目標差" } });
  expect(protein).toHaveTextContent("−0.2 g");
});
