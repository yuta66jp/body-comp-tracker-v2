import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { SMOKE_API, writeCredentials } from "./smokeEnv";
import { loginForWrite } from "./writeSession";

// RFC 6238 for the throwaway Auth service only. Never write keys/codes to fixtures or reports.
function authenticator(secret: string) {
  const bits = [...secret.replace(/=+$/, "")].map(c =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2)));
  let last = -1;
  return async () => {
    while (Math.floor(Date.now() / 30000) === last || Date.now() % 30000 > 27000) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    last = Math.floor(Date.now() / 30000);
    const moving = Buffer.alloc(8);
    moving.writeBigUInt64BE(BigInt(last));
    const mac = createHmac("sha1", key).update(moving).digest();
    return String((mac.readUInt32BE(mac.readUInt8(19) & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  };
}

test.describe.configure({ retries: 0 });
test("認証端末の登録、変更、失効と復旧", async ({ page, baseURL, request }) => {
  test.setTimeout(200_000);
  page.setDefaultTimeout(12_000);
  const credentials = writeCredentials(process.env, baseURL, "E2E_WRITE_TESTS");
  const project = process.env.E2E_MFA_PROJECT;
  const stage = process.env.E2E_MFA_STAGE;
  if (!credentials || !project || !/^smoke-[a-f0-9]{20}$/.test(project) ||
      !["enroll", "recover"].includes(stage ?? "")) return test.skip();
  const { email, password, userId } = credentials;
  function policy(mode: "required" | "locked" | "recovery") {
    // Same randomly named local container as run-smoke.mjs. No credentials in argv.
    execFileSync("docker", ["exec", "-i", "supabase_db_" + project, "psql", "-X", "-U", "postgres",
      "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
      input: `UPDATE private.mfa_policy SET mode='${mode}', owner_id='${userId}',
        recovery_until=${mode === "recovery" ? "now() + interval '15 minutes'" : "NULL"}
        WHERE singleton;`, stdio: ["pipe", "ignore", "ignore"],
    });
  }
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const code = page.getByLabel("6桁の認証コード");
  const security = page.locator("#panel-security");
  async function signIn() {
    await page.getByLabel("メールアドレス").fill(email);
    await page.getByLabel("パスワード", { exact: true }).fill(password);
    await button("ログイン").click();
  }
  async function recheck() {
    await page.getByLabel("現在のパスワード").fill(password);
    await button("本人確認を進める").click();
  }
  async function verify(next: () => Promise<string>, label = "認証する") {
    await code.fill(await next());
    await button(label).click();
  }
  async function selectDevice(label: RegExp) {
    const menu = page.getByRole("combobox", { name: "認証端末" });
    await menu.selectOption({ label: await menu.getByRole("option", { name: label }).innerText() });
  }
  async function register() {
    await button("QRコードを表示").click();
    const image = page.getByAltText("認証アプリ登録用QRコード");
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
    await button("手動入力用キーを表示").click();
    const next = authenticator(await page.locator("form").filter({ has: image }).locator("code").innerText());
    await verify(next, "登録を確定");
    return next;
  }
  async function denyPartial() {
    const client = createClient(SMOKE_API, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, { ...init, redirect: "error" }) },
    });
    const { data: { session } } = await client.auth.signInWithPassword({ email, password });
    if (!session || session.user.id !== userId) throw new Error("Wrong fixture");
    const response = await request.post("/api/auth/session", { data: {
      accessToken: session.access_token, refreshToken: session.refresh_token, expiresAt: session.expires_at,
    } });
    expect(response.status()).toBe(403);
    const { data, error } = await client.from("food_master").select("name");
    expect(error === null).toBe(true);
    expect(data?.length).toBe(0);
    const read = await request.get("/api/client-data?resource=food_master", {
      headers: { cookie: "bc_auth_access_token=" + session.access_token },
    });
    expect(read.status()).toBe(401);
    await client.auth.signOut({ scope: "local" });
  }

  if (stage === "enroll") {
    await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
    await page.goto("/settings#settings-security");
    await button("二段階認証を設定する").click();
    await recheck();
    await button("QRコードを表示").click();
    await button("キャンセル").click();
    await button("二段階認証を設定する").click();
    await recheck();
    const first = await register();
    await expect(security).toContainText("1件です");
    await expect(security.getByRole("button", { name: /を解除$/ })).toHaveCount(0);
    await button("認証端末を追加").click();
    await recheck();
    await verify(first);
    const backup = await register();
    await expect(security).toContainText("2件です");
    policy("required");
    await denyPartial();
    await button("ログアウト").click();
    await signIn();
    await button("キャンセル").click();
    await signIn();
    await selectDevice(/予備/);
    await verify(backup);
    await expect(security).toContainText("2件です");
    expect((await page.request.patch("/api/auth/session")).ok()).toBe(true);
    await page.reload();
    await expect(security).toContainText("2件です");
    await button("認証端末を追加").click();
    await recheck();
    await selectDevice(/予備/);
    await verify(backup);
    await register();
    await expect(security).toContainText("3件です");
    await security.getByRole("button", { name: /メイン.*を解除$/ }).click();
    await recheck();
    await selectDevice(/予備/);
    await verify(backup, "解除を確定");
    await expect(security).toContainText("2件です");
    policy("locked");
    expect((await page.request.get("/api/client-data?resource=food_master")).status()).toBe(401);
  } else {
    await page.context().route("**/*", route => {
      const origin = new URL(route.request().url()).origin;
      return origin === baseURL || origin === SMOKE_API ? route.continue() : route.abort();
    });
    policy("required");
    await denyPartial();
    policy("recovery");
    await page.goto("/");
    await signIn();
    const main = await register();
    await register();
    await expect(page.getByRole("status")).toContainText("再登録を確認");
    expect((await page.request.get("/api/client-data?resource=food_master")).status()).toBe(401);
    policy("required");
    await button("戻る").click();
    await signIn();
    await selectDevice(/メイン/);
    await verify(main);
    await expect(page.getByRole("navigation", { name: "メインナビゲーション" })).toBeVisible();
    await button("ログアウト").click();
    await expect(page.getByLabel("メールアドレス")).toBeVisible();
  }
});
