import { SMOKE_API } from "../../e2e/smokeEnv";

export function contentSecurityPolicy(nonce?: string): string {
  const isolatedSmoke = process.env.CI === "true" &&
    process.env.E2E_ISOLATED === "true" &&
    !process.env.VERCEL &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === SMOKE_API;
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
    isolatedSmoke
      ? `connect-src 'self' ${SMOKE_API}`
      : "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
  ].join("; ");
}
