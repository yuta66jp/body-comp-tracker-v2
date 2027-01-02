jest.mock("@supabase/supabase-js", () => ({
  createClient: jest.fn(),
}));

import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { AUTH_ACCESS_TOKEN_COOKIE, AUTH_LOGOUT_COOKIE, AUTH_REFRESH_TOKEN_COOKIE } from "@/lib/auth/session";
import { DELETE, PATCH, POST } from "./route";

const mockCreateClient = createClient as jest.Mock;
const mockGetUser = jest.fn();
const mockRefreshSession = jest.fn();
const mockState = jest.fn();

function makePostRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function setCookie(response: Response): string {
  return response.headers.get("set-cookie") ?? "";
}

describe("POST /api/auth/session", () => {
  const originalAllowedEmail = process.env.ALLOWED_AUTH_EMAIL;

  beforeEach(() => {
    process.env.ALLOWED_AUTH_EMAIL = "owner@example.com";
    mockGetUser.mockReset();
    mockState.mockReset().mockResolvedValue({ data: "ready", error: null });
    mockCreateClient.mockReturnValue({
      rpc: mockState,
      auth: {
        getUser: mockGetUser,
        refreshSession: mockRefreshSession,
      },
    });
    mockRefreshSession.mockReset();
  });

  afterEach(() => {
    if (originalAllowedEmail === undefined) {
      delete process.env.ALLOWED_AUTH_EMAIL;
    } else {
      process.env.ALLOWED_AUTH_EMAIL = originalAllowedEmail;
    }
  });

  it("validates the access token and sets an httpOnly cookie", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-id", email: "owner@example.com" } },
      error: null,
    });

    const response = await POST(makePostRequest({
      accessToken: "access-token",
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      refreshToken: "refresh-token",
    }));

    expect(response.status).toBe(200);
    expect(mockGetUser).toHaveBeenCalledWith("access-token");

    const cookie = setCookie(response);
    expect(cookie).toContain(`${AUTH_ACCESS_TOKEN_COOKIE}=access-token`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain(`${AUTH_REFRESH_TOKEN_COOKIE}=refresh-token`);
    expect(response.cookies.get(AUTH_LOGOUT_COOKIE)?.maxAge).toBe(0);
  });

  it.each(["verify", "blocked", "recovery", "unknown", null])("never sets cookies for %s", async state => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-id", email: "owner@example.com" } } });
    mockState.mockResolvedValue({ data: state, error: state === null ? {} : null });
    const response = await POST(makePostRequest({
      accessToken: "partial", expiresAt: 123, refreshToken: "partial-refresh",
    }));
    expect(response.ok).toBe(false);
    expect(setCookie(response)).not.toContain("partial");
    expect(response.cookies.has(AUTH_LOGOUT_COOKIE)).toBe(false);
  });

  it("clears the cookie when the payload is invalid", async () => {
    const response = await POST(makePostRequest({ accessToken: "access-token" }));

    expect(response.status).toBe(400);
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(setCookie(response)).toContain("Max-Age=0");
  });

  it("clears the cookie when the token user is not allowed", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-id", email: "other@example.com" } },
      error: null,
    });

    const response = await POST(makePostRequest({
      accessToken: "access-token",
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      refreshToken: "refresh-token",
    }));

    expect(response.status).toBe(401);
    expect(setCookie(response)).toContain("Max-Age=0");
  });
});

