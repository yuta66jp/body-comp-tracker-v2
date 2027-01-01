import { SMOKE_API } from "../../e2e/smokeEnv";

function connectionOrigin(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (process.env.CI === "true" && process.env.E2E_ISOLATED === "true" && !process.env.VERCEL) {
    return url === SMOKE_API ? SMOKE_API : null;
  }
  // ブラウザから使うのは認証とデータ取得の HTTPS 通信のみ。
  if (!url || !/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.supabase\.co(?::443)?\/?$/i.test(url)) {
    return null;
  }
  return URL.canParse(url) ? new URL(url).origin : null;
}

export function contentSecurityPolicy(nonce?: string): string {
  const origin = connectionOrigin();
  const scripts = ["'self'"];
  if (nonce) scripts.push(`'nonce-${nonce}'`, "'strict-dynamic'");
  if (process.env.NODE_ENV === "development") scripts.push("'unsafe-eval'");

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    `script-src ${scripts.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    origin ? `connect-src 'self' ${origin}` : "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
  ].join("; ");
}
