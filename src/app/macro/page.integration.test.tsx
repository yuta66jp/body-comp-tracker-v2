/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import MacroPage from "./page";
import { fetchActiveSeason } from "@/lib/queries/seasons";
import { dateRangeStr } from "@/lib/utils/date";
import type { MacroDailyLog } from "@/lib/supabase/types";
import { macroFixture } from "../../../e2e/macroFixture";

function plot() {
  return screen.queryAllByRole("button", { name: /の内訳・/ });
}

jest.mock("@/lib/queries/seasons", () => ({ fetchActiveSeason: jest.fn() }));
let mockTargets: import("@/lib/queries/settings").MacroTargetResult;
jest.mock("@/lib/queries/settings", () => ({
  fetchMacroTargets: async () => mockTargets,
}));

// ページから実際の読み取り関数までを通し、DBの絞り込み・並び順・上限だけを再現する。
let mockRows: MacroDailyLog[];
let mockError: { message: string } | null;
let mockStart: string;
const mockLte = jest.fn((_column: string, today: string) => ({
  order: () => ({
    limit: (limit: number) => ({
      data: mockRows.filter(row => row.log_date >= mockStart && row.log_date <= today)
        .sort((a, b) => b.log_date.localeCompare(a.log_date)).slice(0, limit),
      error: mockError,
    }),
  }),
}));
jest.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ from: () => ({ select: () => ({ gte: (_: string, start: string) => {
    mockStart = start;
    return { lte: mockLte };
  } }) }) }),
}));

function toggleList() {
  fireEvent.click(screen.getByRole("button", { name: "日別の内訳" }));
}

function period(n: number) {
  fireEvent.change(screen.getByRole("combobox", { name: "推移と日別内訳の期間" }), { target: { value: String(n) } });
}

function previousComparison() {
  fireEvent.click(screen.getByRole("button", { name: "前7日比" }));
}

function calorieSummary() {
  return screen.getByRole("group", { name: "カロリーの1日平均" });
}

function toggleDetails() {
  fireEvent.click(screen.getByRole("button", { name: "集計の詳細" }));
}

