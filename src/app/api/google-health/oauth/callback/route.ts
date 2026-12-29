import { NextRequest, NextResponse } from "next/server";
import {
  GOOGLE_HEALTH_OAUTH_STATE_COOKIE,
  exchangeGoogleHealthOAuthCode,
  getGoogleHealthOAuthConfig,
  parseGoogleHealthOAuthStateCookieValue,
} from "@/lib/googleHealth/oauth";
import { saveGoogleHealthOAuthConnection } from "@/lib/googleHealth/connections";
import { getCurrentUser } from "@/lib/supabase/server";
import type { GoogleHealthConnectionStatus } from "@/lib/supabase/types";

export const dynamic = "force-dynamic";

function settingsRedirect(request: NextRequest, result: GoogleHealthConnectionStatus | "cancelled") {
  const url = new URL("/settings", request.nextUrl.origin);
  url.searchParams.set("google_health", result);
  const response = NextResponse.redirect(url);
  response.cookies.set(GOOGLE_HEALTH_OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    const params = request.nextUrl.searchParams;
    const states = params.getAll("state");
    const cookieValue = request.cookies.get(GOOGLE_HEALTH_OAUTH_STATE_COOKIE)?.value;
    if (!user || !cookieValue || states.length !== 1 || !states[0]) {
      return settingsRedirect(request, "error");
    }

    const config = getGoogleHealthOAuthConfig();
    const payload = parseGoogleHealthOAuthStateCookieValue(cookieValue, config.stateSecret);
    if (
      payload.expiresAt <= Math.floor(Date.now() / 1000) ||
      payload.state !== states[0] ||
      payload.userId !== user.id
    ) {
      return settingsRedirect(request, "error");
    }

    const errors = params.getAll("error");
    const codes = params.getAll("code");
    if (errors.length > 0) {
      const cancelled = errors.length === 1 && errors[0] === "access_denied" && codes.length === 0;
      return settingsRedirect(request, cancelled ? "cancelled" : "error");
    }
    const [code] = codes;
    if (codes.length !== 1 || !code || !code.trim()) {
      return settingsRedirect(request, "error");
    }

    const token = await exchangeGoogleHealthOAuthCode({
      config,
      code,
      codeVerifier: payload.codeVerifier,
    });
    const result = await saveGoogleHealthOAuthConnection({ userId: user.id, token });
    return settingsRedirect(request, result.status);
  } catch {
    // A failed attempt does not establish that the saved connection is unusable.
    return settingsRedirect(request, "error");
  }
}
