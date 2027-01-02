/**
 * smoke.spec.ts — 主要ページ表示確認 (smoke tests)
 *
 * 画面操作は読み取り専用。認証済みの確認には一時 Supabase を使用する。
 *
 * ## 確認内容
 * - 未認証時はログイン画面が表示される
 * - CI では認証済み主要ページも必須。通常のローカル実行では未認証のみ確認する
 * - 主要ページが HTTP 500 / "Application error" なしにロードできる
 * - NavBar (ナビゲーション) が表示される
 * - NavBar リンクから設定ページへの遷移が動作する
 */

import { test, expect } from "@playwright/test";
import type { Page, Response } from "@playwright/test";
import { SMOKE_API, SMOKE_FOOD, smokeCredentials } from "./smokeEnv";

const credentials = smokeCredentials(process.env);

// ナビゲーションリンク名と URL の対応 (NavBar.tsx の NAV_ITEMS に準拠)
const MAIN_PAGES = [
  { path: "/",        navLabel: "ホーム" },
  { path: "/macro",   navLabel: "栄養" },
  { path: "/tdee",    navLabel: "TDEE" },
  { path: "/history", navLabel: "シーズン" },
  { path: "/forecast-accuracy", navLabel: "予測精度" },
  { path: "/foods",   navLabel: "食品DB" },
  { path: "/settings",navLabel: "設定" },
] as const;

test.beforeEach(async ({ context, baseURL }) => {
  if (!credentials) return;
  await context.route("**/*", (route) => {
    const origin = new URL(route.request().url()).origin;
    return origin === baseURL || origin === SMOKE_API ? route.continue() : route.abort();
  });
});

async function expectLoginScreen(page: Page) {
  await expect(page.getByRole("heading", { name: "ログイン", exact: true })).toBeVisible();
  await expect(page.getByLabel("メールアドレス")).toBeVisible();
  await expect(page.getByLabel("パスワード")).toBeVisible();
}

async function login(page: Page): Promise<void> {
  if (!credentials) return test.skip(true, "認証済み smoke は専用環境で実行してください。");

  await page.goto("/");
  await expectLoginScreen(page);

  await page.getByLabel("メールアドレス").fill(credentials.email);
  await page.getByLabel("パスワード").fill(credentials.password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page.locator("nav").first()).toBeVisible();
}

test("未認証時はログイン画面が表示される", async ({ page }) => {
  const initial = await page.goto("/");
  await expectLoginScreen(page);
  if (!credentials) return;

  async function checkPolicy(response: Response | null) {
    if (!response) throw new Error("画面の応答がありません。");
    const policy = response.headers()["content-security-policy"];
    expect(policy?.split("; ").find(rule => rule.startsWith("connect-src"))).toBe(`connect-src 'self' ${SMOKE_API}`);
    // 認証同期後に再描画される DOM ではなく、ヘッダーと同じ応答の HTML を照合する。
    const html = await response.text();
    const nonce = policy?.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    const matches = await page.evaluate(({ html, nonce }) => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const scripts = [...doc.head.querySelectorAll("script")];
      return scripts.some(script => !script.hasAttribute("src")) &&
        scripts.every(script => script.getAttribute("nonce") === nonce);
    }, { html, nonce });
    expect(matches).toBe(true);
    return nonce;
  }
  const first = await checkPolicy(initial);
  const refreshed = await page.reload();
  await expectLoginScreen(page);
  const second = await checkPolicy(refreshed);
  expect(first === second).toBe(false);
});

for (const { path, navLabel } of MAIN_PAGES) {
  test(`${navLabel} ページが表示できる (${path})`, async ({ page }) => {
    await login(page);

    const response = await page.goto(path);
    expect(response?.status(), `${path} should not return HTTP 500`).toBeLessThan(500);

    // layout.tsx には desktop NavBar と mobile bottom nav の 2 つの nav がある。
    // Desktop Chrome project では先頭の desktop NavBar が表示されることを確認する。
    const nav = page.getByRole("navigation", { name: "メインナビゲーション" });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link", { name: navLabel, exact: true })).toHaveAttribute("aria-current", "page");

    // Next.js の Application error ページが出ていないこと
    await expect(page.getByText("Application error")).not.toBeVisible();
    if (path === "/foods") {
      await expect(page.getByRole("button", { name: SMOKE_FOOD + "の詳細", exact: true })).toBeVisible();
    }
  });
}

test("設定ページ: 設定セクションが表示できる", async ({ page }) => {
  await login(page);
  await page.goto("/settings");

  // h1 "設定" が表示される
  await expect(page.getByRole("heading", { name: "設定", exact: true })).toBeVisible();

  const settings = page.getByRole("navigation", { name: "設定項目" });
  await expect(settings.getByRole("button")).toHaveCount(7);
  await expect(settings.getByRole("button", { name: /セキュリティ/ })).toBeVisible();
  await settings.getByRole("button", { name: /シーズンと体重目標/ }).click();
  await expect(page.getByRole("button", { name: /^(シーズンを開始|目標を変更)$/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "シーズン設定" })).toBeVisible();
  if (await page.getByRole("button", { name: "目標を変更" }).isVisible()) {
    await expect(page.getByRole("heading", { name: "月別目標", exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "身体情報と活動係数", exact: true })).toBeHidden();
});

test("PCとスマホのホームからシーズン履歴を開き、一覧を確認して戻れる", async ({ page }) => {
  await login(page);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
    const nav = page.getByRole("navigation", { name: width < 768 ? "モバイルナビゲーション" : "メインナビゲーション" });
    const home = nav.getByRole("link", { name: "ホーム", exact: true });
    const seasons = nav.getByRole("link", { name: "シーズン", exact: true });
    await expect(home).toHaveAttribute("aria-current", "page");
    await seasons.click();
    await expect(page).toHaveURL("/history");
    await expect(seasons).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: /^シーズン(履歴|比較)$/, level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: /シーズン一覧/, level: 2 })).toBeVisible();
    await home.click();
    await expect(page).toHaveURL("/");
    await expect(home).toHaveAttribute("aria-current", "page");
  }
});

test("NavBar リンクからホーム → 設定ページへ遷移できる", async ({ page }) => {
  await login(page);

  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const nav = page.getByRole("navigation", { name: width < 768 ? "モバイルナビゲーション" : "メインナビゲーション" });
    await expect(nav.getByRole("link", { name: "ホーム" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "シーズン" })).toHaveAttribute("href", "/history");
    expect(await nav.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  // NavBar の「設定」リンクをクリック
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await page.waitForURL("/settings");

  await expect(page.getByRole("heading", { name: "設定", exact: true })).toBeVisible();
});
