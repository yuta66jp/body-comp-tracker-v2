jest.mock("@/lib/supabase/server", () => ({
  getCurrentUser: jest.fn(),
}));

jest.mock("@/lib/googleHealth/connections", () => ({
  markGoogleHealthConnectionError: jest.fn(),
  saveGoogleHealthOAuthConnection: jest.fn(),
}));

import { NextRequest } from "next/server";
import {
  GOOGLE_HEALTH_OAUTH_STATE_COOKIE,
  createGoogleHealthOAuthStateCookieValue,
} from "@/lib/googleHealth/oauth";
import { GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES } from "@/lib/googleHealth/dailyMetrics";
import {
  markGoogleHealthConnectionError,
  saveGoogleHealthOAuthConnection,
} from "@/lib/googleHealth/connections";
import { getCurrentUser } from "@/lib/supabase/server";
import { GET } from "./route";

const mockGetCurrentUser = getCurrentUser as jest.Mock;
const mockSaveConnection = saveGoogleHealthOAuthConnection as jest.Mock;
const mockMarkError = markGoogleHealthConnectionError as jest.Mock;

const originalEnv = process.env;
const stateSecret = "0123456789abcdef0123456789abcdef";

function setOAuthEnv() {
  process.env = {
    ...originalEnv,
    GOOGLE_OAUTH_CLIENT_ID: "google-client-id",
    GOOGLE_OAUTH_CLIENT_SECRET: "google-client-secret",
    GOOGLE_OAUTH_REDIRECT_URI: "http://localhost/api/google-health/oauth/callback",
    GOOGLE_HEALTH_OAUTH_STATE_SECRET: stateSecret,
  };
}

function makeStateCookie(args?: {
  state?: string;
  userId?: string;
  expiresAt?: number;
}): string {
  const value = createGoogleHealthOAuthStateCookieValue(
    {
      state: args?.state ?? "state-value",
      codeVerifier: "code-verifier",
      userId: args?.userId ?? "user-id",
      expiresAt: args?.expiresAt ?? Math.floor(Date.now() / 1000) + 600,
    },
    stateSecret,
  );
  return `${GOOGLE_HEALTH_OAUTH_STATE_COOKIE}=${value}`;
}

function makeRequest(params: Record<string, string>, cookie?: string): NextRequest {
  const url = new URL("http://localhost/api/google-health/oauth/callback");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new NextRequest(url.toString(), {
    headers: cookie ? { cookie } : undefined,
  });
}

async function runCallback(request: NextRequest) {
  const response = await GET(request);
  expect(response.cookies.get(GOOGLE_HEALTH_OAUTH_STATE_COOKIE)).toMatchObject({
    value: "", maxAge: 0, httpOnly: true, path: "/",
  });
  expect(mockMarkError).not.toHaveBeenCalled();
  return response;
}