function row(log_date: string, calories = 2100): MacroDailyLog {
  return { log_date, calories, weight: 70, protein: 150, fat: 60, carbs: 240 };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(new Date("2026-12-29T14:59:59Z"));
  (fetchActiveSeason as jest.Mock).mockResolvedValue({ kind: "ok", data: null });
  mockTargets = { kind: "ok", calorieSource: "current", calories: 2100, protein: 150, fat: 60, carbs: 240 };
  mockRows = [];
  mockError = null;
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it("60件以上の予定があっても当日までの実績が週平均・グラフ・表に残る", async () => {
  mockRows = [
    ...dateRangeStr("2026-12-23", "2026-12-29").map(date => row(date)),
    ...dateRangeStr("2026-12-30", "2027-03-01").map(date => ({
      ...row(date, 2800), weight: 80, protein: 210, fat: 80, carbs: 310,
    })),
  ];
  render(await MacroPage());
  expect(mockLte).toHaveBeenCalledWith("log_date", "2026-12-29");
  expect(calorieSummary()).toHaveTextContent("2,100");
  expect(screen.queryByText(/2,800|12-30/)).not.toBeInTheDocument();
  expect(plot()).toHaveLength(7);
  expect(plot()[0]).toHaveAccessibleName(/2026\/12\/23/);
  expect(plot()[6]).toHaveAccessibleName(/2026\/12\/29/);
  fireEvent.click(plot()[6]!);
  const detail = screen.getByRole("region", { name: "選択日の栄養内訳" });
  expect(detail).toHaveTextContent("2,100 kcal");
  expect(detail).toHaveTextContent("150 g");
});

it("予定だけのときは実績なしと表示し、日本時間の翌日0時からその日の記録を含める", async () => {
  mockRows = [row("2026-12-30", 2800)];
  const view = render(await MacroPage());
  expect(screen.getByText(/この7日間に栄養の記録はありません/)).toBeVisible();
  expect(plot()).toHaveLength(0);
  jest.setSystemTime(new Date("2026-12-29T15:00:00Z"));
  view.rerender(await MacroPage());
  expect(calorieSummary()).toHaveTextContent("2,800");
});

it("欠測日を補わず、ホームと同じ7暦日の平均・食事記録日数と比較期間を表示する", async () => {
  mockRows = dateRangeStr("2026-12-22", "2026-12-30")
    .filter(date => date !== "2026-12-25")
    .map(date => row(date, date === "2026-12-22" || date === "2026-12-30" ? 2800 : 2100));
  render(await MacroPage());
  toggleDetails();
  expect(screen.getByText("12/23〜12/29").parentElement).toHaveTextContent("集計6日");
  expect(screen.getByText("12/16〜12/22").parentElement).toHaveTextContent("集計1日");
  const card = calorieSummary();
  expect(card).toHaveTextContent("2,100");
  previousComparison();
  expect(card).toHaveTextContent("前7日比−700 kcal");
  expect(screen.queryByText(/7記録日/)).not.toBeInTheDocument();
});

it("年またぎで選択週が空でも以前の栄養実績は日別に残す", async () => {
  jest.setSystemTime(new Date("2027-01-03T00:00:00Z"));
  mockRows = [row("2026-12-27", 2800)];
  render(await MacroPage());
  expect(screen.getByRole("navigation")).toHaveTextContent("2026/12/28 〜 2027/01/03");
  expect(screen.getByText(/この7日間に栄養の記録はありません/)).toBeVisible();
  expect(screen.queryByRole("group", { name: "カロリーの1日平均" })).not.toBeInTheDocument();
  period(14);
  toggleList();
  fireEvent.click(screen.getByRole("button", { name: "古い7日" }));
  expect(screen.getAllByText("2,800")[0]).toBeVisible();
});

it("増量開始前のログは週次評価から除き、グラフ・日次表には残す", async () => {
  (fetchActiveSeason as jest.Mock).mockResolvedValue({ kind: "ok", data: {
    id: 1, phase: "Bulk", startDate: "2026-12-20", monthlyPlanStartDate: "2026-12-28",
  } });
  mockRows = dateRangeStr("2026-12-27", "2026-12-29").map(date => ({
    ...row(date, date === "2026-12-27" ? 2800 : 2100), season_id: 1,
  }));
  render(await MacroPage());
  toggleDetails();
  expect(screen.getByText(/増量計画開始日（12\/28）/)).toBeVisible();
  expect(screen.getByText("12/23〜12/29").parentElement).toHaveTextContent("集計2日");
  expect(calorieSummary()).toHaveTextContent("2,100");
  previousComparison();
  expect(screen.getByText(/前7日の記録なし/)).toBeVisible();
  expect(plot()).toHaveLength(7);
  toggleList();
  expect(screen.getAllByText(/2,800/).length).toBeGreaterThan(0);
});

it("シーズン取得失敗時は週次評価を保留し、取得できた日次ログは表示する", async () => {
  (fetchActiveSeason as jest.Mock).mockResolvedValue({ kind: "error", message: "offline" });
  mockRows = [row("2026-12-29")];
  render(await MacroPage());
  expect(screen.getByText(/進行中のシーズンを確認できない/)).toBeVisible();
  expect(screen.queryByRole("group", { name: "カロリーの1日平均" })).not.toBeInTheDocument();
  expect(screen.getByText(/日別の内訳/)).toBeVisible();
  expect(plot()).toHaveLength(7);
});

it("取得エラーを実績なしと案内しない", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  mockError = { message: "offline" };
  render(await MacroPage());
  expect(screen.getByText(/取得中にエラー/)).toBeVisible();
  expect(screen.queryByText(/この7日間に栄養の記録はありません/)).not.toBeInTheDocument();
});
it("420kcalは入力中なら日次のみ、確定で週平均にも反映する", async () => {
  mockRows = dateRangeStr("2026-12-23", "2026-12-28").map(date => ({ ...row(date), nutrition_status: "confirmed" }));
  mockRows.push({ ...row("2026-12-29", 420), nutrition_status: "draft" });
  const view = render(await MacroPage());
  toggleDetails();
  expect(screen.getByText(/集計6日（確定6日）/)).toHaveTextContent("入力中1日は集計外");
  expect(calorieSummary()).toHaveTextContent("2,100");
  expect(screen.getAllByText("入力中")[0]).toBeVisible();
  expect(plot().at(-1)).toHaveAccessibleName(/入力中/);
  mockRows[6]!.nutrition_status = "confirmed";
  view.rerender(await MacroPage());
  expect(screen.getByText("集計7日（確定7日）")).toBeVisible();
  expect(calorieSummary()).toHaveTextContent("1,860");
});
it.each([["current", 2200, "-200"], ["legacy", 1800, "+200"]] as const)(
  "%s目標で週・日別の差が一致し、一部未設定でも他の差が残る", async (calorieSource, calories, diff) => {
    mockRows = [row("2026-12-29", 2000)];
    mockTargets = { ...mockTargets, calorieSource, calories, fat: null };
    render(await MacroPage());
    expect(calorieSummary()).toHaveTextContent(diff.replace("-", "−") + " kcal");
    toggleList();
    expect(screen.getByRole("table", { name: "日別の栄養" })).toHaveTextContent("目標差 " + diff.replace("-", "−") + " kcal");
    expect(Boolean(screen.queryByText(/旧設定の目標/))).toBe(calorieSource === "legacy");
    if (calorieSource === "legacy") expect(screen.getByText(/旧設定の目標/)).toHaveTextContent("1,800 kcal）は栄養ページのみ");
    expect(screen.getByText(/目標未設定/)).toBeVisible();
  }
);

