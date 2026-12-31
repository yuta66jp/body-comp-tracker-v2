/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { dateRangeStr } from "@/lib/utils/date";
import type { TimelineSource } from "@/lib/utils/tdeeTimeline";
import { loadTdeeHistory } from "@/app/tdee/actions";
import { TdeeExplorer } from "./TdeeExplorer";

jest.mock("recharts", () => ({ ResponsiveContainer: () => null }));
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
const dailyToggle = () => screen.getByRole("button", { name: "日別の内訳" });

it("長い前シーズンの初回取得中も日別を開いたままにし、取得後はその期間の先頭ページを表示する", async () => {
  const previous = {
    id: 1, phase: "Cut", status: "completed", startDate: "2026-01-01", endDate: "2026-09-30", monthlyPlanStartDate: null,
  } as const;
  (loadTdeeHistory as jest.Mock).mockResolvedValueOnce({
    kind: "ok", data: [{ log_date: previous.endDate, weight: 70, calories: 1890 }, ...source.logs],
  });
  render(<TdeeExplorer source={{ ...source, seasons: [previous] }} />);
  fireEvent.click(dailyToggle());
  fireEvent.keyDown(screen.getByRole("slider"), { key: "Home" });
  expect(screen.getByText("5 / 5")).toBeVisible();
  change("previous");
  expect(dailyToggle()).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("region", { name: "選択日の詳細" })).toBeNull();
  expect(await screen.findByRole("table")).toHaveTextContent("1,890 kcal");
  expect(screen.getByText("2026-09-24〜2026-09-30")).toBeVisible();
  expect(screen.getByRole("button", { name: "新しい日" })).toBeDisabled();
});

it.each([false, true])("全期間の取得完了で閉じた日別を開かない（取得中に閉じる %s）", async closeDuringLoad => {
  (loadTdeeHistory as jest.Mock).mockResolvedValueOnce({ kind: "ok", data: source.logs });
  render(<TdeeExplorer source={source} />);
  if (closeDuringLoad) fireEvent.click(dailyToggle());
  change("all");
  if (closeDuringLoad) fireEvent.click(dailyToggle());
  await screen.findByText("2026-10-01〜2026-12-30");
  expect(dailyToggle()).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("table")).toBeNull();
});

it("期間は初期30日。先の全期間リクエストで後から選んだ14日間を上書きしない", async () => {
  let finish!: () => void;
  (loadTdeeHistory as jest.Mock).mockReturnValueOnce(new Promise(resolve => {
    finish = () => resolve({ kind: "error" });
  }));
  render(<TdeeExplorer source={source} />);
  expect(screen.getByRole("combobox", { name: "グラフと日別の表示期間" })).toHaveValue("30");
  fireEvent.click(dailyToggle());
  change("all");
  expect(screen.getByText("履歴を読み込み中…")).toBeInTheDocument();
  change("14");
  await act(async () => finish());
  expect(screen.getByRole("combobox", { name: "グラフと日別の表示期間" })).toHaveValue("14");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(dailyToggle()).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("1 / 2")).toBeVisible();
});

it("取得失敗時は全期間と誤認させず再試行する", async () => {
  (loadTdeeHistory as jest.Mock).mockResolvedValueOnce({ kind: "error" })
    .mockResolvedValueOnce({ kind: "ok", data: [{ log_date: "2020-05-01", calories: 2000, weight: 72 }, ...source.logs] });
  render(<TdeeExplorer source={source} />);
  fireEvent.click(dailyToggle());
  change("all");
  const retry = await screen.findByRole("button", { name: "再試行" });
  expect(dailyToggle()).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByText(/2020[-/]0?5[-/]0?1/)).toBeInTheDocument();
  expect(screen.getByRole("table")).toBeVisible();
});

it("初期2本、TDEE推移、設定の追加系列を切り替え、期間は維持", () => {
  render(<TdeeExplorer source={source} />);
  expect(screen.getByText("推定TDEE 14日平均")).toBeVisible();
  expect(screen.getByText("摂取 7日平均")).toBeVisible();
  expect(screen.queryByText("日別の推定TDEE")).toBeNull();
  change("14");
  fireEvent.click(screen.getByRole("button", { name: "TDEE推移" }));
  expect(screen.getByText("推定TDEE 7日平均")).toBeVisible();
  expect(screen.queryByText("摂取 7日平均")).toBeNull();
  const toggle = screen.getByRole("button", { name: "グラフの表示設定" });
  fireEvent.click(toggle);
  fireEvent.click(screen.getByLabelText("日別の推定TDEE"));
  fireEvent.click(screen.getByLabelText(/設定値からの推定/));
  fireEvent.click(toggle);
  expect(screen.getByText("日別の推定TDEE")).toBeVisible();
  expect(screen.getByText("設定値からの推定")).toBeVisible();
  expect(screen.getByRole("combobox", { name: "グラフと日別の表示期間" })).toHaveValue("14");
});

