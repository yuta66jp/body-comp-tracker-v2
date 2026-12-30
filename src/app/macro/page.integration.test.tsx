/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import MacroPage from "./page";
import { dateRangeStr } from "@/lib/utils/date";
import type { MacroDailyLog } from "@/lib/supabase/types";
import { MacroStackedChart } from "@/components/macro/MacroStackedChart";

jest.mock("@/components/macro/MacroStackedChart", () => ({ MacroStackedChart: jest.fn(() => null) }));
jest.mock("@/lib/queries/settings", () => ({
  fetchSettings: async () => ({ kind: "ok", data: { currentPhase: "Cut" } }),
  fetchMacroTargets: async () => ({ calories: 2100, protein: 150, fat: 60, carbs: 240, calTarget: 2100 }),
}));

// ページから実際の読み取り関数までを通し、DBの絞り込み・並び順・上限だけを再現する。
let mockRows: MacroDailyLog[];
let mockError: { message: string } | null;
const mockLte = jest.fn((_column: string, today: string) => ({
  order: () => ({
    limit: (limit: number) => ({
      data: mockRows.filter(row => row.log_date <= today)
        .sort((a, b) => b.log_date.localeCompare(a.log_date)).slice(0, limit),
      error: mockError,
    }),
  }),
}));
jest.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ from: () => ({ select: () => ({ lte: mockLte }) }) }),
}));

function row(log_date: string, calories = 2100): MacroDailyLog {
  return { log_date, calories, weight: 70, protein: 150, fat: 60, carbs: 240 };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(new Date("2026-12-29T14:59:59Z"));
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
  expect(data).toHaveLength(7);
  expect(data[6]).toMatchObject({ fullDate: "2026-12-29", calories: 2100, protein: 150 });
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

it("取得エラーを実績なしと案内しない", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  mockError = { message: "offline" };
  render(await MacroPage());
  expect(screen.getByText(/取得中にエラー/)).toBeVisible();
  expect(screen.queryByText(/今日までの実績はまだありません/)).not.toBeInTheDocument();
});