it("目標取得エラーを未設定と誤認せず実績と比較を残す", async () => {
  mockRows = [row("2026-12-22", 1900), row("2026-12-29", 2000)];
  mockTargets = { kind: "error", calorieSource: null, calories: null, protein: null, fat: null, carbs: null };
  render(await MacroPage());
  expect(screen.getByText(/目標を取得できません/)).toBeVisible();
  expect(screen.queryByText(/未設定/)).not.toBeInTheDocument();
  const card = calorieSummary();
  expect(card).toHaveTextContent("2,000");
  previousComparison();
  expect(card).toHaveTextContent("前7日比+100 kcal");
});
async function week(end: string | string[]) {
  return MacroPage({ searchParams: Promise.resolve({ end }) });
}

it("7日ずつ移動し、前期間も再計算する。未来方向と直近へのリンクは最新週に出さない", async () => {
  jest.setSystemTime(new Date("2026-12-30T00:00Z"));
  mockRows = [row("2026-12-16", 1700), row("2026-12-23", 1800), row("2026-12-30", 2400)];
  const view = render(await MacroPage());
  expect(screen.getByRole("link", { name: "前の7日間" })).toHaveAttribute("href", "/macro?end=2026-12-23");
  expect(screen.getByRole("button", { name: "次の7日間" })).toBeDisabled();
  expect(screen.queryByText("直近へ")).not.toBeInTheDocument();
  view.rerender(await week("2026-12-23"));
  expect(screen.getByRole("navigation", { name: "集計期間" })).toHaveTextContent("12/17 〜 12/23");
  expect(screen.getByRole("link", { name: "次の7日間" })).toHaveAttribute("href", "/macro");
  expect(screen.getByRole("link", { name: "直近へ" })).toHaveAttribute("href", "/macro");
  toggleDetails();
  expect(screen.getByText("12/10〜12/16")).toBeVisible();
  previousComparison();
  expect(calorieSummary()).toHaveTextContent("前7日比+100 kcal");
  expect(mockLte).toHaveBeenLastCalledWith("log_date", "2026-12-23");
  expect(plot().at(-1)).toHaveAccessibleName(/2026\/12\/23/);
});

it("初回取得の範囲外も読み直し、空の週も移動できる", async () => {
  mockRows = [row("2025-12-31", 1700)];
  const view = render(await week("2026-01-02"));
  expect(screen.getByRole("navigation")).toHaveTextContent("2025/12/27 〜 2026/01/02");
  expect(calorieSummary()).toHaveTextContent("1,700");
  view.rerender(await week("2025-12-26"));
  expect(screen.getByRole("link", { name: "次の7日間" })).toHaveAttribute("href", "/macro?end=2026-01-02");
  expect(screen.queryByRole("group", { name: "カロリーの1日平均" })).not.toBeInTheDocument();
});