describe("PATCH /api/auth/session", () => {
  const originalAllowedEmail = process.env.ALLOWED_AUTH_EMAIL;

  beforeEach(() => {
    process.env.ALLOWED_AUTH_EMAIL = "owner@example.com";
    mockGetUser.mockReset().mockResolvedValue({ data: { user: { id: "user-id", email: "owner@example.com" } } });
    mockState.mockReset().mockResolvedValue({ data: "ready", error: null });
    mockCreateClient.mockReturnValue({
      rpc: mockState,
      auth: {
        getUser: mockGetUser,
        refreshSession: mockRefreshSession,
      },
    });
    mockRefreshSession.mockReset();
  });

  afterEach(() => {
    if (originalAllowedEmail === undefined) delete process.env.ALLOWED_AUTH_EMAIL;
    else process.env.ALLOWED_AUTH_EMAIL = originalAllowedEmail;
  });

  it.each(["done", "unconfirmed"])("rejects late refresh cookies after logout (%s)", async (marker) => {
    const response = await PATCH(new NextRequest("http://localhost/api/auth/session", {
      method: "PATCH",
      headers: { cookie: `${AUTH_REFRESH_TOKEN_COOKIE}=late; ${AUTH_LOGOUT_COOKIE}=${marker}` },
    }));
    expect(response.status).toBe(401);
    expect(setCookie(response)).toBe("");
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it("refreshes httpOnly auth cookies from the refresh token cookie", async () => {
    mockRefreshSession.mockResolvedValue({
      data: {
        user: { id: "user-id", email: "owner@example.com" },
        session: {
          access_token: "new-access-token",
          refresh_token: "new-refresh-token",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        },
      },
      error: null,
    });
    const request = new NextRequest("http://localhost/api/auth/session", {
      method: "PATCH",
      headers: { cookie: `${AUTH_REFRESH_TOKEN_COOKIE}=old-refresh-token` },
    });

    const response = await PATCH(request);

    expect(response.status).toBe(200);
    expect(mockRefreshSession).toHaveBeenCalledWith({ refresh_token: "old-refresh-token" });
    expect(setCookie(response)).toContain(`${AUTH_ACCESS_TOKEN_COOKIE}=new-access-token`);
    expect(setCookie(response)).toContain(`${AUTH_REFRESH_TOKEN_COOKIE}=new-refresh-token`);
    expect(setCookie(response)).toContain("HttpOnly");
    expect(response.cookies.has(AUTH_LOGOUT_COOKIE)).toBe(false);
  });

  it("uses expires_in as the access token cookie fallback when expires_at is missing", async () => {
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    mockRefreshSession.mockResolvedValue({
      data: {
        user: { id: "user-id", email: "owner@example.com" },
        session: {
          access_token: "new-access-token",
          refresh_token: "new-refresh-token",
          expires_in: 1800,
        },
      },
      error: null,
    });
    const request = new NextRequest("http://localhost/api/auth/session", {
      method: "PATCH",
      headers: { cookie: `${AUTH_REFRESH_TOKEN_COOKIE}=old-refresh-token` },
    });

    const response = await PATCH(request);

    expect(response.status).toBe(200);
    expect(setCookie(response)).toContain(`${AUTH_ACCESS_TOKEN_COOKIE}=new-access-token`);
    expect(setCookie(response)).toContain("Max-Age=1800");

    nowSpy.mockRestore();
  });

  it("uses a safe default access token cookie fallback when expires_at and expires_in are missing", async () => {
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    mockRefreshSession.mockResolvedValue({
      data: {
        user: { id: "user-id", email: "owner@example.com" },
        session: {
          access_token: "new-access-token",
          refresh_token: "new-refresh-token",
        },
      },
      error: null,
    });
    const request = new NextRequest("http://localhost/api/auth/session", {
      method: "PATCH",
      headers: { cookie: `${AUTH_REFRESH_TOKEN_COOKIE}=old-refresh-token` },
    });

    const response = await PATCH(request);

    expect(response.status).toBe(200);
    expect(setCookie(response)).toContain(`${AUTH_ACCESS_TOKEN_COOKIE}=new-access-token`);
    expect(setCookie(response)).toContain("Max-Age=3600");

    nowSpy.mockRestore();
  });

  it("rejects a refresh that no longer satisfies MFA without replacing newer cookies", async () => {
    mockState.mockResolvedValue({ data: "verify" });
    mockRefreshSession.mockResolvedValue({
      data: { user: { id: "user-id", email: "owner@example.com" }, session: { access_token: "partial" } },
    });
    const response = await PATCH(new NextRequest("http://localhost/api/auth/session", {
      method: "PATCH", headers: { cookie: `${AUTH_REFRESH_TOKEN_COOKIE}=old-refresh-token` },
    }));
    expect(response.status).toBe(401);
    expect(setCookie(response)).toBe("");
  });

  it("does not clear cookies when refresh fails", async () => {
    mockRefreshSession.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "Invalid Refresh Token" },
    });
    const request = new NextRequest("http://localhost/api/auth/session", {
      method: "PATCH",
      headers: { cookie: `${AUTH_REFRESH_TOKEN_COOKIE}=old-refresh-token` },
    });

    const response = await PATCH(request);

    expect(response.status).toBe(401);
    expect(setCookie(response)).toBe("");
  });
});

