/** @jest-environment jsdom */
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { saveDailyLog } from "@/app/actions/saveDailyLog";
import { fetchClientData } from "@/lib/clientData/fetchJson";
import { toJstDateStr } from "@/lib/utils/date";
import { useDailyLogs, useDailyLogByDate } from "@/lib/hooks/useDailyLogs";
import { MealLogger } from "./MealLogger";

jest.mock("@/app/actions/saveDailyLog", () => ({ saveDailyLog: jest.fn() }));
jest.mock("@/lib/clientData/fetchJson", () => ({ fetchClientData: jest.fn() }));

const past = "2020-01-01";
const today = toJstDateStr();
const weight = () => screen.getByLabelText("体重 (kg)");
const edit = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "保存" }));
const discard = () => fireEvent.click(screen.getByRole("button", { name: "破棄して日付を変更" }));
const flush = async () => { await act(async () => { jest.advanceTimersByTime(20); }); };

function setup() {
  const cache = new Map();
  const rows = new Map<string, number | null>([[past, 71], [today, 70]]);
  const row = (date: string) => ({ log_date: date, weight: rows.get(date) });
  (fetchClientData as jest.Mock).mockImplementation(async (url: string) => {
    const date = new URL(url, "http://localhost").searchParams.get("date");
    return date ? (rows.has(date) ? row(date) : null) : [row(today)];
  });
  (saveDailyLog as jest.Mock).mockImplementation(async ({ log_date, weight }) => {
    rows.set(log_date, weight);
    return { ok: true };
  });
  return () => render(<SWRConfig value={{ provider: () => cache }}><MealLogger sidebar /></SWRConfig>);
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it("一覧外の体重を日付切替・再表示・60秒経過後にも最新値で表示する", async () => {
  const open = setup();
  const view = open();
  await flush();
  edit("日付", past);
  await flush();
  expect(weight()).toHaveValue(71);
  edit("体重 (kg)", "70.8");
  save();
  await flush();
  expect(weight()).toHaveValue(70.8);
  edit("日付", today);
  edit("日付", past);
  await flush();
  expect(weight()).toHaveValue(70.8);
  view.unmount();
  open();
  edit("日付", past);
  await flush();
  expect(weight()).toHaveValue(70.8);
  act(() => jest.advanceTimersByTime(60_001));
  edit("日付", today);
  edit("日付", past);
  await flush();
  expect(weight()).toHaveValue(70.8);
});

it("一覧内・新規日・明示的消去を反映し、失敗時はキャッシュを変更しない", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  setup()();
  await flush();
  edit("体重 (kg)", "68");
  save();
  await flush();
  expect(weight()).toHaveValue(68);
  edit("日付", "2020-01-02");
  await flush();
  edit("体重 (kg)", "65");
  save();
  await flush();
  expect(weight()).toHaveValue(65);
  fireEvent.click(screen.getByRole("button", { name: "体重を削除予定にする" }));
  save();
  await flush();
  expect(weight()).toHaveValue(null);
  edit("日付", past);
  await flush();
  (saveDailyLog as jest.Mock).mockResolvedValueOnce({ ok: false, message: "失敗" });
  edit("体重 (kg)", "63");
  save();
  await flush();
  edit("日付", today);
  expect(weight()).toHaveValue(63);
  discard();
  edit("日付", past);
  await flush();
  expect(weight()).toHaveValue(71);
});

it("保存の応答前に別日へ移動しても保存した日だけを再取得する", async () => {
  setup()();
  await flush();
  edit("日付", past);
  await flush();
  let finish!: () => void;
  const commit = (saveDailyLog as jest.Mock).getMockImplementation()!;
  (saveDailyLog as jest.Mock).mockImplementationOnce((input) =>
    new Promise((resolve) => { finish = () => resolve(commit(input)); }));
  edit("体重 (kg)", "69");
  save();
  edit("日付", today);
  discard();
  edit("メモ", "編集中");
  finish();
  await flush();
  expect(screen.getByLabelText("メモ")).toHaveValue("編集中");
  edit("日付", past);
  discard();
  await flush();
  expect(weight()).toHaveValue(69);
});
it("カロリーを変えずに状態だけを保存しても一覧と日付別の両キャッシュを更新する", async () => {
  let status = "draft";
  (fetchClientData as jest.Mock).mockImplementation(async (url: string) => {
    const row = { log_date: past, calories: 420, nutrition_status: status };
    return url.includes("&date=") ? row : [row];
  });
  const cache = new Map();
  const { result } = renderHook(() => ({ list: useDailyLogs(), day: useDailyLogByDate(past, true) }), {
    wrapper: ({ children }) => <SWRConfig value={{ provider: () => cache }}>{children}</SWRConfig>,
  });
  await flush();
  expect(result.current.day.data?.nutrition_status).toBe("draft");
  status = "confirmed";
  await act(async () => { await Promise.all([result.current.list.mutate(), result.current.list.invalidateDate(past)]); });
  expect(result.current.day.data?.nutrition_status).toBe("confirmed");
  expect(result.current.list.data?.[0]?.nutrition_status).toBe("confirmed");
});
