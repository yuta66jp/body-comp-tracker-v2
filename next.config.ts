import type { NextConfig } from "next";
import { SMOKE_API } from "./e2e/smokeEnv";

const isolatedSmoke = process.env.CI === "true" &&
  process.env.E2E_ISOLATED === "true" &&
  !process.env.VERCEL &&
  process.env.NEXT_PUBLIC_SUPABASE_URL === SMOKE_API;

export const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: [
      "camera=()",
      "microphone=()",
      "geolocation=()",
      "payment=()",
      "usb=()",
      "fullscreen=(self)",
    ].join(", "),
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      isolatedSmoke
        ? `connect-src 'self' ${SMOKE_API}`
        : "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      "manifest-src 'self'",
      "worker-src 'self' blob:",
    ].join("; "),
  },
] as const;

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [...securityHeaders],
      },
    ];
  },
};

export default nextConfig;
