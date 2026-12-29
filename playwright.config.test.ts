import { SMOKE_API, SMOKE_EMAIL, smokeCredentials, verifySmokeCleanup, writeCredentials } from "./e2e/smokeEnv";

describe("isolated smoke", () => {
  const env = {
    NODE_ENV: "test",
    CI: "true",
    E2E_ISOLATED: "true",
    NEXT_PUBLIC_SUPABASE_URL: SMOKE_API,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-key",
    ALLOWED_AUTH_EMAIL: SMOKE_EMAIL,
    E2E_AUTH_EMAIL: SMOKE_EMAIL,
    E2E_AUTH_PASSWORD: "test-password",
  } as const;

  it("accepts the local fixture and allows only unauthenticated checks outside CI", () => {
    expect(smokeCredentials(env)?.email).toBe(SMOKE_EMAIL);
    expect(smokeCredentials({ NODE_ENV: "test" })).toBeNull();
    expect(() => smokeCredentials({ NODE_ENV: "test", CI: "true" })).toThrow();
  });

  it("一時コンテナ・ボリュームが残ると失敗する", () => {
    expect(() => verifySmokeCleanup("db", "")).toThrow();
    expect(() => verifySmokeCleanup("", "db-data")).toThrow();
    expect(() => verifySmokeCleanup("", "\n")).not.toThrow();
  });

  const baseURL = "http://localhost:3000";
  const fixture = { ...env, E2E_TEST_USER_ID: "86100000-0000-0000-0000-000000000001" };

  it.each([undefined, "", "0", "false", "TRUE", "1"])("フラグ %p では書き込まない", value => {
    expect(writeCredentials({ ...fixture, E2E_WRITE_TESTS: value }, baseURL, "E2E_WRITE_TESTS")).toBeNull();
    expect(writeCredentials({ ...fixture, E2E_RECIPE_TESTS: value }, baseURL, "E2E_RECIPE_TESTS")).toBeNull();
  });

  it("明示的な有効化と専用ユーザー、隔離したサーバーをすべて必要とする", () => {
    const enabled = { ...fixture, E2E_WRITE_TESTS: "true" };
    expect(writeCredentials(enabled, baseURL, "E2E_WRITE_TESTS")?.userId).toBe(fixture.E2E_TEST_USER_ID);
    expect(writeCredentials(enabled, baseURL, "E2E_RECIPE_TESTS")).toBeNull();
    expect(() => writeCredentials(enabled, "https://example.invalid", "E2E_WRITE_TESTS")).toThrow();
    expect(() => writeCredentials({ ...enabled, E2E_TEST_USER_ID: undefined }, baseURL, "E2E_WRITE_TESTS")).toThrow();
  });

  it.each([
    { E2E_ISOLATED: undefined },
    { VERCEL: "1" },
    { NEXT_PUBLIC_SUPABASE_URL: undefined },
    { NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid" },
    { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" },
    { NEXT_PUBLIC_SUPABASE_ANON_KEY: "" },
    { ALLOWED_AUTH_EMAIL: "other@example.invalid" },
    { E2E_AUTH_EMAIL: undefined },
    { E2E_AUTH_EMAIL: "other@example.invalid" },
    { E2E_AUTH_PASSWORD: " " },
  ])("rejects invalid settings before login %#", (overrides) => {
    expect(() => smokeCredentials({ ...env, ...overrides })).toThrow();
    expect(() => writeCredentials({ ...fixture, E2E_WRITE_TESTS: "true", ...overrides }, baseURL, "E2E_WRITE_TESTS")).toThrow();
  });
});