describe("GET /api/google-health/oauth/callback", () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    mockGetCurrentUser.mockReset().mockResolvedValue({ id: "user-id" });
    mockSaveConnection.mockReset();
    mockMarkError.mockReset();
    setOAuthEnv();
    fetchSpy = jest.spyOn(global, "fetch").mockRejectedValue(new Error("unexpected request"));
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    process.env = originalEnv;
  });

  it("authorization code を token に交換して connection を保存する", async () => {
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({
      access_token: "google-access-token",
      refresh_token: "google-refresh-token",
      expires_in: 3600,
      scope: GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES.join(" "),
      token_type: "Bearer",
    }), { status: 200 }));
    mockSaveConnection.mockResolvedValue({
      connection: { id: "connection-id" },
      missingScopes: [],
      status: "connected",
    });

    const response = await runCallback(makeRequest(
      { code: "authorization-code", state: "state-value" },
      makeStateCookie(),
    ));
    const location = response.headers.get("location") ?? "";
    const setCookie = response.headers.get("set-cookie") ?? "";

    expect(response.status).toBe(307);
    expect(location).toBe("http://localhost/settings?google_health=connected");
    expect(location).not.toContain("google-access-token");
    expect(setCookie).toContain(`${GOOGLE_HEALTH_OAUTH_STATE_COOKIE}=`);
    expect(setCookie).toContain("Max-Age=0");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const tokenBody = fetchSpy.mock.calls[0][1].body as URLSearchParams;
    expect(tokenBody.get("code")).toBe("authorization-code");
    expect(tokenBody.get("code_verifier")).toBe("code-verifier");
    expect(mockSaveConnection).toHaveBeenCalledWith({
      userId: "user-id",
      token: {
        accessToken: "google-access-token",
        refreshToken: "google-refresh-token",
        expiresIn: 3600,
        grantedScopes: [...GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES],
        tokenType: "Bearer",
      },
    });
  });

  it.each([
    ["state なし", { code: "code" }, makeStateCookie()],
    ["開始情報なし", { state: "state-value", code: "code" }, undefined],
    ["不正な開始情報", { state: "state-value", code: "code" }, `${GOOGLE_HEALTH_OAUTH_STATE_COOKIE}=invalid`],
    ["期限切れ", { state: "state-value", code: "code" }, makeStateCookie({ expiresAt: 1 })],
    ["別の利用者", { state: "state-value", code: "code" }, makeStateCookie({ userId: "other" })],
    ["異なる state", { state: "other", code: "code" }, makeStateCookie()],
    ["code なし", { state: "state-value" }, makeStateCookie()],
    ["空の code", { state: "state-value", code: " " }, makeStateCookie()],
    ["応答の重複", { state: "state-value", code: "code", error: "access_denied" }, makeStateCookie()],
    ["開始情報のない拒否", { error: "access_denied" }, makeStateCookie()],
    ["別の利用者の拒否", { state: "state-value", error: "access_denied" }, makeStateCookie({ userId: "other" })],
    ["Google のエラー", { state: "state-value", error: "private-detail" }, makeStateCookie()],
  ] as [string, Record<string, string>, string | undefined][])("%s の場合は接続を変更しない", async (_, params, cookie) => {
    const response = await runCallback(makeRequest(params, cookie));
    expect(response.headers.get("location")).toBe("http://localhost/settings?google_health=error");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockSaveConnection).not.toHaveBeenCalled();
  });

  it.each(["state", "code", "error"])("%s が複数ある場合は結果を採用しない", async key => {
    const request = makeRequest({ state: "state-value", code: "code" }, makeStateCookie());
    if (key === "error") {
      request.nextUrl.searchParams.delete("code");
      request.nextUrl.searchParams.set("error", "access_denied");
    }
    request.nextUrl.searchParams.append(key, "another");
    const response = await runCallback(request);
    expect(response.headers.get("location")).toBe("http://localhost/settings?google_health=error");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockSaveConnection).not.toHaveBeenCalled();
  });

  it.each(["未認証", "認証サービスの通信失敗", "設定不足"])("%s の場合は接続を変更しない", async state => {
    if (state === "未認証") mockGetCurrentUser.mockResolvedValue(null);
    if (state === "認証サービスの通信失敗") mockGetCurrentUser.mockRejectedValue(new Error("private detail"));
    if (state === "設定不足") delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    const response = await runCallback(makeRequest({ state: "state-value", code: "code" }, makeStateCookie()));
    expect(response.headers.get("location")).toBe("http://localhost/settings?google_health=error");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockSaveConnection).not.toHaveBeenCalled();
  });

  it("本人の手続きであることを確認した場合だけキャンセルを案内する", async () => {
    const response = await runCallback(makeRequest({
      state: "state-value", error: "access_denied", error_description: "private detail",
    }, makeStateCookie()));

    expect(response.headers.get("location")).toBe("http://localhost/settings?google_health=cancelled");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockSaveConnection).not.toHaveBeenCalled();
  });

  it("保存結果が scope_missing の場合は settings へ status を渡す", async () => {
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({
      access_token: "google-access-token",
      expires_in: 3600,
      scope: GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES[0],
      token_type: "Bearer",
    }), { status: 200 }));
    mockSaveConnection.mockResolvedValue({
      connection: { id: "connection-id" },
      missingScopes: [GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES[1]],
      status: "scope_missing",
    });

    const response = await runCallback(makeRequest(
      { code: "authorization-code", state: "state-value" },
      makeStateCookie(),
    ));

    expect(response.headers.get("location")).toBe("http://localhost/settings?google_health=scope_missing");
  });

  it.each([
    { error: "private detail" },
    { access_token: " " },
    { token_type: "unknown" },
    { scope: "" },
    { scope: undefined },
    { expires_in: -1 },
    { refresh_token: 1 },
  ])("確認できない token 応答では保存しない %#", async fields => {
    fetchSpy.mockResolvedValue(Response.json({
      access_token: "access", scope: GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES.join(" "),
      token_type: "Bearer", expires_in: 3600, ...fields,
    }));
    const response = await runCallback(makeRequest({ state: "state-value", code: "code" }, makeStateCookie()));
    expect(response.headers.get("location")).toBe("http://localhost/settings?google_health=error");
    expect(mockSaveConnection).not.toHaveBeenCalled();
  });

  it("通信失敗でも接続を変更しない", async () => {
    fetchSpy.mockRejectedValueOnce(new Error("private detail"));
    const response = await runCallback(makeRequest({ state: "state-value", code: "code" }, makeStateCookie()));
    expect(response.headers.get("location")).toBe("http://localhost/settings?google_health=error");
    expect(mockSaveConnection).not.toHaveBeenCalled();
  });

  it("認可コードの交換失敗では再認可扱いにせず接続を維持する", async () => {
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({
      error: "invalid_grant",
      error_description: "sensitive detail",
    }), { status: 400 }));

    const response = await runCallback(makeRequest(
      { code: "authorization-code", state: "state-value" },
      makeStateCookie(),
    ));
    const location = response.headers.get("location") ?? "";

    expect(location).toBe("http://localhost/settings?google_health=error");
    expect(location).not.toContain("sensitive");
    expect(mockSaveConnection).not.toHaveBeenCalled();
  });

  it("保存失敗時は内部の詳細を公開せず接続エラーを書き込まない", async () => {
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({
      access_token: "google-access-token",
      refresh_token: "google-refresh-token",
      expires_in: 3600,
      scope: GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES.join(" "),
      token_type: "Bearer",
    }), { status: 200 }));
    mockSaveConnection.mockRejectedValue(new Error("supabase_service_role_env_missing"));

    const response = await runCallback(makeRequest(
      { code: "authorization-code", state: "state-value" },
      makeStateCookie(),
    ));

    expect(mockSaveConnection).toHaveBeenCalledTimes(1);
    expect(response.headers.get("location")).toBe("http://localhost/settings?google_health=error");
  });
});
