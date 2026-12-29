import { defineConfig, devices } from "@playwright/test";
import { smokeCredentials } from "./e2e/smokeEnv";

const isolated = process.env.E2E_ISOLATED === "true";
if (isolated || process.env.npm_lifecycle_event === "e2e:smoke") {
  smokeCredentials(process.env);
}

/**
 * E2E テスト設定。
 *
 * ## webServer の使い分け
 * - ローカル: `next dev` を自動起動。既存サーバーを再利用可能。
 * - CI: `next start` を使用。ビルド済み `.next` が必要なため CI ワークフローで先に build を実行すること。
 *
 * ## テスト種別
 * - smoke tests (e2e/smoke.spec.ts): 認証済みの画面は一時 Supabase を使った専用ビルドで確認する。
 * - write-flows (e2e/write-flows.spec.ts): 保存系フロー。E2E_WRITE_TESTS=true かつテスト用 Supabase 環境が必要。
 *   デフォルトではスキップ（本番データへの書き込みを避けるため）。
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  preserveOutput: isolated ? "never" : "always",
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: isolated ? "off" : "on-first-retry",
    serviceWorkers: isolated ? "block" : "allow",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.CI ? "chrome" : undefined,
      },
    },
  ],
  webServer: {
    // CI では next start (ビルド済み前提)、ローカルでは next dev
    command: isolated
      ? "node --import ./e2e/guard-fetch.mjs node_modules/next/dist/bin/next start --hostname 127.0.0.1"
      : process.env.CI ? "npm run start" : "npm run dev",
    env: isolated ? { E2E_AUTH_PASSWORD: "" } : undefined,
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI && !isolated,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
