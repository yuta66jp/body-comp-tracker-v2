import { SMOKE_API, SMOKE_EMAIL, smokeCredentials } from "./e2e/smokeEnv";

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
  });
});
