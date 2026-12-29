import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { SMOKE_API, SMOKE_EMAIL, SMOKE_FOOD, smokeCredentials } from "./smokeEnv.ts";

// CLI の出力には鍵が含まれるため、失敗時もコマンド出力をそのまま表示しない。
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed (exit ${result.status})`);
  return result.stdout;
}

function parseReport(output, label) {
  try {
    return JSON.parse(output);
  } catch {
    // JSON.parse のエラーには入力の一部が含まれる。
    throw new Error(`${label} の実行結果を取得できませんでした。`);
  }
}

async function seed({ API_URL, ANON_KEY, SERVICE_ROLE_KEY }, password) {
  if (API_URL !== SMOKE_API || !ANON_KEY || !SERVICE_ROLE_KEY) {
    throw new Error("一時 Supabase の接続情報が不正です。");
  }
  const admin = createClient(API_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, redirect: "error" }) },
  });
  const { data, error } = await admin.auth.admin.createUser({
    email: SMOKE_EMAIL, password, email_confirm: true,
  });
  if (error || !data.user) throw new Error("テストユーザーの作成に失敗しました。");
  const food = await admin.from("food_master").insert({
    user_id: data.user.id, name: SMOKE_FOOD, protein: 12, fat: 6, carbs: 60, calories: 342,
  });
  if (food.error) throw new Error("テスト用の食品を登録できませんでした。");
}

// Next.js が作業中の .env.local 等を読み込まない、専用の checkout で実行する。
if (
  [".env", ".env.local", ".env.production", ".env.production.local"].some(existsSync) ||
  process.env.VERCEL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.ALLOWED_AUTH_EMAIL ||
  process.env.E2E_AUTH_EMAIL || process.env.E2E_AUTH_PASSWORD
) {
  throw new Error("通常環境の設定がない作業ディレクトリで実行してください。");
}
if (run("supabase", ["--version"]).trim() !== "2.75.0") {
  throw new Error("Supabase CLI 2.75.0 が必要です。");
}

const workdir = mkdtempSync(join(tmpdir(), "smoke-"));
const project = join(workdir, "supabase");
const projectId = `smoke-${randomBytes(10).toString("hex")}`;
mkdirSync(project);
cpSync("supabase/migrations", join(project, "migrations"), { recursive: true });
writeFileSync(join(project, "config.toml"), `project_id = "${projectId}"
[api]
port = ${new URL(SMOKE_API).port}
[db]
port = 55322
shadow_port = 55320
major_version = 17
[db.seed]
enabled = false
[auth]
enable_signup = false
`);

const cli = (...args) => run("supabase", [...args, "--workdir", workdir]);
try {
  console.log("一時 Supabase を起動してマイグレーションを適用します。");
  // Linux bridge の既定の公開先を指定し、CLI が停止時に回収するプロジェクトに紐付ける。
  run("docker", [
    "network", "create", "--opt", "com.docker.network.bridge.host_binding_ipv4=127.0.0.1",
    "--label", `com.supabase.cli.project=${projectId}`, projectId,
  ]);
  cli("start", "--network-id", projectId, "--exclude",
    "realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor");
  const status = parseReport(cli("status", "-o", "json"), "Supabase");
  const password = randomBytes(32).toString("hex");
  await seed(status, password);

  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    CI: "true",
    NEXT_TELEMETRY_DISABLED: "1",
    E2E_ISOLATED: "true",
    NEXT_PUBLIC_SUPABASE_URL: SMOKE_API,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
    ALLOWED_AUTH_EMAIL: SMOKE_EMAIL,
  };
  const testEnv = { ...env, E2E_AUTH_EMAIL: SMOKE_EMAIL, E2E_AUTH_PASSWORD: password };
  smokeCredentials(testEnv);
  run("npm", ["run", "build"], { env, stdio: "inherit" });
  // JSON には画面や通信の詳細が含まれ得るため、件数と失敗箇所だけをログに出す。
  const result = spawnSync("npm", ["run", "--silent", "e2e:smoke", "--", "--reporter=json"], {
    env: testEnv, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
  });
  const report = parseReport(result.stdout, "Playwright");
  const { stats } = report;
  if (result.status !== 0 || stats.expected !== 11 || stats.skipped || stats.flaky || stats.unexpected) {
    for (const suite of report.suites) {
      for (const spec of suite.specs) {
        if (!spec.ok) console.error(`smoke.spec.ts:${spec.line} failed`);
      }
    }
    throw new Error("全 11 件の smoke テストが成功する必要があります。");
  }
  console.log("Smoke tests: 11 passed, 0 skipped");
} finally {
  // 毎回生成した専用 project_id の一時環境に限定する。
  cli("stop", "--project-id", projectId, "--no-backup");
}
