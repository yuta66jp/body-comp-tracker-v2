/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import MacroPage from "./page";
import { fetchActiveSeason } from "@/lib/queries/seasons";
import { dateRangeStr } from "@/lib/utils/date";
import type { MacroDailyLog } from "@/lib/supabase/types";
import { MacroStackedChart } from "@/components/macro/MacroStackedChart";

jest.mock("@/components/macro/MacroStackedChart", () => ({ MacroStackedChart: jest.fn(() => null) }));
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
  expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent("2,100");
  expect(screen.queryByText(/2,800|12-30/)).not.toBeInTheDocument();
  const data = (MacroStackedChart as jest.Mock).mock.calls[0][0].data;
  expect(data).toHaveLength(60);
  expect(data[0]).toMatchObject({ fullDate: "2026-10-31", calories: null });
  expect(data[59]).toMatchObject({ fullDate: "2026-12-29", calories: 2100, protein: 150 });
});

it("予定だけのときは実績なしと表示し、日本時間の翌日0時からその日の記録を含める", async () => {
  mockRows = [row("2026-12-30", 2800)];
  const view = render(await MacroPage());
  expect(screen.getByText(/今日までの実績はまだありません/)).toBeVisible();
  expect(MacroStackedChart).not.toHaveBeenCalled();
  jest.setSystemTime(new Date("2026-12-29T15:00:00Z"));
  view.rerender(await MacroPage());
  expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent("2,800");
});

it("欠測日を補わず、ホームと同じ7暦日の平均・食事記録日数と比較期間を表示する", async () => {
  mockRows = dateRangeStr("2026-12-22", "2026-12-30")
    .filter(date => date !== "2026-12-25")
    .map(date => row(date, date === "2026-12-22" || date === "2026-12-30" ? 2800 : 2100));
  render(await MacroPage());
  expect(screen.getByText("12/23〜12/29").parentElement).toHaveTextContent("集計6日");
  expect(screen.getByText("12/16〜12/22").parentElement).toHaveTextContent("集計1日");
  const card = screen.getByText("週平均カロリー").parentElement;
  expect(card).toHaveTextContent("2,100");
  expect(card).toHaveTextContent("前週比 -700 kcal");
  expect(screen.queryByText(/7記録日/)).not.toBeInTheDocument();
});

it("年またぎで今週の記録がない場合は前週の値を流用せず、年と記録日数を示す", async () => {
  jest.setSystemTime(new Date("2027-01-03T00:00:00Z"));
  mockRows = [row("2026-12-27", 2800)];
  render(await MacroPage());
  expect(screen.getByText("2026/12/28〜2027/01/03").parentElement).toHaveTextContent("集計0日");
  expect(screen.getByText("2026/12/21〜2026/12/27").parentElement).toHaveTextContent("集計1日");
  const card = screen.getByText("週平均カロリー").parentElement;
  expect(card).toHaveTextContent("今週のデータなし");
  expect(card).not.toHaveTextContent("2,800");
  expect(card).not.toHaveTextContent("前週比");
});

it("増量開始前のログは週次評価から除き、グラフ・日次表には残す", async () => {
  (fetchActiveSeason as jest.Mock).mockResolvedValue({ kind: "ok", data: {
    id: 1, phase: "Bulk", startDate: "2026-12-20", monthlyPlanStartDate: "2026-12-28",
  } });
  mockRows = dateRangeStr("2026-12-27", "2026-12-29").map(date => ({
    ...row(date, date === "2026-12-27" ? 2800 : 2100), season_id: 1,
  }));
  render(await MacroPage());
  expect(screen.getByText(/増量計画開始日（12\/28）/)).toBeVisible();
  expect(screen.getByText("12/23〜12/29").parentElement).toHaveTextContent("集計2日");
  expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent("2,100");
  expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent("前週データなし");
  expect((MacroStackedChart as jest.Mock).mock.calls[0][0].data).toHaveLength(60);
  expect(screen.getAllByText(/2,800/).length).toBeGreaterThan(0);
});