it("収支では補助線を隠し、戻ると選択を保持する", () => {
  render(<TdeeExplorer source={source} />);
  fireEvent.click(screen.getByRole("button", { name: "グラフの表示設定" }));
  fireEvent.click(screen.getByLabelText("日別の推定TDEE"));
  fireEvent.click(screen.getByRole("button", { name: "エネルギー収支" }));
  expect(screen.queryByLabelText("グラフの表示設定")).toBeNull();
  expect(screen.getByText(/摂取7日平均 − 推定TDEE14日平均/)).toBeVisible();
  expect(screen.getByText("方向未判定")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "消費と摂取" }));
  expect(screen.getByText("日別の推定TDEE")).toBeVisible();
});

it("選択を固定し、入力中の日別を平均から区別。両端・解除・種類と期間の変更", () => {
  const logs = source.logs.map(row => row.log_date === today ? { ...row, calories: 620, nutrition_status: "draft" as const } : row);
  render(<TdeeExplorer source={{ ...source, logs }} />);
  const seek = screen.getByRole("slider");
  expect(screen.queryByRole("region", { name: "選択日の詳細" })).toBeNull();
  fireEvent.keyDown(seek, { key: "End" });
  const detail = screen.getByRole("region", { name: "選択日の詳細" });
  expect(detail).toHaveTextContent("摂取 620 kcal");
  expect(detail).toHaveTextContent("日別収支 —");
  expect(detail).toHaveTextContent("−450");
  expect(screen.getByRole("button", { name: "翌日" })).toBeDisabled();
  fireEvent.keyDown(seek, { key: "ArrowLeft" });
  expect(detail).toHaveTextContent("2026/12/29");
  fireEvent.click(screen.getByRole("button", { name: "TDEE推移" }));
  expect(detail).toHaveTextContent("推定TDEE・7日平均");
  fireEvent.keyDown(seek, { key: "Home" });
  expect(screen.getByRole("button", { name: "前日" })).toBeDisabled();
  fireEvent.keyDown(seek, { key: "Escape" });
  expect(seek).toHaveFocus();
  expect(detail).not.toBeInTheDocument();
  fireEvent.keyDown(seek, { key: "Enter" });
  change("14");
  expect(screen.queryByRole("region", { name: "選択日の詳細" })).toBeNull();
});

it("日別7日送りと選択が境界を越えて同期し、閉じると日付へ戻れる", async () => {
  render(<TdeeExplorer source={source} />);
  const list = screen.getByRole("button", { name: "日別の内訳" });
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.keyDown(screen.getByRole("slider"), { key: "Home" });
  fireEvent.click(list);
  expect(screen.getByText("5 / 5")).toBeVisible();
  expect(screen.getAllByRole("row")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "過去の日" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "新しい日" }));
  const row = screen.getByRole("button", { name: /12\/3.*の詳細/ });
  fireEvent.click(row);
  expect(row).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("region", { name: "選択日の詳細" })).toHaveTextContent("12/3");
  fireEvent.click(screen.getByRole("button", { name: "前日" }));
  expect(screen.getByText("5 / 5")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "日付の選択を解除" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /12\/2.*の詳細/ })).toHaveFocus());
  change("14");
  expect(screen.getByText("1 / 2")).toBeVisible();
  expect(screen.getByRole("button", { name: "新しい日" })).toBeDisabled();
});

it("読み上げには日付と現在の系列の値を含め、表示設定の解除で選択日を失わない", () => {
  render(<TdeeExplorer source={source} />);
  const seek = screen.getByRole("slider");
  fireEvent.keyDown(seek, { key: "End" });
  expect(seek.getAttribute("aria-valuetext")).toMatch(/12\/30.*2,650.*2,200/);
  const settings = screen.getByRole("button", { name: "グラフの表示設定" });
  fireEvent.click(settings);
  fireEvent.keyDown(screen.getByLabelText("日別の推定TDEE"), { key: "Escape" });
  expect(settings).toHaveFocus();
  expect(settings).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(screen.getByRole("button", { name: "エネルギー収支" }));
  expect(seek.getAttribute("aria-valuetext")).toContain("平均収支 −450 kcal/日");
  expect(screen.getByRole("region", { name: "選択日の詳細" })).toHaveTextContent("方向未判定");
});
