import { fireEvent, render, screen } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { importDailyLogs, revalidateAfterImport } from "@/app/actions/importDailyLogs";
import { revalidateForecastAccuracy } from "@/app/forecast-accuracy/actions";
import { revalidateTdee } from "@/app/tdee/actions";
import { AUTH_REQUIRED_MESSAGE } from "@/lib/auth/actionErrors";
import { ForecastAccuracyRefreshButton } from "./charts/ForecastAccuracyRefreshButton";
import { ImportSection } from "./settings/ImportSection";
import { fetchClientData } from "@/lib/clientData/fetchJson";
import { TdeeRefreshButton } from "./tdee/TdeeRefreshButton";

jest.mock("next/navigation", () => ({ useRouter: jest.fn() }));
jest.mock("@/app/actions/importDailyLogs", () => ({
  importDailyLogs: jest.fn(), revalidateAfterImport: jest.fn(),
}));
jest.mock("@/app/forecast-accuracy/actions", () => ({ revalidateForecastAccuracy: jest.fn() }));
jest.mock("@/app/tdee/actions", () => ({ revalidateTdee: jest.fn() }));
jest.mock("@/lib/clientData/fetchJson", () => ({ fetchClientData: jest.fn(async () => []) }));

const denied = { ok: false, reason: "auth_required", message: AUTH_REQUIRED_MESSAGE };
const refresh = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  (useRouter as jest.Mock).mockReturnValue({ refresh });
});

it.each([
  { Button: TdeeRefreshButton, action: revalidateTdee },
  { Button: ForecastAccuracyRefreshButton, action: revalidateForecastAccuracy },
])("拒否時は再ログインを案内し、再試行に成功したときだけ表示を更新する %#", async ({ Button, action }) => {
  (action as jest.Mock).mockResolvedValueOnce(denied).mockResolvedValueOnce({ ok: true });
  render(<Button />);
  const name = Button === ForecastAccuracyRefreshButton ? "再読み込み" : "表示を更新";
  const button = screen.getByRole("button", { name });
  fireEvent.click(button);
  expect((await screen.findByRole("alert")).textContent).toBe(AUTH_REQUIRED_MESSAGE);
  expect(action).toHaveBeenCalledTimes(1);
  expect(refresh).not.toHaveBeenCalled();
  expect(screen.queryByText(/表示を更新しました/)).toBeNull();

  // 拒否の案内が出ても、更新中のボタンはまだクリックできないことがある。
  const retryButton = await screen.findByRole("button", { name });
  expect(retryButton).toBeEnabled();
  fireEvent.click(retryButton);
  await screen.findByText(/表示を更新しました/);
  expect(action).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("CSVのプレビュー範囲外でも既存日の消去項目を確認前に表示する", async () => {
  (fetchClientData as jest.Mock).mockResolvedValueOnce([{ log_date: "2026-04-04" }]);
  const csv = [
    "log_date,weight,note,is_cheat_day",
    "2026-04-01,71,,true", "2026-04-02,72,b,true", "2026-04-03,73,c,true",
    "2026-04-04,74,,", "2026-04-05,75kg,bad,false",
  ].join("\n");
  const { container } = render(<ImportSection />);
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File([csv], "logs.csv")] } });
  const warning = await screen.findByText(/既存日の消去・解除対象/);
  expect(warning).toHaveTextContent("メモ");
  expect(warning).toHaveTextContent("チートデイ");
  expect(warning).not.toHaveTextContent(/体重|カロリー/);
  expect(screen.getByText(/行 6.*weight/)).toBeInTheDocument();
  expect(importDailyLogs).not.toHaveBeenCalled();
});

it("CSVの複数バッチを保存後に1回だけ更新し、認証切れでも保存件数を残す", async () => {
  (importDailyLogs as jest.Mock).mockImplementation(async (rows) => ({
    ok: true, count: rows.length, skipped: 0,
  }));
  (revalidateAfterImport as jest.Mock).mockResolvedValueOnce(denied);
  const rows = Array.from({ length: 51 }, (_, i) =>
    new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10) + ",70"
  );
  const file = new File([["log_date,weight", ...rows].join("\n")], "logs.csv", { type: "text/csv" });
  const { container } = render(<ImportSection />);
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("button", { name: "インポートを確認" }));
  fireEvent.click(await screen.findByRole("button", { name: "51件を取り込む" }));
  await screen.findByText("51 件をインポートしました");
  expect(screen.getByRole("alert").textContent).toContain(AUTH_REQUIRED_MESSAGE);
  expect(importDailyLogs).toHaveBeenCalledTimes(2);
  expect(revalidateAfterImport).toHaveBeenCalledTimes(1);
});

it("TDEEは通信失敗から再試行でき、連打せず、再取得後の反映状態を通知する", async () => {
  const action = revalidateTdee as jest.Mock;
  action.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: true });
  const { rerender } = render(<TdeeRefreshButton resultText="新しい計算結果はまだありません。" />);
  fireEvent.click(screen.getByRole("button", { name: "表示を更新" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("再読み込みに失敗");
  const retry = await screen.findByRole("button", { name: "表示を更新" });
  fireEvent.click(retry);
  fireEvent.click(retry);
  expect(await screen.findByRole("status")).toHaveTextContent("新しい計算結果はまだありません");
  expect(action).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(1);
  rerender(<TdeeRefreshButton resultText="保存済みの結果で表示を更新しました。" />);
  expect(screen.getByRole("status")).toHaveTextContent("表示を更新しました");
});