it.each(["2027-01-01", "2026-02-30", "abc", ["2026-12-01", "2026-12-02"]].map(end => ({ end })))(
  "未来日・不正・複数の末日 $end は今日に戻す", async ({ end }) => {
    render(await week(end));
    expect(mockLte).toHaveBeenCalledWith("log_date", "2026-12-29");
    expect(screen.getByRole("button", { name: "次の7日間" })).toBeDisabled();
  }
);
it("体重のみなら空の推移を出さず週移動を残す", async () => {
  mockRows = [row("2026-12-29", 0)];
  render(await MacroPage());
  expect(screen.getByText(/この7日間に栄養の記録はありません/)).toBeVisible();
  expect(screen.getByRole("link", { name: "前の7日間" })).toBeVisible();
  expect(screen.queryByText(/日別の内訳/)).not.toBeInTheDocument();
  expect(plot()).toHaveLength(0);
  expect(screen.queryByText(/食事を記録|編集|確定する/)).not.toBeInTheDocument();
});

it("入力中だけなら対象外と分かるようにし、日別に620 kcalを残す", async () => {
  mockRows = [{ ...row("2026-12-29", 620), nutrition_status: "draft" }];
  render(await MacroPage());
  expect(screen.getByText(/集計0日。入力中/)).toBeVisible();
  expect(screen.queryByRole("group", { name: "カロリーの1日平均" })).not.toBeInTheDocument();
  toggleList();
  expect(screen.getAllByText("620")[0]).toBeVisible();
  expect(screen.getAllByText(/週平均の対象外/)[0]).toBeVisible();
});

it("カロリーだけの日、個別0g、内訳の一部欠損では判明した値を残す", async () => {
  mockRows = [
    { ...row("2026-12-29", 1800), protein: null, fat: null, carbs: null },
    { ...row("2026-12-28"), protein: 0, fat: null, nutrition_status: "confirmed" },
  ];
  render(await MacroPage());
  toggleList();
  expect(screen.getAllByText("旧記録")[0]).toBeVisible();
  expect(screen.getAllByText("確定済み")[0]).toBeVisible();
  expect(screen.getByRole("table")).toHaveTextContent("P 0 g");
  expect(calorieSummary()).toHaveTextContent("1,950");
  expect(plot()).toHaveLength(7);
});
it("初期は体重を隠し、詳細で各対象日・換算熱量と平均体重の変化を確認できる", async () => {
  mockRows = [
    { ...row("2026-12-22"), weight: 72.4 },
    { ...row("2026-12-28"), weight: 72, protein: null },
    { ...row("2026-12-29", 2000), weight: 72, fat: 50, carbs: 200 },
  ];
  render(await MacroPage());
  expect(screen.queryByText(/平均体重/)).not.toBeInTheDocument();
  toggleDetails();
  expect(screen.getByText("平均体重").parentElement).toHaveTextContent("72.4 kg（1日） → 72.0 kg（2日） -0.55%");
  expect(screen.getByText(/PFC由来は平均1,850 kcal/)).toHaveTextContent("対象1日");
  expect(screen.getByRole("rowheader", { name: "タンパク質" }).parentElement).toHaveTextContent("1日");
  expect(screen.getByRole("rowheader", { name: "カロリー" }).parentElement).toHaveTextContent("2日");
  toggleDetails();
  expect(screen.queryByText(/平均体重/)).not.toBeInTheDocument();
});

