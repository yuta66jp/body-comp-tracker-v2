jest.mock("next/headers", () => ({
  cookies: async () => new Map([[AUTH_ACCESS_TOKEN_COOKIE, { value: "test-session" }]]),
}));

jest.mock("@supabase/supabase-js", () => ({ createClient: jest.fn() }));

import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@/lib/auth/session";
import { GET } from "./route";

const originalEnv = process.env;
const mockGetUser = jest.fn();

function makeRequest(host = "localhost:3000", headers: Record<string, string> = {}) {
  return new NextRequest(`http://${host}/api/google-health/poc?start=2026-05-01&end=2026-05-01`, {
    headers: { host, Authorization: "Bearer request-token", ...headers },
  });
}

describe("GET /api/google-health/poc", () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NODE_ENV: "development",
      GOOGLE_HEALTH_POC_ENABLED: "true",
      GOOGLE_HEALTH_ACCESS_TOKEN: "unused-env-token",
      ALLOWED_AUTH_EMAIL: "owner@example.invalid",
    };
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_TARGET_ENV;
    mockGetUser.mockReset().mockResolvedValue({ data: { user: { email: "Owner@example.invalid" } } });
    (createClient as jest.Mock).mockReset().mockReturnValue({
      auth: { getUser: mockGetUser }, rpc: async () => ({ data: "ready" }),
    });
    fetchSpy = jest.spyOn(global, "fetch").mockImplementation(async () => Response.json({ dataPoints: [] }));
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    process.env = originalEnv;
  });

  it.each([
    { NODE_ENV: "production" },
    { NODE_ENV: "production", VERCEL_ENV: "production" },
    { NODE_ENV: "production", VERCEL_ENV: "preview" },
    { NODE_ENV: "test" },
    { VERCEL_ENV: "production" },
    { VERCEL_ENV: "preview" },
    { VERCEL_TARGET_ENV: "staging" },
    { VERCEL: "1" },
    { GOOGLE_HEALTH_POC_ENABLED: "false" },
    { GOOGLE_HEALTH_POC_ENABLED: undefined },
    { ALLOWED_AUTH_EMAIL: undefined },
    { ALLOWED_AUTH_EMAIL: "  " },
  ])("利用条件を満たさない場合は認証・外部通信の前に拒否する %j", async (env) => {
    Object.assign(process.env, env);

    const response = await GET(makeRequest());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
    expect(createClient).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    makeRequest("preview.example.invalid"),
    makeRequest("localhost", { host: "app.example.invalid" }),
    makeRequest("localhost", { "x-forwarded-host": "app.example.invalid" }),
  ])("ローカル以外のホストは拒否する %#", async (request) => {
    expect((await GET(request)).status).toBe(403);
    expect(createClient).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("追加認証前は外部通信しない", async () => {
    (createClient as jest.Mock).mockReturnValueOnce({
      auth: { getUser: mockGetUser }, rpc: async () => ({ data: "verify" }),
    });
    expect((await GET(makeRequest())).ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([null, { email: "other@example.invalid" }])("許可した利用者以外は取得できない %#", async (user) => {
    mockGetUser.mockResolvedValue({ data: { user } });

    expect((await GET(makeRequest())).status).toBe(401);
    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(["", "Basic invalid", "Bearer a, Bearer b"])("有効な Bearer がなければ環境変数で代替しない %#", async (authorization) => {
    const request = makeRequest();
    if (authorization) request.headers.set("Authorization", authorization);
    else request.headers.delete("Authorization");

    expect((await GET(request)).status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("許可された利用者でも日付範囲が不正なら Google に送信しない", async () => {
    const request = makeRequest();
    request.nextUrl.searchParams.set("start", "invalid");
    expect((await GET(request)).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(["localhost:3000", "127.0.0.1:3000", "[::1]:3000"])("開発時は許可済みセッションとリクエストのトークンで取得する %s", async (host) => {
    const response = await GET(makeRequest(host));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalled();
    for (const [url, init] of fetchSpy.mock.calls) {
      expect(new URL(url).origin).toBe("https://health.googleapis.com");
      expect(init.headers.Authorization).toBe("Bearer request-token");
    }
    const body = await response.json();
    expect(body.range.startDate).toBe("2026-05-01");
    expect(body.results.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain("request-token");
  });
});
