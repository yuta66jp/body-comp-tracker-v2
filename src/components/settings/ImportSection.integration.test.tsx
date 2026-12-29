/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { importDailyLogs, revalidateAfterImport } from "@/app/actions/importDailyLogs";
import { fetchClientData } from "@/lib/clientData/fetchJson";
import { ImportSection } from "./ImportSection";

jest.mock("@/app/actions/importDailyLogs", () => ({
  importDailyLogs: jest.fn(), revalidateAfterImport: jest.fn(),
}));
jest.mock("@/lib/clientData/fetchJson", () => ({ fetchClientData: jest.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function renderImport() {
  const { container } = render(<ImportSection />);
  return (rows: string[]) => {
    const file = new File([["log_date,weight", ...rows].join("\n")], "logs.csv", { type: "text/csv" });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  };
}

const confirmName = "インポートを確認";
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(fetchClientData).mockResolvedValue([]);
  jest.mocked(importDailyLogs).mockImplementation(async rows => ({ ok: true, count: rows.length, skipped: 0 }));
  jest.mocked(revalidateAfterImport).mockResolvedValue({ ok: true });
});

async function reselect() {
  const a = deferred<{ log_date: string }[]>();
  const b = deferred<{ log_date: string }[]>();
  jest.mocked(fetchClientData).mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
  const select = renderImport();
  select(["2026-04-01,70"]);
  await waitFor(() => expect(fetchClientData).toHaveBeenCalledTimes(1));
  fireEvent.click(button("キャンセル"));
  select(["2026-04-02,71", "2026-04-03,72"]);
  await waitFor(() => expect(fetchClientData).toHaveBeenCalledTimes(2));
  return { a, b };
}

it.each(["A→B", "B→A", "B→A失敗"])("同名CSVの再選択後はBの照合・警告・行だけを使う（%s）", async order => {
  const { a, b } = await reselect();
  const pending = () => {
    expect(button("照合中...")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "実行する" })).toBeNull();
    expect(importDailyLogs).not.toHaveBeenCalled();
  };
  pending();
  if (order === "A→B") {
    await act(async () => a.resolve([]));
    pending();
  }
  await act(async () => b.resolve([{ log_date: "2026-04-02" }]));
  fireEvent.click(button(confirmName));
  if (order === "B→A") await act(async () => a.resolve([]));
  if (order === "B→A失敗") await act(async () => a.reject(new Error("旧ファイル失敗")));
  expect(screen.queryByText(/旧ファイル失敗/)).toBeNull();
  expect(screen.getByText("1 件の既存データが上書きされます")).toBeVisible();
  expect(screen.getByText(/新規 1 件の追加/)).toBeVisible();
  fireEvent.click(button("実行する"));
  await screen.findByText("2 件をインポートしました");
  expect(importDailyLogs).toHaveBeenCalledTimes(1);
  expect(importDailyLogs).toHaveBeenCalledWith([
    { log_date: "2026-04-02", weight: 71 }, { log_date: "2026-04-03", weight: 72 },
  ]);
});

it("新しい選択の照合に失敗したとき、以前の成功結果を使わせない", async () => {
  const { a, b } = await reselect();
  await act(async () => b.reject(new Error("Bの失敗")));
  await act(async () => a.resolve([{ log_date: "2026-04-01" }]));
  expect(screen.getByText(/Bの失敗/)).toBeVisible();
  expect(button(confirmName)).toBeDisabled();
  expect(importDailyLogs).not.toHaveBeenCalled();
});

it("Bが新規日のみなら、Aの遅い応答で上書き警告を出さない", async () => {
  const { a, b } = await reselect();
  await act(async () => b.resolve([]));
  await act(async () => a.resolve([{ log_date: "2026-04-01" }]));
  fireEvent.click(button(confirmName));
  expect(screen.getByText("2 件の新規データを追加します")).toBeVisible();
  expect(screen.getByText("既存データへの上書きはありません。")).toBeVisible();
});
