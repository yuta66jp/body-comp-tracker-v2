import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_ACCESS_TOKEN_COOKIE,
  AUTH_LOGOUT_COOKIE,
  AUTH_REFRESH_TOKEN_COOKIE,
  isAllowedUser,
} from "@/lib/auth/session";
import type { Database } from "@/lib/supabase/types";

interface SessionCookiePayload {
  accessToken?: unknown;
  expiresAt?: unknown;
  refreshToken?: unknown;
}

const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;
const cookieOptions = {
  httpOnly: true,
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
} as const;

function createAuthClient() {
  return createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

function clearAuthCookie(response: NextResponse): NextResponse {
  response.cookies.set(AUTH_ACCESS_TOKEN_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  response.cookies.set(AUTH_REFRESH_TOKEN_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  return response;
}

function setAuthCookie(
  response: NextResponse,
  accessToken: string,
  expiresAt: number,
  refreshToken: string,
): NextResponse {
  const maxAge = Math.max(0, Math.floor(expiresAt - Date.now() / 1000));
  response.cookies.set(AUTH_ACCESS_TOKEN_COOKIE, accessToken, { ...cookieOptions, maxAge });
  response.cookies.set(AUTH_REFRESH_TOKEN_COOKIE, refreshToken, {
    ...cookieOptions,
    maxAge: REFRESH_TOKEN_TTL_SECONDS,
  });
  return response;
}

async function readPayload(request: NextRequest): Promise<SessionCookiePayload | null> {
  try {
    const value = await request.json();
    return typeof value === "object" && value !== null ? value as SessionCookiePayload : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const payload = await readPayload(request);
  const accessToken = typeof payload?.accessToken === "string" ? payload.accessToken : null;
  const expiresAt = typeof payload?.expiresAt === "number" ? payload.expiresAt : null;
  const refreshToken = typeof payload?.refreshToken === "string" ? payload.refreshToken : null;

  if (!accessToken || !expiresAt || !refreshToken) {
    return clearAuthCookie(NextResponse.json({ error: "invalid_session" }, { status: 400 }));
  }

  const supabase = createAuthClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(accessToken);

  if (error || !isAllowedUser(user)) {
    return clearAuthCookie(NextResponse.json({ error: "auth_required" }, { status: 401 }));
  }

  const response = setAuthCookie(NextResponse.json({ ok: true }), accessToken, expiresAt, refreshToken);
  response.cookies.set(AUTH_LOGOUT_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  return response;
}

function sessionEnded(error: { name: string; code?: string }): boolean {
  return error.name === "AuthSessionMissingError" || error.code === "session_not_found"
    || error.code === "session_expired";
}

async function revokeCurrentSession(request: NextRequest): Promise<boolean> {
  const accessToken = request.cookies.get(AUTH_ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = request.cookies.get(AUTH_REFRESH_TOKEN_COOKIE)?.value;
  if (!accessToken && !refreshToken) {
    return request.cookies.get(AUTH_LOGOUT_COOKIE)?.value !== "unconfirmed";
  }

  const { auth } = createAuthClient();
  if (accessToken) {
    const { error } = await auth.admin.signOut(accessToken, "local");
    if (!error || sessionEnded(error)) return true;
    if (error.status !== 401 && error.status !== 403 && error.code !== "bad_jwt") return false;
  }

  // An expired access cookie can leave a valid refresh session. Never send
  // the replacement tokens to the browser during logout.
  if (!refreshToken) return false;
  const { data, error } = await auth.refreshSession({ refresh_token: refreshToken });
  if (error) return sessionEnded(error) || error.code === "refresh_token_not_found";
  if (!data.session?.access_token || !isAllowedUser(data.user)) return false;
  const result = await auth.admin.signOut(data.session.access_token, "local");
  return !result.error || sessionEnded(result.error);
}

export async function DELETE(request: NextRequest) {
  const revocationConfirmed = await revokeCurrentSession(request).catch(() => false);
  const response = clearAuthCookie(NextResponse.json({ ok: true, revocationConfirmed }));
  // A PATCH already in flight can still write cookies. Only a verified login
  // removes this marker, which outlives any such refresh cookie.
  response.cookies.set(AUTH_LOGOUT_COOKIE, revocationConfirmed ? "done" : "unconfirmed", {
    ...cookieOptions,
    maxAge: REFRESH_TOKEN_TTL_SECONDS + 24 * 60 * 60,
  });
  return response;
}

export async function PATCH(request: NextRequest) {
  const refreshToken = request.cookies.get(AUTH_REFRESH_TOKEN_COOKIE)?.value;
  if (!refreshToken || request.cookies.has(AUTH_LOGOUT_COOKIE)) {
    return NextResponse.json({ error: "auth_required" }, { status: 401 });
  }

  const supabase = createAuthClient();

  const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session || !isAllowedUser(data.user)) {
    // Do not clear cookies on refresh failure. Multiple tabs can race with the
    // same rotating refresh token; a losing tab must not delete a newer cookie
    // already set by another tab.
    return NextResponse.json({ error: "auth_required" }, { status: 401 });
  }

  return setAuthCookie(
    NextResponse.json({ ok: true }),
    data.session.access_token,
    data.session.expires_at
      ?? Math.floor(Date.now() / 1000) + (data.session.expires_in ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS),
    data.session.refresh_token,
  );
}
