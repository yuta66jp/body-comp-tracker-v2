// 隔離した Next.js サーバーの起動時だけ読み込む。Supabase JS は fetch を使用する。
import { SMOKE_API } from "./smokeEnv.ts";

if (process.env.NEXT_PUBLIC_SUPABASE_URL !== SMOKE_API) {
  throw new Error("smoke サーバーの接続先が不正です。");
}

const originalFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== SMOKE_API) {
    throw new Error("smoke サーバーからの外部通信を拒否しました。");
  }
  return originalFetch(input, { ...init, redirect: "error" });
};
