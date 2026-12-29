export const SMOKE_API = "http://127.0.0.1:55321";
export const SMOKE_EMAIL = "smoke@example.invalid";
export const SMOKE_FOOD = "E2E テスト用オートミール";

// ローカルの未認証確認以外は、ジョブ専用環境が揃うまでログインしない。
export function smokeCredentials(env: NodeJS.ProcessEnv) {
  const { E2E_AUTH_EMAIL: email, E2E_AUTH_PASSWORD: password } = env;
  if (!env.CI && env.E2E_ISOLATED !== "true" && !email && !password && env.E2E_REQUIRE_AUTH !== "true") {
    return null;
  }

  if (
    env.CI !== "true" ||
    env.E2E_ISOLATED !== "true" ||
    env.VERCEL ||
    env.NEXT_PUBLIC_SUPABASE_URL !== SMOKE_API ||
    !env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    env.ALLOWED_AUTH_EMAIL !== SMOKE_EMAIL ||
    email !== SMOKE_EMAIL ||
    !password?.trim()
  ) {
    throw new Error("認証済み smoke には隔離したテスト環境が必要です。");
  }
  return { email, password };
}

export const RECIPE_FOOD = "E2E 料理用食品";

export function writeCredentials(env: NodeJS.ProcessEnv, baseURL: string | undefined, flag: "E2E_WRITE_TESTS" | "E2E_RECIPE_TESTS") {
  if (env[flag] !== "true") return null;
  const credentials = smokeCredentials(env);
  const userId = env.E2E_TEST_USER_ID;
  if (!credentials || baseURL !== "http://localhost:3000" || !userId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(userId)) {
    throw new Error("書き込みテストには一時環境で作成した利用者が必要です。");
  }
  return { ...credentials, userId };
}

export function verifySmokeCleanup(containers: string, volumes: string) {
  if (containers.trim() || volumes.trim()) throw new Error("一時DBの後処理が完了していません。");
}
