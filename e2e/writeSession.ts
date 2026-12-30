import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { SMOKE_API, writeCredentials } from "./smokeEnv";

/** 一時プロジェクトの一般ユーザーとして、画面とDB確認用の認証を揃える。 */
export async function loginForWrite(page: Page, baseURL: string | undefined, flag: "E2E_WRITE_TESTS" | "E2E_RECIPE_TESTS") {
  const credentials = writeCredentials(process.env, baseURL, flag);
  if (!credentials) throw new Error("書き込みテストが有効ではありません。");
  await page.context().route("**/*", route => {
    const origin = new URL(route.request().url()).origin;
    return origin === baseURL || origin === SMOKE_API ? route.continue() : route.abort();
  });

  const client = createClient(SMOKE_API, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, redirect: "error" }) },
  });
  const { email, password, userId } = credentials;
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session || data.user?.id !== userId) throw new Error("テスト利用者の確認に失敗しました。");
  const response = await page.request.post("/api/auth/session", {
    maxRedirects: 0,
    data: {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at,
    },
  });
  expect(response.ok()).toBe(true);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^(体重・体調|今日の体重を記録)$/ })).toBeVisible();
  return { client, userId };
}