it("体重だけの週も測定回数を確認でき、前期間が未測定なら率を出さない", async () => {
  mockRows = [row("2026-12-29", 0)];
  render(await MacroPage());
  toggleDetails();
  expect(screen.getByText("平均体重").parentElement).toHaveTextContent("未測定 → 70.0 kg（1日） 変化率は比較できません");
});
it("4項目を丸め前の平均で比較し、PCとスマホの比較軸・詳細を同期する", async () => {
  mockTargets = { ...mockTargets, calories: 2200, protein: 160, fat: 60, carbs: 255 };
  mockRows = [
    { ...row("2026-12-22", 2000), protein: 141, fat: 62, carbs: 219 },
    { ...row("2026-12-29", 2028.2), protein: 140, fat: 64.25, carbs: 219.25 },
  ];
  render(await MacroPage());
  const summaries = screen.getAllByRole("group", { name: /の1日平均$/ });
  expect(summaries).toHaveLength(4);
  ["−172 kcal", "−20 g", "+4.3 g", "−35.8 g"].forEach((v, i) => expect(summaries[i]).toHaveTextContent("目標差" + v));
  previousComparison();
  toggleDetails();
  toggleDetails();
  ["+28 kcal", "−1 g", "+2.3 g", "+0.3 g"].forEach((v, i) => expect(summaries[i]).toHaveTextContent("前7日比" + v));
  const mobile = screen.getByRole("combobox", { name: "平均の比較対象" });
  expect(mobile).toHaveValue("前7日比");
  fireEvent.change(mobile, { target: { value: "目標差" } });
  expect(calorieSummary()).toHaveTextContent("目標差−172 kcal");
  expect(screen.getByRole("button", { name: "目標差" })).toHaveAttribute("aria-pressed", "true");
});
it("PFCは3項目が揃う日の熱量比のみを表示し、0%の名前と開閉状態を保つ", async () => {
  mockRows = [
    { ...row("2026-12-28"), protein: null },
    { ...row("2026-12-29"), protein: 0, fat: 10, carbs: 0 },
  ];
  const view = render(await MacroPage());
  const button = screen.getByRole("button", { name: "PFCバランス" });
  expect(button).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByLabelText("PFCの熱量比")).toHaveTextContent("タンパク質0%脂質100%炭水化物0%");
  expect(screen.getByText("対象")).toHaveTextContent("対象1日");
  expect(screen.queryByText(/重量比|バランス良好/)).not.toBeInTheDocument();
  mockRows = [{ ...row("2026-12-28"), protein: null }];
  view.rerender(await MacroPage());
  expect(screen.queryByLabelText("PFCの熱量比")).not.toBeInTheDocument();
  expect(screen.getByText(/熱量比を算出できません/)).toBeVisible();
});
it("推移と日別は同じ暦日を使い、週を動かしても選択日数を維持する", async () => {
  jest.setSystemTime(new Date("2026-12-30T00:00Z"));
  mockRows = [row("2026-11-01", 900), row("2026-12-23", 1800), row("2026-12-30", 2000)];
  const view = render(await MacroPage());
  expect(screen.queryByRole("navigation", { name: "日別のページ" })).not.toBeInTheDocument();
  for (const [n, start] of [[7, "12-24"], [14, "12-17"], [30, "12-01"], [60, "11-01"]] as const) {
    period(n);
    expect(plot()).toHaveLength(n);
    expect(plot()[0]?.getAttribute("aria-label")).toContain("2026/" + start.replace("-", "/"));
    expect(calorieSummary()).toHaveTextContent("2,000");
  }
  toggleList();
  const older = screen.getByRole("button", { name: "古い7日" });
  for (let i = 1; i < 9; i++) fireEvent.click(older);
  expect(older).toBeDisabled();
  expect(screen.getByText("9 / 9 ページ")).toBeVisible();
  expect(screen.getByRole("button", { name: /2026\/11\/01.*を表示/ })).toBeVisible();
  expect(screen.getAllByRole("row")).toHaveLength(5);
  view.rerender(await week("2026-12-23"));
  expect(screen.getByText("1 / 9 ページ")).toBeVisible();
  expect(plot().at(-1)).toHaveAccessibleName(/2026\/12\/23/);
  expect(plot()).toHaveLength(60);
  period(7);
  expect(screen.queryByRole("navigation", { name: "日別のページ" })).not.toBeInTheDocument();
});
it("日別の選択は指標を切り替えても維持し、閉じたら棒に戻る", async () => {
  jest.setSystemTime(new Date("2026-12-30T00:00Z"));
  mockTargets = { ...mockTargets, calories: 2200 };
  mockRows = [
    { ...row("2026-12-29", 2043), protein: 132, fat: 75, carbs: 210 },
    { ...row("2026-12-30", 620), nutrition_status: "draft" },
  ];
  render(await MacroPage());
  const bar = screen.getByRole("button", { name: /12\/29.*の内訳/ });
  const panel = () => screen.queryByRole("region", { name: "選択日の栄養内訳" });
  expect(panel()).not.toBeInTheDocument();
  fireEvent.click(bar);
  expect(panel()).toHaveTextContent("2,043 kcal");
  for (const value of ["132 g", "75 g", "210 g"]) expect(panel()).toHaveTextContent(value);
  const metric = screen.getByRole("combobox", { name: "推移を表示する指標" });
  fireEvent.change(metric, { target: { value: "fat" } });
  expect(panel()).toHaveTextContent("目標 60 g（目標差 +15 g）");
  fireEvent.change(metric, { target: { value: "calories" } });
  fireEvent.keyDown(bar, { key: "ArrowRight" });
  expect(panel()).toHaveTextContent("入力中（週集計外）");
  expect(panel()).toHaveTextContent("目標まで 1,580 kcal");
  expect(screen.getByRole("button", { name: "翌日" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "前日" }));
  expect(bar).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "選択日の詳細を閉じる" }));
  expect(panel()).not.toBeInTheDocument();
  expect(bar).toHaveFocus();
});

