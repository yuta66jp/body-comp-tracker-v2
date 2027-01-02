import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { AuthenticatorFlow } from "./AuthenticatorFlow";
import { submitLogin } from "@/lib/auth/browserSession";

jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock("@/lib/auth/browserSession", () => ({ submitLogin: jest.fn() }));

function setup(action: "login" | "add" = "login") {
  const mfa = {
    challengeAndVerify: jest.fn(),
    enroll: jest.fn().mockResolvedValue({
      data: { id: "new", totp: { qr_code: "data:image/svg+xml,<svg/>", secret: "fixture" } },
    }),
    listFactors: jest.fn(),
    unenroll: jest.fn(),
  };
  const signOut = jest.fn().mockResolvedValue({});
  const client = { auth: { mfa, signOut } } as unknown as ComponentProps<typeof AuthenticatorFlow>["client"];
  const onCancel = jest.fn();
  render(<AuthenticatorFlow client={client} action={action} onCancel={onCancel}
    devices={action === "login" ? [{ id: "main", name: "メイン" }] : []} />);
  return { mfa, signOut, onCancel };
}

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

it("入力を毎回消去し、無効なコードと試行制限ではセッションを保存しない", async () => {
  const { mfa } = setup();
  const field = screen.getByLabelText("6桁の認証コード");
  for (const [status, message] of [[400, "新しい6桁"], [429, "試行回数"]] as const) {
    mfa.challengeAndVerify.mockResolvedValueOnce({ error: { status } });
    fireEvent.change(field, { target: { value: "0".repeat(6) } });
    fireEvent.click(screen.getByText("認証する"));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(field).toHaveValue("");
  }
  expect(submitLogin).not.toHaveBeenCalled();
});

it.each(["verified", "unverified", "unknown"])("未確定の登録だけをキャンセルできる (%s)", async status => {
  const { mfa, signOut, onCancel } = setup("add");
  mfa.listFactors.mockResolvedValue({ data: status === "unknown" ? null : { all: [{ id: "new", status }] } });
  fireEvent.click(screen.getByText("QRコードを表示"));
  await screen.findByRole("img");
  fireEvent.click(screen.getByText("キャンセル"));
  await waitFor(() => expect(onCancel).toHaveBeenCalled());
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(mfa.unenroll).toHaveBeenCalledTimes(status === "unverified" ? 1 : 0);
});

it("時間切れでQRと手動入力用キーを隠し、再認証を求める", async () => {
  jest.useFakeTimers();
  setup("add");
  fireEvent.click(screen.getByText("QRコードを表示"));
  fireEvent.click(await screen.findByText("手動入力用キーを表示"));
  expect(screen.getByText("fixture")).toBeVisible();
  act(() => jest.advanceTimersByTime(5 * 60_000));
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByText("fixture")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("時間切れ");
});
