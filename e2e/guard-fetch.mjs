// 隔離した Next.js サーバーの起動時だけ読み込む。Supabase JS は fetch を使用する。
import { SMOKE_API } from "./smokeEnv.ts";

if (process.env.NEXT_PUBLIC_SUPABASE_URL !== SMOKE_API) {
  throw new Error("smoke サーバーの接続先が不正です。");
}

// 予測の専用グループでのみ、最初の採点付き読み出しを失敗させる。
let failScore = process.env.E2E_FORECAST_SCORE_FAILURE === "once";
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== SMOKE_API) {
    throw new Error("smoke サーバーからの外部通信を拒否しました。");
  }
  if (failScore && url.pathname === "/rest/v1/forecast_weeks" &&
    url.searchParams.get("select")?.includes("forecast_week_scores(")) {
    failScore = false;
    return Promise.resolve(Response.json({ code: "TEST_SCORE_UNAVAILABLE" }, { status: 400 }));
  }
  return originalFetch(input, { ...init, redirect: "error" });
};