it("欠測日を飛ばさず選択し、期間外への短縮・週移動で解除する", async () => {
  mockRows = [row("2026-12-29"), row("2026-12-22")];
  const view = render(await MacroPage());
  period(14);
  fireEvent.click(screen.getByRole("button", { name: /12\/16.*の内訳/ }));
  expect(screen.getByRole("button", { name: "前日" })).toBeDisabled();
  expect(screen.getByRole("region", { name: "選択日の栄養内訳" })).toHaveTextContent("栄養の記録はありません");
  period(7);
  expect(screen.queryByRole("button", { name: "前日" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /12\/28.*の内訳/ }));
  period(14);
  expect(screen.getByRole("button", { name: "前日" })).toBeVisible();
  view.rerender(await week("2026-12-22"));
  expect(screen.queryByRole("button", { name: "前日" })).not.toBeInTheDocument();
});
it("グラフと日別の選択は双方向に同期し、一覧の展開は利用者が決める", async () => {
  mockRows = [row("2026-12-22", 1800), row("2026-12-29")];
  render(await MacroPage());
  period(14);
  const last = screen.getByRole("button", { name: /12\/29.*の内訳/ });
  fireEvent.click(last);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  toggleList();
  fireEvent.click(screen.getByRole("button", { name: "古い7日" }));
  fireEvent.click(screen.getByRole("button", { name: /12\/22.*を表示/ }));
  expect(screen.getByRole("button", { name: /12\/22.*の内訳/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("region", { name: "選択日の栄養内訳" })).toHaveTextContent("1,800 kcal");
  fireEvent.click(screen.getByRole("button", { name: "翌日" }));
  expect(screen.getByText("1 / 2 ページ")).toBeVisible();
  expect(screen.getByRole("button", { name: /12\/23.*を表示/ })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(last);
  expect(screen.getByRole("button", { name: /12\/29.*を表示/ })).toHaveAttribute("aria-pressed", "true");
  toggleList();
  expect(screen.getByRole("region", { name: "選択日の栄養内訳" })).toHaveTextContent("2,100 kcal");
});
it("一覧だけを絞り込み、対象外の選択日には別の行を割り当てない", async () => {
  mockRows = dateRangeStr("2026-12-16", "2026-12-29").map(date => ({
    ...row(date), protein: date === "2026-12-29" ? 150 : 140,
  }));
  render(await MacroPage());
  period(14);
  expect(screen.queryByRole("combobox", { name: "日別の絞り込み" })).not.toBeInTheDocument();
  toggleList();
  const filter = (value: string) => fireEvent.change(screen.getByLabelText("日別の絞り込み"), { target: { value } });
  const selected = screen.getByRole("button", { name: /12\/29.*の内訳/ });
  fireEvent.click(selected);
  fireEvent.click(screen.getByRole("button", { name: "古い7日" }));
  filter("タンパク質が目標未満");
  expect(screen.getByText("13件")).toBeVisible();
  expect(screen.getByText("1 / 2 ページ")).toBeVisible();
  expect(screen.queryByRole("button", { name: /を表示/, pressed: true })).not.toBeInTheDocument();
  expect(selected).toHaveAttribute("aria-pressed", "true");
  expect(calorieSummary()).toHaveTextContent("2,100");
  filter("入力中");
  expect(screen.getByText(/該当する日はありません/)).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "絞り込みを解除" }));
  expect(screen.getByText("14件")).toBeVisible();
  expect(screen.getByRole("button", { name: /12\/29.*を表示/ })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "古い7日" }));
  period(7);
  expect(screen.getByText("7件")).toBeVisible();
  expect(screen.queryByRole("navigation", { name: "日別のページ" })).not.toBeInTheDocument();
});
it("通常表示で補足や選択日は閉じたまま、平均4項目と推移を閲覧できる", async () => {
  mockRows = [row("2026-12-29")];
  render(await MacroPage());
  for (const name of ["集計の詳細", "PFCバランス", "日別の内訳"]) {
    expect(screen.getByRole("button", { name })).toHaveAttribute("aria-expanded", "false");
  }
  expect(screen.getAllByRole("group", { name: /の1日平均$/ })).toHaveLength(4);
  expect(screen.getByRole("group", { name: "カロリー（kcal）の日別推移" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "選択日の栄養内訳" })).not.toBeInTheDocument();
  expect(screen.queryByText(/平均体重/)).not.toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
it("共通例の実グラフ・週平均・集計根拠・選択日・日別の絞り込みが一致する", async () => {
  jest.setSystemTime(new Date("2026-12-30T00:00Z"));
  mockRows = macroFixture("2026-12-30");
  mockTargets = { ...mockTargets, calories: 2200, protein: 160, carbs: 255 };
  render(await MacroPage());
  expect(calorieSummary()).toHaveTextContent("2,028 kcal目標差−172 kcal");
  expect(screen.getByLabelText("PFCの熱量比")).toHaveTextContent("タンパク質28%脂質29%炭水化物43%");
  toggleDetails();
  expect(screen.getByText(/PFC由来は平均2,015 kcal/)).toHaveTextContent("対象4日");
  expect(screen.getByRole("rowheader", { name: "タンパク質" }).parentElement).toHaveTextContent("4日");
  expect(screen.getByRole("rowheader", { name: "カロリー" }).parentElement).toHaveTextContent("5日");
  toggleDetails();
  fireEvent.click(screen.getByRole("button", { name: /12\/29.*の内訳/ }));
  const metric = screen.getByRole("combobox", { name: "推移を表示する指標" });
  fireEvent.change(metric, { target: { value: "fat" } });
  expect(screen.getByRole("region", { name: "選択日の栄養内訳" })).toHaveTextContent("目標差 +15 g");
  toggleList();
  fireEvent.change(screen.getByLabelText("日別の絞り込み"), { target: { value: "入力中" } });
  expect(screen.getByRole("table")).toHaveTextContent("620 kcal");
  expect(screen.getByRole("table")).not.toHaveTextContent("1,580");
  expect(plot()).toHaveLength(7);
  expect(screen.queryByRole("link", { name: /食事|編集|確定/ })).not.toBeInTheDocument();
});

it("同じ食事の週・推移・選択日は熱量比で一致し、記録kcalを変更しない", async () => {
  mockRows = dateRangeStr("2026-12-23", "2026-12-29").map(date => ({
    ...row(date, 2000), protein: 150, fat: 50, carbs: 200,
  }));
  render(await MacroPage());
  fireEvent.change(screen.getByLabelText("推移を表示する指標"), { target: { value: "ratio" } });
  expect(screen.getByLabelText("PFCの熱量比")).toHaveTextContent("タンパク質33%脂質24%炭水化物43%");
  expect(screen.getByRole("group", { name: "PFC熱量比（%）の日別推移" })).toBeVisible();
  fireEvent.click(plot().at(-1)!);
  const detail = screen.getByRole("region", { name: "選択日の栄養内訳" });
  expect(detail).toHaveTextContent("2,000 kcal");
  expect(detail).toHaveTextContent("タンパク質 33% 脂質 24% 炭水化物 43%");
  expect(screen.queryByText(/重量比/)).not.toBeInTheDocument();
});
