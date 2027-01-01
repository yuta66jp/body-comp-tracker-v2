/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { importDailyLogs, revalidateAfterImport } from "@/app/actions/importDailyLogs";
import { AUTH_REQUIRED_MESSAGE } from "@/lib/auth/actionErrors";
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
  return (rows: string[], header = "log_date,weight") => {
    const file = new File([[header, ...rows].join("\n")], "logs.csv", { type: "text/csv" });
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

it("照合に失敗したときは内部の文言を表示せず再試行を案内する", async () => {
  jest.mocked(fetchClientData).mockRejectedValueOnce(new Error("internal-detail"));
  renderImport()(["2026-04-01,70"]);
  expect(await screen.findByText(/時間をおいて再試行/)).toBeVisible();
  expect(screen.queryByText(/internal-detail/)).toBeNull();
  expect(importDailyLogs).not.toHaveBeenCalled();
});

it("上書き対象日と合計は同日重複を除き、確認から戻ってキャンセルしても書き込まない", async () => {
  jest.mocked(fetchClientData).mockResolvedValueOnce([{ log_date: "2026-04-02" }]);
  const select = renderImport();
  select(["2026-04-01,70", "2026-04-02,71", "2026-04-03,72", "2026-04-02,73"]);
  fireEvent.click(await screen.findByRole("button", { name: confirmName }));
  expect(screen.getByText(/上書き対象日/)).toHaveTextContent("2026-04-02");
  expect(screen.getByText(/新規 2 件の追加/)).toBeVisible();
  expect(screen.getByRole("cell", { name: "73" })).toBeVisible();
  expect(screen.queryByRole("cell", { name: "71" })).toBeNull();
  expect(button("3件を取り込む")).toBeEnabled();
  fireEvent.click(button("確認に戻る"));
  fireEvent.click(button("キャンセル"));
  await waitFor(() => expect(screen.getByLabelText("CSV ファイルを選択")).toHaveFocus());
  expect(importDailyLogs).not.toHaveBeenCalled();
});

it("通常列だけなら対象外の警告を出さず、派生値の扱いを区別する", async () => {
  const select = renderImport();
  expect(screen.getByText(/Google Health の9列.*出力専用/)).toBeVisible();
  select(["2026-04-01,70,chest,true"], "log_date,weight,training_type,leg_flag");
  await screen.findByRole("button", { name: confirmName });
  expect(screen.getByText("取り込む列（3）").parentElement).toHaveTextContent("log_date、weight、training_type");
  expect(screen.getByText(/leg_flag .*CSV の値は使いません/)).toBeVisible();
  expect(screen.queryByText(/取り込まない列/)).toBeNull();
});

it("確認前から別名の対応先と出力専用・未対応列を表示し、対応列のみ取り込む", async () => {
  const select = renderImport();
  select(["2026-04-01,70,確認用,460,x,y,z"], '\uFEFFdate,Weight (kg),memo,google_health_sleep_minutes,"custom,field",,constructor');
  const confirm = await screen.findByRole("button", { name: confirmName });
  expect(screen.getByText("取り込む列（3）").parentElement).toHaveTextContent(
    "date → log_date、Weight (kg) → weight、memo → note",
  );
  expect(screen.getByText("取り込まない列（4）").parentElement).toHaveTextContent(
    "google_health_sleep_minutes、custom,field、6列目（列名なし）、constructor",
  );
  expect(importDailyLogs).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  expect(screen.getByText("取り込まない列（4）")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /件を取り込む$/ }));
  await screen.findByText("1 件をインポートしました");
  expect(importDailyLogs).toHaveBeenCalledWith([{ log_date: "2026-04-01", weight: 70, note: "確認用" }]);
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
    expect(screen.queryByRole("button", { name: /件を取り込む$/ })).toBeNull();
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
  fireEvent.click(screen.getByRole("button", { name: /件を取り込む$/ }));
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
  expect(screen.getByText(/時間をおいて再試行/)).toBeVisible();
  expect(screen.queryByText(/Bの失敗/)).toBeNull();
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


async function startImport(size: number) {
  const select = renderImport();
  select(Array.from({ length: size }, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10) + ",71"));
  fireEvent.click(await screen.findByRole("button", { name: confirmName }));
  expect(screen.getByText(/実行後は中止できません/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /件を取り込む$/ }));
}

it("53件の先頭50件の送信中と最終更新中は閉じる・キャンセル・二重送信ができない", async () => {
  const first = deferred<{ ok: true; count: number; skipped: number }>();
  const refresh = deferred<{ ok: true }>();
  jest.mocked(importDailyLogs).mockReturnValueOnce(first.promise);
  jest.mocked(revalidateAfterImport).mockReturnValueOnce(refresh.promise);
  await startImport(53);
  const checkLocked = () => {
    for (const name of ["キャンセル", "ファイル選択を解除"]) {
      const control = button(name);
      expect(control).toBeDisabled();
      fireEvent.click(control);
    }
    expect(screen.queryByText("CSV ファイルを選択")).toBeNull();
    expect(screen.queryByRole("button", { name: /件を取り込む$/ })).toBeNull();
    expect(button("インポート中...")).toBeDisabled();
  };
  checkLocked();
  expect(importDailyLogs).toHaveBeenCalledTimes(1);
  await act(async () => first.resolve({ ok: true, count: 50, skipped: 0 }));
  checkLocked();
  await act(async () => refresh.resolve({ ok: true }));
  expect(screen.getByText("53 件をインポートしました")).toBeVisible();
  expect(jest.mocked(importDailyLogs).mock.calls.map(([rows]) => rows.length)).toEqual([50, 3]);
  expect(revalidateAfterImport).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("インポート中...")).toBeNull();
});

