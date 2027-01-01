import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GoogleHealthSection } from "./GoogleHealthSection";
import type { GoogleHealthStatusSnapshot } from "@/lib/googleHealth/status";

const mockSearchParams = new URLSearchParams();
jest.mock("next/navigation", () => ({ useSearchParams: () => mockSearchParams }));

const ACTIVITY_SCOPE = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
const HEALTH_METRICS_SCOPE = "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly";
const SLEEP_SCOPE = "https://www.googleapis.com/auth/googlehealth.sleep.readonly";
const REQUIRED_SCOPES = [ACTIVITY_SCOPE, HEALTH_METRICS_SCOPE, SLEEP_SCOPE];

function makeStatus(
  overrides: Partial<GoogleHealthStatusSnapshot> = {},
): GoogleHealthStatusSnapshot {
  return {
    status: "not_connected",
    requiredScopes: REQUIRED_SCOPES,
    grantedScopes: [],
    missingScopes: REQUIRED_SCOPES,
    lastCheckedAt: null,
    lastSyncAt: null,
    lastErrorCode: null,
    ...overrides,
  };
}

describe("GoogleHealthSection", () => {
  afterEach(() => {
    mockSearchParams.delete("google_health");
    jest.useRealTimers();
    jest.restoreAllMocks();
    Reflect.deleteProperty(global, "fetch");
  });

  it.each([
    ["cancelled", "キャンセルしました"],
    ["error", "完了できませんでした"],
    ["scope_missing", "これまでの連携を維持"],
    ["connected", "連携が完了しました"],
  ])("手続きの結果 %s と保存済みの連携状態を分けて表示する", (result, notice) => {
    mockSearchParams.set("google_health", result);
    render(<GoogleHealthSection initialStatus={makeStatus({
      status: "connected", grantedScopes: REQUIRED_SCOPES, missingScopes: [],
    })} />);
    expect(screen.getByRole("status")).toHaveTextContent(notice);
    expect(screen.getByText("連携済み")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "再認可する" })).not.toBeInTheDocument();
  });

  it.each(["cancelled", "error"])("初回連携の %s 後も接続操作をやり直せる", result => {
    mockSearchParams.set("google_health", result);
    render(<GoogleHealthSection initialStatus={makeStatus()} />);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText("未連携")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Google Health と接続" })).toBeInTheDocument();
  });

  it.each(["connected", "unknown-detail"])("未連携の場合は URL の %s だけで成功扱いにしない", result => {
    mockSearchParams.set("google_health", result);
    render(<GoogleHealthSection initialStatus={makeStatus()} />);
    expect(screen.getByText("未連携")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText(/unknown-detail/)).not.toBeInTheDocument();
  });

  it("再認可が必要な場合は次の操作を案内する", () => {
    mockSearchParams.set("google_health", "reauthorization_required");
    render(<GoogleHealthSection initialStatus={makeStatus({ status: "reauthorization_required" })} />);
    expect(screen.getByRole("status")).toHaveTextContent("再認可する");
    expect(screen.getByRole("link", { name: "再認可する" })).toHaveAttribute("href", "/api/google-health/oauth/start?prompt=consent");
  });

  it("未連携の場合は OAuth 連携への主ボタンを表示する", () => {
    render(<GoogleHealthSection initialStatus={makeStatus()} />);

    const link = screen.getByRole("link", { name: "Google Health と接続" });
    expect(screen.getByText("未連携")).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/api/google-health/oauth/start");
    expect(screen.queryByRole("button", { name: "連携を解除" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "今すぐ同期" })).not.toBeInTheDocument();
  });

  it("scope 不足の場合は再認可への主ボタンと不足 scope を表示する", () => {
    render(
      <GoogleHealthSection
        initialStatus={makeStatus({
          status: "scope_missing",
          grantedScopes: [ACTIVITY_SCOPE],
          missingScopes: [HEALTH_METRICS_SCOPE, SLEEP_SCOPE],
          lastCheckedAt: "2026-06-05T23:00:00.000Z",
          lastErrorCode: "scope_missing",
        })}
      />,
    );

    const link = screen.getByRole("link", { name: "再認可する" });
    expect(screen.getByText("権限不足")).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/api/google-health/oauth/start?prompt=consent");
    expect(screen.getByText("心拍・HRV")).toBeInTheDocument();
    expect(screen.getByText("睡眠")).toBeInTheDocument();
    expect(screen.queryByText("scope_missing")).toBeNull();
    expect(screen.getByText(/必要な権限.*心拍・HRV.*睡眠/)).toBeInTheDocument();
  });

  it("連携済みの場合は解除操作で未連携表示へ更新する", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true, json: async () => ({ ok: true, disconnected: true, revokeAttempted: true, revoked: true }),
    });
    Object.defineProperty(global, "fetch", {
      value: fetchMock,
      writable: true,
    });

    render(
      <GoogleHealthSection
        initialStatus={makeStatus({
          status: "connected",
          grantedScopes: REQUIRED_SCOPES,
          missingScopes: [],
          lastCheckedAt: "2026-06-05T23:00:00.000Z",
          lastSyncAt: "2026-06-05T23:30:00.000Z",
        })}
      />,
    );

    fireEvent.click(screen.getByText("連携するデータと権限"));
    fireEvent.click(screen.getByRole("button", { name: "連携を解除" }));
    fireEvent.click(screen.getByText("キャンセル"));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "連携を解除" }));
    fireEvent.click(screen.getByRole("button", { name: "解除を確定" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/google-health/oauth/disconnect", { method: "POST" });
    });
    const message = await screen.findByRole("status");
    expect(message).toHaveTextContent("同期を停止しました");
    expect(message).toHaveTextContent("Google 側のアクセス権も解除しました");
    expect(message).toHaveTextContent("保存済みの日次データは残ります");
    expect(screen.queryByText(/リンク済みアプリ/)).toBeNull();
    expect(screen.getByText("未連携")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Google Health と接続" })).toBeInTheDocument();
  });

  function confirmDisconnect() {
    fireEvent.click(screen.getByRole("button", { name: "連携を解除" }));
    fireEvent.click(screen.getByRole("button", { name: "解除を確定" }));
  }

  it.each([
    [{ revokeAttempted: true, revoked: false }, "同期を停止しました"],
    [{ revokeAttempted: false, revoked: false }, "同期を停止しました"],
    [{ alreadyDisconnected: true, revoked: false }, "すでに連携が解除されています"],
  ] as const)("Google 側の追加確認を案内する %j", async (result, expected) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, json: async () => ({ ok: true, disconnected: true, detail: "test-detail", ...result }),
    });
    render(<GoogleHealthSection initialStatus={makeStatus({ status: "connected" })} />);
    fireEvent.click(screen.getByText("連携するデータと権限"));
    confirmDisconnect();
    const message = await screen.findByRole("status");
    expect(message).toHaveTextContent(expected);
    expect(message).toHaveTextContent("保存済みの日次データは残ります");
    expect(message).not.toHaveTextContent("test-detail");
    expect(screen.getByRole("link", { name: /リンク済みアプリ/ })).toHaveAttribute(
      "href", "https://myaccount.google.com/linkedapps",
    );
    expect(screen.getByText("未連携")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Google Health と接続" })).toBeInTheDocument();
  });

  it.each([{ ok: false }, { ok: true, json: async () => ({ ok: true }) }])(
    "停止を確認できない場合は再試行できる %#", async response => {
      global.fetch = jest.fn().mockResolvedValueOnce(response).mockResolvedValueOnce({
        ok: true, json: async () => ({ ok: true, disconnected: true, alreadyDisconnected: true }),
      });
      render(<GoogleHealthSection initialStatus={makeStatus({ status: "connected" })} />);
      fireEvent.click(screen.getByText("連携するデータと権限"));
      confirmDisconnect();
      expect(await screen.findByRole("alert")).toHaveTextContent("もう一度");
      expect(screen.queryByText("未連携")).toBeNull();
      confirmDisconnect();
      expect(await screen.findByRole("status")).toHaveTextContent("すでに連携が解除されています");
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("連携済みの場合でも設定画面では同期ボタンを表示しない", () => {
    render(
      <GoogleHealthSection
        initialStatus={makeStatus({
          status: "connected",
          grantedScopes: REQUIRED_SCOPES,
          missingScopes: [],
          lastCheckedAt: "2026-06-05T23:00:00.000Z",
          lastSyncAt: "2026-06-05T23:30:00.000Z",
        })}
      />,
    );

    expect(screen.getByText("連携済み")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "今すぐ同期" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("連携するデータと権限"));
    expect(screen.getByRole("button", { name: "連携を解除" })).toBeInTheDocument();
  });
});

it("連携済みで同期に失敗した場合は再認可を求めずダッシュボードへ案内する", () => {
  render(<GoogleHealthSection initialStatus={makeStatus({
    status: "connected", grantedScopes: REQUIRED_SCOPES, missingScopes: [],
    lastErrorCode: "google_health_required_sources_api_error",
  })} />);
  expect(screen.getByText(/ダッシュボードから再度同期/)).toBeVisible();
  expect(screen.queryByText("再認可する")).toBeNull();
});

it("確認できない状態から再取得するまで連携解除や同期操作を案内しない", () => {
  render(<GoogleHealthSection initialStatus={makeStatus({ status: "error", lastErrorCode: "unknown_error" })} />);
  expect(screen.getByRole("button", { name: "状態を再確認" })).toBeEnabled();
  expect(screen.queryByText("連携を解除")).toBeNull();
  expect(screen.queryByText("未同期")).toBeNull();
  expect(screen.queryByText("unknown_error")).toBeNull();
});
