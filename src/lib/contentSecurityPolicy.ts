import { SMOKE_API } from "../../e2e/smokeEnv";

function connectionOrigin(): string | null {
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (process.env.CI === "true" && process.env.E2E_ISOLATED === "true" && !process.env.VERCEL) {
    return configured === SMOKE_API ? SMOKE_API : null;
  }
  // Supabase クライアントと同じく前後の空白だけを除き、許可する接続先を検証する。
  const url = configured?.trim();
  // プロジェクト識別子は ASCII とし、国際化ドメインの解釈を実行環境に依存させない。
  if (!url || !/^https:\/\/(?!xn--)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.supabase\.co(?::443)?\/?$/i.test(url)) {
    return null;
  }
  return new URL(url).origin;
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
