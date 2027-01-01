/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { toJstDateStr, addDaysStr } from "@/lib/utils/date";
import { mapToAppSettings } from "@/lib/domain/settings";
import TdeePage from "./page";

const day = toJstDateStr();
const mockRaw = jest.fn();
const mockSettings = jest.fn();
const mockEnriched = jest.fn();
const mockSeason = jest.fn();
jest.mock("./actions", () => ({ loadTdeeHistory: jest.fn() }));
jest.mock("@/lib/queries/dailyLogs", () => ({
  fetchTdeeDailyLogs: () => mockRaw(),
  fetchLatestUpdatedAt: async () => null,
}));
jest.mock("@/lib/queries/settings", () => ({ fetchSettings: () => mockSettings() }));
jest.mock("@/lib/queries/seasons", () => ({ fetchSeasons: () => mockSeason(), selectActiveSeason: () => ({ kind: "ok", data: null }) }));
jest.mock("@/lib/queries/analytics", () => ({ fetchEnrichedLogs: () => mockEnriched() }));
jest.mock("@/components/tdee/TdeeRefreshButton", () => ({ TdeeRefreshButton: () => <button>表示を更新</button> }));
jest.mock("@/components/tdee/TdeeDetailChart", () => ({ TdeeDetailChart: () => <div>グラフ表示</div> }));

const failure = { kind: "error", message: "internal detail" };
const ok = (data: unknown) => ({ kind: "ok", data });
const payload = (status: string, count: number) => ({
  availability: { status, lastUpdatedDate: day, staleDays: null },
  rows: Array.from({ length: count }, (_, i) => ({
    log_date: addDaysStr(day, i - count + 1), weight_sma7: 72, tdee_estimated: 2650,
    avg_tdee_7d: i >= 2 ? 2570 : null, avg_tdee_14d: i >= 6 ? 2650 : null,
  })),
});

beforeEach(() => {
  mockRaw.mockReturnValue(ok([{ log_date: day, weight: 72, calories: 2200, nutrition_status: "confirmed" }]));
  mockSeason.mockReturnValue(ok([]));
  mockSettings.mockReturnValue(ok(mapToAppSettings([])));
  mockEnriched.mockReturnValue(payload("fresh", 11));
});

it.each([true, false])("無効な日を含む期間は収支を保留する（旧形式 %s）", async legacy => {
  const input = payload("fresh", 14);
  mockRaw.mockReturnValue(ok(input.rows.map(row => ({
    log_date: row.log_date, weight: 73, calories: 2300, nutrition_status: "confirmed",
  }))));
  mockEnriched.mockReturnValue({ ...input, rows: input.rows.map((row, i) => i < 7 ? row : {
    ...row, tdee_estimated: legacy ? -786 : null, tdee_invalid: !legacy,
    avg_tdee_14d: legacy ? 757 : 2650, avg_tdee_7d: legacy ? -786 : null,
  }) });
  render(await TdeePage());
  expect(screen.getByRole("group", { name: "エネルギー収支" })).toHaveTextContent("—");
  expect(screen.getByText("判定保留")).toBeVisible();
  expect(document.body).toHaveTextContent("収支と信頼度の判定を保留");
  expect(document.body).not.toHaveTextContent(/信頼度 高|1,543|786|757/);
});

it("前日までの収支を日付付きで示し、食事の事後編集があれば非表示", async () => {
  const yesterday = addDaysStr(day, -1)!;
  const input = payload("fresh", 14);
  mockEnriched.mockReturnValue({ ...input, rows: input.rows.slice(0, -1).map(row => ({
    ...row, avg_calories_7d: 2200,
  })) });
  const meal = { log_date: yesterday, weight: 72, calories: 2200, nutrition_status: "confirmed" };
  mockRaw.mockReturnValueOnce(ok([meal]));
  const view = render(await TdeePage());
  const balance = () => screen.getByRole("group", { name: "エネルギー収支" });
  expect(balance()).toHaveTextContent("−450");
  expect(document.body).toHaveTextContent("本日分は集計待ちです。この時点の摂取量と収支を表示しています。");
  expect(document.body).toHaveTextContent("保存済みの結果を読み直します");
  mockRaw.mockReturnValueOnce(ok([{ ...meal, calories: 2100 }]));
  view.rerender(await TdeePage());
  expect(balance()).toHaveTextContent("—");
  expect(document.body).not.toHaveTextContent("この時点の摂取量と収支");
});