it("バッチ内の認証切れでは前のバッチと確定済み行を合算し、未処理分を示す", async () => {
  jest.mocked(importDailyLogs)
    .mockResolvedValueOnce({ ok: true, count: 50, skipped: 0 })
    .mockResolvedValueOnce({ ok: false, count: 1, skipped: 1, unknown: 0, message: "再ログインが必要です" });
  jest.mocked(revalidateAfterImport).mockResolvedValueOnce({ ok: false, message: AUTH_REQUIRED_MESSAGE, reason: "auth_required" });
  await startImport(53);
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("再ログインが必要です");
  expect(alert).toHaveTextContent("保存済み 51 件、スキップ 1 件、未処理 1 件、結果不明 0 件");
  expect(alert).toHaveTextContent("表示を更新できませんでした");
  expect(revalidateAfterImport).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: confirmName })).toBeNull();
});

it("通信断では応答のないバッチを結果不明とし、未送信分を送らない", async () => {
  jest.mocked(importDailyLogs)
    .mockResolvedValueOnce({ ok: true, count: 49, skipped: 1 })
    .mockRejectedValueOnce(new Error("offline"));
  await startImport(103);
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("保存済み 49 件、スキップ 1 件、未処理 3 件、結果不明 50 件");
  expect(alert).toHaveTextContent(/確認してから/);
  expect(importDailyLogs).toHaveBeenCalledTimes(2);
  expect(revalidateAfterImport).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: confirmName })).toBeNull();
  fireEvent.click(button("別のファイルを読み込む"));
  expect(screen.getByText("CSV ファイルを選択")).toBeVisible();
});

it("保存後の更新が通信エラーでも完了した件数を残す", async () => {
  jest.mocked(revalidateAfterImport).mockRejectedValueOnce(new Error("offline"));
  await startImport(1);
  await screen.findByText("1 件をインポートしました");
  expect(screen.getByRole("alert")).toHaveTextContent("取り込み直さず、ページを再読み込み");
  expect(importDailyLogs).toHaveBeenCalledTimes(1);
});

it("重複・既存日・未来日を照合し、旧記録として集計される食事と送信する状態を確認できる", async () => {
  jest.mocked(fetchClientData).mockResolvedValueOnce([{ log_date: "2026-04-01", nutrition_status: "draft" }]);
  const select = renderImport();
  select([
    "2026-04-01,70,420,", "2026-04-02,71,2000,", "2026-04-02,71,430,draft",
    "2026-04-03,72,1800,", "2999-01-01,,410,draft", "2026-04-04,71,430,invalid",
    "2026-04-05,,430,confirmed",
  ], "log_date,weight,calories,nutrition_status");
  expect(await screen.findByText(/旧記録として週集計に含まれる食事/)).toHaveTextContent("1件");
  expect(screen.getByRole("cell", { name: "入力中" })).toBeVisible();
  expect(screen.getByText(/行 7: nutrition_status/)).toBeVisible();
  expect(screen.getByText(/2026-04-05 の新規登録には体重/)).toBeVisible();
  fireEvent.click(button(confirmName));
  fireEvent.click(button("4件を取り込む"));
  await screen.findByText("4 件をインポートしました");
  const rows = jest.mocked(importDailyLogs).mock.calls[0]![0];
  expect(rows.map(r => r.nutrition_status)).toEqual([null, "draft", null, "draft"]);
  expect(rows[1]?.calories).toBe(430);
});

it("新規日の末尾が登録条件を満たさない場合も最後の有効な同日行を1件だけ取り込む", async () => {
  renderImport()([
    "2026-04-01,70,1800,", "2026-04-01,71,2100,", "2026-04-01,,900,draft",
    "2999-01-01,,410,draft", "2999-01-01,,,",
  ], "log_date,weight,calories,nutrition_status");
  expect(await screen.findByText(/旧記録として週集計に含まれる食事/)).toHaveTextContent("1件");
  expect(screen.getByText(/同じ日付の行が 1 件重複/)).toBeVisible();
  expect(screen.getByText(/2026-04-01 の新規登録には体重/)).toBeVisible();
  expect(screen.getByText(/2999-01-01 の新規登録には食事予定/)).toBeVisible();
  expect(screen.getByRole("cell", { name: "2100" })).toBeVisible();
  expect(screen.getByRole("cell", { name: "予定" })).toBeVisible();
  fireEvent.click(button(confirmName));
  fireEvent.click(button("2件を取り込む"));
  await screen.findByText("2 件をインポートしました");
  expect(importDailyLogs).toHaveBeenCalledWith([
    { log_date: "2026-04-01", weight: 71, calories: 2100, nutrition_status: null },
    { log_date: "2999-01-01", calories: 410, nutrition_status: "draft" },
  ]);
});

it("旧形式の復元前に週集計対象の件数を表示する", async () => {
  renderImport()(["2026-04-01,70,420", "2026-04-02,70,1800"], "log_date,weight,calories");
  expect(await screen.findByText(/旧記録として週集計に含まれる食事/)).toHaveTextContent("2件");
  expect(importDailyLogs).not.toHaveBeenCalled();
});
