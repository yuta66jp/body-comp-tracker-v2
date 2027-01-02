import { NextRequest } from "next/server";
import nextConfig, { securityHeaders } from "./next.config";
import { SMOKE_API } from "./e2e/smokeEnv";
import { proxy } from "./src/proxy";

function scriptSrc(policy: string | null | undefined) {
  return policy?.split("; ").find((rule) => rule.startsWith("script-src "));
}

describe("next.config security headers", () => {
  it("applies security headers to all routes", async () => {
    const headerRules = await nextConfig.headers?.();

    expect(headerRules?.[0]).toEqual({ source: "/:path*", headers: securityHeaders });
  });

  it("利用者別 API にだけ保存禁止を指定する", async () => {
    const rules = await nextConfig.headers?.();
    const cacheRules = rules?.filter(rule => rule.headers.some(header => header.key === "Cache-Control"));
    expect(cacheRules).toEqual(
      ["/api/auth/session", "/api/client-data", "/api/export", "/api/google-health/:path*"].map(source => ({
        source,
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      })),
    );
  });

  it("includes the baseline browser security headers", () => {
    const headers = new Map(securityHeaders.map((header) => [header.key, header.value]));

    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("Permissions-Policy")).toContain("camera=()");
    expect(headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("Content-Security-Policy")).toContain("style-src 'self' 'unsafe-inline'");
  });

  it.each(["production", "development"] as const)("limits script-src in %s", async (mode) => {
    const env = jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: mode });
    try {
      await jest.isolateModulesAsync(async () => {
        const { securityHeaders } = await import("./next.config");
        const fallback = securityHeaders.find(({ key }) => key === "Content-Security-Policy")?.value;
        const extra = mode === "development" ? " 'unsafe-eval'" : "";
        expect(scriptSrc(fallback)).toBe(`script-src 'self'${extra}`);

        const { headers } = proxy(new NextRequest("https://example.test/"));
        const policy = headers.get("Content-Security-Policy");
        const nonce = headers.get("x-middleware-request-x-nonce");
        expect(scriptSrc(policy)).toBe(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${extra}`);
        expect(policy?.replace(` 'nonce-${nonce}' 'strict-dynamic'`, "")).toBe(fallback);
      });
    } finally {
      env.restore();
    }
  });

  it("uses a fresh server nonce for rendering and the response on every request", () => {
    const request = new NextRequest("https://example.test/settings", {
      headers: { "x-nonce": "client", "Content-Security-Policy": "script-src 'nonce-client'" },
    });
    const { headers } = proxy(request);
    const nonce = headers.get("x-middleware-request-x-nonce");
    const policy = headers.get("Content-Security-Policy");
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(nonce).not.toBe(proxy(request).headers.get("x-middleware-request-x-nonce"));
    expect(scriptSrc(policy)).toContain(`'nonce-${nonce}'`);
    expect(headers.get("x-middleware-request-content-security-policy")).toBe(policy);
    expect(headers.has("x-nonce")).toBe(false);
  });

  const project = "https://sample-project.supabase.co";
  it.each([
    { url: project, expected: project, mode: "production", vercel: "1" },
    { url: ` \t${project}/\r\n`, expected: project, vercel: "1" },
    { url: `${project}\n`, expected: project },
    { url: project + "/", expected: project, mode: "development" },
    { url: "https://Sample-Project.supabase.co:443/", expected: project },
    { url: SMOKE_API, isolated: "true", expected: SMOKE_API },
    { url: SMOKE_API + " ", isolated: "true" },
    { url: SMOKE_API, isolated: "true", ci: "false" },
    { url: SMOKE_API, isolated: "true", vercel: "1" },
    { url: SMOKE_API },
    { url: project, isolated: "true" },
    { url: undefined },
    { url: "https://*.supabase.co" },
    { url: "https://xn--a.supabase.co" },
    { url: "  \n" },
    { url: "https://sample-\nproject.supabase.co" },
    { url: `${project}\nhttps://other.example.test` },
    { url: "http://sample-project.supabase.co" },
    { url: "https://sample-project.supabase.co.example.test" },
    { url: "https://user@sample-project.supabase.co" },
    { url: project + ":8443" },
    { url: project + "/path" },
    { url: project + "?query" },
    { url: project + "#fragment" },
    { url: project + " https://other.example.test" },
  ])("restricts connect-src to the matching environment %#", async ({
    url, expected, isolated, vercel, mode = "production", ci = "true",
  }) => {
    const env = jest.replaceProperty(process, "env", {
      ...process.env, NODE_ENV: mode as NodeJS.ProcessEnv["NODE_ENV"], CI: ci,
      E2E_ISOLATED: isolated, VERCEL: vercel, NEXT_PUBLIC_SUPABASE_URL: url,
    });
    try {
      await jest.isolateModulesAsync(async () => {
        const { securityHeaders } = await import("./next.config");
        const csp = securityHeaders.find(({ key }) => key === "Content-Security-Policy")?.value;
        const pageCsp = proxy(new NextRequest("https://example.test/")).headers.get("Content-Security-Policy");
        for (const policy of [csp, pageCsp]) {
          const rules = policy?.split("; ").filter(rule => rule.startsWith("connect-src"));
          expect(rules).toEqual([expected ? `connect-src 'self' ${expected}` : "connect-src 'self'"]);
        }
      });
    } finally {
      env.restore();
    }
  });
});
