/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { dateRangeStr } from "@/lib/utils/date";
import type { TimelineSource } from "@/lib/utils/tdeeTimeline";
import { loadTdeeHistory } from "@/app/tdee/actions";
import { TdeeExplorer } from "./TdeeExplorer";

jest.mock("@/app/tdee/actions", () => ({ loadTdeeHistory: jest.fn() }));

const today = "2026-12-30";
const dates = dateRangeStr("2026-10-01", today);
const source: TimelineSource = {
  today, phase: "Cut", season: null, theoretical: 2561, fresh: true,
  logs: dates.map(log_date => ({ log_date, weight: 72, calories: 2200 })),
  estimates: dates.map(log_date => ({
    log_date, weight_sma7: 72, tdee_estimated: 2600, avg_tdee_14d: 2650, avg_tdee_7d: 2600,
  })),
};
const change = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "グラフと日別の表示期間" }), { target: { value } });

it("期間は初期30日。先の全期間リクエストで後から選んだ14日間を上書きしない", async () => {
  let finish!: () => void;
  (loadTdeeHistory as jest.Mock).mockReturnValueOnce(new Promise(resolve => {
    finish = () => resolve({ kind: "error" });
  }));
  render(<TdeeExplorer source={source} />);
  expect(screen.getByRole("combobox", { name: "グラフと日別の表示期間" })).toHaveValue("30");
  change("all");
  expect(screen.getByText("履歴を読み込み中…")).toBeInTheDocument();
  change("14");
  await act(async () => finish());
  expect(screen.getByRole("combobox", { name: "グラフと日別の表示期間" })).toHaveValue("14");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("取得失敗時は全期間と誤認させず再試行する", async () => {
  (loadTdeeHistory as jest.Mock).mockResolvedValueOnce({ kind: "error" })
    .mockResolvedValueOnce({ kind: "ok", data: [{ log_date: "2020-05-01", calories: 2000, weight: 72 }, ...source.logs] });
  render(<TdeeExplorer source={source} />);
  change("all");
  fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
  expect(await screen.findByText(/2020[-/]0?5[-/]0?1/)).toBeInTheDocument();
});
