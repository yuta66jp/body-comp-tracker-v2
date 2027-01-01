import type { NextConfig } from "next";
import { contentSecurityPolicy } from "./src/lib/contentSecurityPolicy";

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
    // 画面のリクエストでは Proxy が nonce 付きのポリシーに差し替える。
    value: contentSecurityPolicy(),
  },
] as const;

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [...securityHeaders],
      },
      // 利用者ごとの応答だけに適用する。静的ファイルは Next.js の配信方針を維持する。
      ...["/api/auth/session", "/api/client-data", "/api/export", "/api/google-health/:path*"].map(source => ({
        source,
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      })),
    ];
  },
};

export default nextConfig;
