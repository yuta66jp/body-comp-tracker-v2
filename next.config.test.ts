import nextConfig, { securityHeaders } from "./next.config";
import { SMOKE_API } from "./e2e/smokeEnv";

describe("next.config security headers", () => {
  it("applies security headers to all routes", async () => {
    const headerRules = await nextConfig.headers?.();

    expect(headerRules).toEqual([
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ]);
  });

  it("includes the baseline browser security headers", () => {
    const headers = new Map(securityHeaders.map((header) => [header.key, header.value]));

    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("Permissions-Policy")).toContain("camera=()");
    expect(headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("Content-Security-Policy")).toContain("connect-src 'self' https://*.supabase.co wss://*.supabase.co");
  });

  it.each([
    { isolated: "true", vercel: undefined, expected: SMOKE_API },
    { isolated: undefined, vercel: undefined, expected: "https://*.supabase.co wss://*.supabase.co" },
    { isolated: "true", vercel: "1", expected: "https://*.supabase.co wss://*.supabase.co" },
  ])("restricts connect-src to the matching environment %#", async ({ isolated, vercel, expected }) => {
    const env = jest.replaceProperty(process, "env", {
      ...process.env, CI: "true", E2E_ISOLATED: isolated, VERCEL: vercel, NEXT_PUBLIC_SUPABASE_URL: SMOKE_API,
    });
    try {
      await jest.isolateModulesAsync(async () => {
        const { securityHeaders } = await import("./next.config");
        const csp = securityHeaders.find(({ key }) => key === "Content-Security-Policy")?.value;
        expect(csp?.split("; ").find((rule) => rule.startsWith("connect-src"))).toBe(`connect-src 'self' ${expected}`);
      });
    } finally {
      env.restore();
    }
  });
});