it("正常0件は空の表示にし、計算前と区別する", async () => {
  mockRaw.mockReturnValueOnce(ok([]));
  mockEnriched.mockReturnValue(payload("unavailable", 0));
  const view = render(await TdeePage());
  expect(screen.getByText("記録なし")).toBeInTheDocument();
  expect(screen.queryByText("グラフ表示")).toBeNull();
  view.rerender(await TdeePage());
  expect(screen.getByText("計算前")).toBeInTheDocument();
  expect(document.body).toHaveTextContent("2,200");
});

it("推定4/14日なら収支保留、摂取量は残る", async () => {
  mockEnriched.mockReturnValue(payload("fresh", 4));
  render(await TdeePage());
  expect(screen.getByText("データ収集中")).toBeInTheDocument();
  expect(document.body).toHaveTextContent("現在は4日分");
  expect(document.body).toHaveTextContent("2,200");
});

it.each(["raw", "settings", "estimate", "season", "all"])("部分取得失敗 %s を記録なしと区別し、再試行で回復", async target => {
  if (target === "raw" || target === "all") mockRaw.mockReturnValueOnce(failure);
  if (target === "settings" || target === "all") mockSettings.mockReturnValueOnce(failure);
  if (target === "estimate" || target === "all") mockEnriched.mockReturnValueOnce(payload("error", 0));
  if (target === "season" || target === "all") mockSeason.mockReturnValueOnce(failure);
  const view = render(await TdeePage());
  expect(screen.getByText("取得失敗")).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/記録なし|internal detail|NaN/);
  if (target === "estimate") expect(document.body).toHaveTextContent("2,200");
  else if (target !== "all") expect(document.body).toHaveTextContent("2,650");
  else expect(screen.queryByText("グラフ表示")).toBeNull();
  view.rerender(await TdeePage());
  expect(screen.queryByText("取得失敗")).toBeNull();
  expect(document.body).toHaveTextContent("2,650");
});

it.each([["stale", "再計算待ち"], ["unknown", "反映状況不明"]])("更新状態 %s はヘッダーに1か所だけ", async (status, label) => {
  mockEnriched.mockReturnValue(payload(status, 11));
  render(await TdeePage());
  expect(screen.getAllByText(label)).toHaveLength(1);
  expect(screen.getByText("前回の推定")).toBeVisible();
  expect(document.body).not.toHaveTextContent(/バッチ|実測 TDEE|NaN|undefined/);
});

it("旧形式では実際に推定できた日から平均し、保存済みの未算出や未来の行では補完しない", async () => {
  const input = payload("fresh", 14);
  const rows = input.rows.map(({ log_date, weight_sma7, tdee_estimated }) => ({ log_date, weight_sma7, tdee_estimated }));
  const future = { log_date: addDaysStr(day, 1), tdee_estimated: 4100, avg_tdee_14d: 4100, weight_sma7: 73 };
  mockEnriched.mockReturnValueOnce({ ...input, rows: [...rows, future] });
  const view = render(await TdeePage());
  const tdee = () => screen.getByRole("group", { name: "推定TDEE" });
  const balance = () => screen.getByRole("group", { name: "エネルギー収支" });
  expect(tdee()).toHaveTextContent("2,650");
  expect(balance()).toHaveTextContent("−450");
  mockEnriched.mockReturnValueOnce({ ...input, rows: [...rows.slice(0, -1), { ...rows.at(-1), avg_tdee_14d: null }, future] });
  view.rerender(await TdeePage());
  expect(tdee()).toHaveTextContent("—");
  expect(balance()).toHaveTextContent("—");
  expect(document.body).not.toHaveTextContent("4,100");
});