describe("DELETE /api/auth/session", () => {
  const mockSignOut = jest.fn();
  const originalAllowedEmail = process.env.ALLOWED_AUTH_EMAIL;
  const access = `${AUTH_ACCESS_TOKEN_COOKIE}=access-token`;
  const refresh = `${AUTH_REFRESH_TOKEN_COOKIE}=refresh-token`;

  beforeEach(() => {
    process.env.ALLOWED_AUTH_EMAIL = "owner@example.com";
    mockCreateClient.mockReturnValue({
      auth: { admin: { signOut: mockSignOut }, refreshSession: mockRefreshSession },
    });
    mockSignOut.mockReset().mockResolvedValue({ error: null });
    mockRefreshSession.mockReset().mockResolvedValue({
      data: { session: { access_token: "replacement" }, user: { email: "owner@example.com" } },
      error: null,
    });
  });

  afterEach(() => {
    if (originalAllowedEmail === undefined) delete process.env.ALLOWED_AUTH_EMAIL;
    else process.env.ALLOWED_AUTH_EMAIL = originalAllowedEmail;
  });

  async function logout(cookie: string, confirmed: boolean) {
    const response = await DELETE(new NextRequest("http://localhost/api/auth/session", {
      method: "DELETE", headers: { cookie },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, revocationConfirmed: confirmed });
    for (const name of [AUTH_ACCESS_TOKEN_COOKIE, AUTH_REFRESH_TOKEN_COOKIE]) {
      expect(response.cookies.get(name)).toMatchObject({ value: "", maxAge: 0, httpOnly: true, path: "/" });
    }
    expect(response.cookies.get(AUTH_LOGOUT_COOKIE)).toMatchObject({
      value: confirmed ? "done" : "unconfirmed", httpOnly: true,
    });
  }

  it("revokes only the current session with the access cookie", async () => {
    await logout(`${access}; ${refresh}`, true);
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(mockSignOut).toHaveBeenCalledWith("access-token", "local");
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it.each([refresh, `${access}; ${refresh}`])("handles a missing or expired access token (%s)", async cookie => {
    if (cookie.includes(access)) mockSignOut.mockResolvedValueOnce({ error: { status: 403 } });
    await logout(cookie, true);
    expect(mockRefreshSession).toHaveBeenCalledWith({ refresh_token: "refresh-token" });
    expect(mockSignOut).toHaveBeenLastCalledWith("replacement", "local");
  });

  it("handles absent and already-ended sessions idempotently", async () => {
    await logout("", true);
    mockRefreshSession.mockResolvedValue({ error: { code: "refresh_token_not_found" } });
    await logout(refresh, true);
    expect(mockSignOut).not.toHaveBeenCalled();
    mockSignOut.mockResolvedValue({ error: { name: "AuthSessionMissingError" } });
    await logout(access, true);
  });

  it("always clears cookies and distinguishes unconfirmed outcomes without exposing details", async () => {
    mockSignOut.mockRejectedValueOnce(new Error("private failure"));
    await logout(`${access}; ${refresh}`, false);
    mockSignOut.mockResolvedValueOnce({ error: { status: 503 } });
    await logout(access, false);
    expect(mockRefreshSession).not.toHaveBeenCalled();
    mockRefreshSession.mockRejectedValueOnce(new Error("private failure"));
    await logout(refresh, false);
    await logout(`${AUTH_LOGOUT_COOKIE}=unconfirmed`, false);
  });

  it("does not use a refreshed session for a disallowed account", async () => {
    mockRefreshSession.mockResolvedValueOnce({
      data: { user: { email: "other@example.com" }, session: { access_token: "other" } },
    });
    await logout(refresh, false);
    expect(mockSignOut).not.toHaveBeenCalled();
  });
});
