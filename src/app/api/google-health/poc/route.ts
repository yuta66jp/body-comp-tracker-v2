import { NextRequest, NextResponse } from "next/server";
import { isAuthAllowlistConfigured } from "@/lib/auth/session";
import {
  GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES,
  fetchGoogleHealthDailyMetrics,
} from "@/lib/googleHealth/dailyMetrics";
import { resolveGoogleHealthPocRange } from "@/lib/googleHealth/poc";
import { getCurrentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

function isLocalPocEnabled(req: NextRequest): boolean {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.GOOGLE_HEALTH_POC_ENABLED !== "true" ||
    process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.VERCEL_TARGET_ENV
  ) {
    return false;
  }

  return [req.nextUrl.host, req.headers.get("host"), req.headers.get("x-forwarded-host")]
    .every((host) => host === null || LOCAL_HOST.test(host));
}

export async function GET(req: NextRequest) {
  // 通常の開発時と異なり、PoC は許可メールが未設定なら利用できない。
  if (!isLocalPocEnabled(req) || !isAuthAllowlistConfigured()) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "auth_required" }, { status: 401 });
  }

  const rangeResult = resolveGoogleHealthPocRange(req.nextUrl.searchParams);
  if (!rangeResult.ok) {
    return NextResponse.json({ error: rangeResult.message }, { status: 400 });
  }

  const accessToken = req.headers.get("Authorization")?.match(/^Bearer +([a-z0-9._~+/-]+=*)$/i)?.[1];
  if (!accessToken) {
    return NextResponse.json(
      {
        error: "Google Health API の access token が必要です。Authorization: Bearer <token> を指定してください。",
        requiredScopes: GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES,
      },
      { status: 401 },
    );
  }

  const dailyResult = await fetchGoogleHealthDailyMetrics({
    range: rangeResult.range,
    accessToken,
  });

  return NextResponse.json({
    range: rangeResult.range,
    requiredScopes: GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES,
    results: dailyResult.sourceResults,
    stepsResult: dailyResult.stepsResult,
    weightResult: dailyResult.weightResult,
    weightMetrics: dailyResult.weightMetrics,
    dailyMetrics: dailyResult.dailyMetrics,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
