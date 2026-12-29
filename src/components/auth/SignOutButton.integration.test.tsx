import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { LOGOUT_EVENT_KEY } from "@/lib/auth/browserSession";
import { createClient } from "@/lib/supabase/client";
import { AuthSessionSync } from "./AuthSessionSync";
import { LoginForm } from "./LoginForm";
import { SignOutButton } from "./SignOutButton";

jest.mock("next/navigation", () => ({ useRouter: jest.fn() }));
jest.mock("@/lib/supabase/client", () => ({ createClient: jest.fn() }));

const originalFetch = global.fetch;
const mockFetch = jest.fn();
const refresh = jest.fn();

beforeEach(() => {
  global.fetch = mockFetch;
  mockFetch.mockReset();
  refresh.mockReset();
  (useRouter as jest.Mock).mockReturnValue({ refresh });
});

afterEach(() => {
  global.fetch = originalFetch;
  localStorage.removeItem(LOGOUT_EVENT_KEY);
  jest.restoreAllMocks();
});

it("retries a failed request and notifies other tabs only after the server clears cookies", async () => {
  mockFetch.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    ok: true, json: async () => ({ ok: true, revocationConfirmed: false }),
  });
  render(<SignOutButton />);
  const button = screen.getByRole("button", { name: "ログアウト" });
  fireEvent.click(button);
  await screen.findByRole("alert");
  expect(refresh).not.toHaveBeenCalled();
  expect(localStorage.getItem(LOGOUT_EVENT_KEY)).toBeNull();
  fireEvent.click(button);
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(mockFetch).toHaveBeenCalledWith("/api/auth/session", { method: "DELETE" });
  expect(localStorage.getItem(LOGOUT_EVENT_KEY)).toMatch(/^\d+$/);
  expect(createClient).not.toHaveBeenCalled();
});

it("refreshes a second tab on logout without starting another token refresh", async () => {
  mockFetch.mockResolvedValueOnce({ ok: true });
  const { unmount } = render(<AuthSessionSync />);
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  window.dispatchEvent(new StorageEvent("storage", { key: LOGOUT_EVENT_KEY }));
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(mockFetch).toHaveBeenCalledTimes(1);
  unmount();
  window.dispatchEvent(new StorageEvent("storage", { key: LOGOUT_EVENT_KEY }));
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("can sign in again after an unconfirmed logout", async () => {
  const session = { access_token: "access", refresh_token: "refresh", expires_at: 123 };
  (createClient as jest.Mock).mockReturnValue({
    auth: { signInWithPassword: jest.fn().mockResolvedValue({ data: { session } }) },
  });
  mockFetch.mockResolvedValueOnce({ ok: true });
  const { rerender } = render(<LoginForm />);
  expect(screen.queryByRole("status")).toBeNull();
  rerender(<LoginForm logoutUnconfirmed />);
  expect(screen.getByRole("status").textContent).toContain("セッション終了を確認できませんでした");
  fireEvent.change(screen.getByLabelText("メールアドレス"), { target: { value: "owner@example.com" } });
  fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "example" } });
  fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(mockFetch).toHaveBeenCalledWith("/api/auth/session", expect.objectContaining({ method: "POST" }));
});