it("シーズン取得失敗時は週次評価を保留し、取得できた日次ログは表示する", async () => {
  (fetchActiveSeason as jest.Mock).mockResolvedValue({ kind: "error", message: "offline" });
  mockRows = [row("2026-12-29")];
  render(await MacroPage());
  expect(screen.getByText(/進行中のシーズンを確認できない/)).toBeVisible();
  expect(screen.queryByText("週平均カロリー")).not.toBeInTheDocument();
  expect(screen.getByText(/日次栄養内訳/)).toBeVisible();
  expect(MacroStackedChart).toHaveBeenCalled();
});

it("取得エラーを実績なしと案内しない", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  mockError = { message: "offline" };
  render(await MacroPage());
  expect(screen.getByText(/取得中にエラー/)).toBeVisible();
  expect(screen.queryByText(/今日までの実績はまだありません/)).not.toBeInTheDocument();
});
it("420kcalは入力中なら日次のみ、確定で週平均にも反映する", async () => {
  mockRows = dateRangeStr("2026-12-23", "2026-12-28").map(date => ({ ...row(date), nutrition_status: "confirmed" }));
  mockRows.push({ ...row("2026-12-29", 420), nutrition_status: "draft" });
  const view = render(await MacroPage());
  expect(screen.getByText(/集計6日（確定6日）/)).toHaveTextContent("入力中1日は集計外");
  expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent("2,100");
  expect(screen.getAllByText("入力中")[0]).toBeVisible();
  expect(screen.getByText(/日次グラフと表/)).toBeVisible();
  mockRows[6]!.nutrition_status = "confirmed";
  view.rerender(await MacroPage());
  expect(screen.getByText("集計7日（確定7日）")).toBeVisible();
  expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent("1,860");
});
it.each([["current", 2200, "-200"], ["legacy", 1800, "+200"]] as const)(
  "%s目標で週・日別の差が一致し、一部未設定でも他の差が残る", async (calorieSource, calories, diff) => {
    mockRows = [row("2026-12-29", 2000)];
    mockTargets = { ...mockTargets, calorieSource, calories, fat: null };
    render(await MacroPage());
    expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent(diff + " kcal");
    expect(screen.getAllByText("(" + diff + ")")).toHaveLength(2);
    expect(Boolean(screen.queryByText(/旧設定の目標/))).toBe(calorieSource === "legacy");
    expect(screen.getByText(/目標: 未設定/)).toBeVisible();
  }
);

it("目標取得エラーを未設定と誤認せず実績と比較を残す", async () => {
  mockRows = [row("2026-12-22", 1900), row("2026-12-29", 2000)];
  mockTargets = { kind: "error", calorieSource: null, calories: null, protein: null, fat: null, carbs: null };
  render(await MacroPage());
  expect(screen.getByText(/目標を取得できません/)).toBeVisible();
  expect(screen.queryByText(/未設定/)).not.toBeInTheDocument();
  const card = screen.getByText("週平均カロリー").parentElement;
  expect(card).toHaveTextContent("2,000");
  expect(card).toHaveTextContent("前週比 +100 kcal");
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
  expect(screen.getByText("12/10〜12/16")).toBeVisible();
  expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent("前週比 +100 kcal");
  expect(mockLte).toHaveBeenLastCalledWith("log_date", "2026-12-23");
  expect((MacroStackedChart as jest.Mock).mock.calls.at(-1)[0].data.at(-1).fullDate).toBe("2026-12-23");
});

it("初回取得の範囲外も読み直し、空の週も移動できる", async () => {
  mockRows = [row("2025-12-31", 1700)];
  const view = render(await week("2026-01-02"));
  expect(screen.getByRole("navigation")).toHaveTextContent("2025/12/27 〜 2026/01/02");
  expect(screen.getByText("週平均カロリー").parentElement).toHaveTextContent("1,700");
  view.rerender(await week("2025-12-26"));
  expect(screen.getByRole("link", { name: "次の7日間" })).toHaveAttribute("href", "/macro?end=2026-01-02");
  expect(screen.queryByText("週平均カロリー")).not.toBeInTheDocument();
});

it.each(["2027-01-01", "2026-02-30", "abc", ["2026-12-01", "2026-12-02"]].map(end => ({ end })))(
  "未来日・不正・複数の末日 $end は今日に戻す", async ({ end }) => {
    render(await week(end));
    expect(mockLte).toHaveBeenCalledWith("log_date", "2026-12-29");
    expect(screen.getByRole("button", { name: "次の7日間" })).toBeDisabled();
  }
);
