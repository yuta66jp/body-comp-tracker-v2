import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { RECIPE_FOOD, SMOKE_API, SMOKE_EMAIL, SMOKE_FOOD, smokeCredentials, verifySmokeCleanup } from "./smokeEnv.ts";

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

const write = process.env.E2E_WRITE_TESTS === "true";
const recipes = process.env.E2E_RECIPE_TESTS === "true";

async function seed({ API_URL, ANON_KEY, SERVICE_ROLE_KEY }, password) {
  if (API_URL !== SMOKE_API || !ANON_KEY || !SERVICE_ROLE_KEY) {
    throw new Error("一時 Supabase の接続情報が不正です。");
  }
  const admin = createClient(API_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    // The synchronous build and browser groups can outlive the local gateway's
    // idle timeout. Do not reuse a seed connection for the recovery exercise.
    global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Connection", "close");
      return fetch(input, { ...init, headers, redirect: "error" });
    } },
  });
  const { data, error } = await admin.auth.admin.createUser({
    email: SMOKE_EMAIL, password, email_confirm: true,
  });
  if (error || !data.user) throw new Error("テストユーザーの作成に失敗しました。");
  const food = await admin.from("food_master").insert({
    user_id: data.user.id, name: SMOKE_FOOD, protein: 12, fat: 6, carbs: 60, calories: 342,
  });
  if (food.error) throw new Error("テスト用の食品を登録できませんでした。");
  if (write) {
    const age = await admin.from("settings").insert({ user_id: data.user.id, key: "age", value_num: 30 });
    if (age.error) throw new Error("年齢の初期化に失敗しました。");
  }
  if (recipes) {
    const ingredient = await admin.from("food_master").insert({
      user_id: data.user.id, name: RECIPE_FOOD, protein: 20, fat: 1, carbs: 0, calories: 100,
    });
    if (ingredient.error) throw new Error("料理用の食品を登録できませんでした。");
  }
  return { userId: data.user.id, admin };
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
[auth.mfa.totp]
enroll_enabled = true
verify_enabled = true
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
  // 自分で起動したコンテナにのみ接続し、テスト利用者の作成前に検証する。
  if (write) {
    const sqlFiles = readdirSync("supabase/tests").filter(name => name.endsWith(".test.sql")).sort();
    if (!sqlFiles.length) throw new Error("SQL テストがありません。");
    for (const name of sqlFiles) {
      console.log(`SQL test: ${name}`);
      run("docker", ["exec", "-i", `supabase_db_${projectId}`, "psql", "-X", "-U", "postgres",
        "-d", "postgres", "-v", "ON_ERROR_STOP=1"], { input: readFileSync(join("supabase/tests", name)) });
    }
    console.log(`SQL tests: ${sqlFiles.length} passed`);
  }
  const { userId, admin } = await seed(status, password);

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
  const testEnv = {
    ...env, E2E_AUTH_EMAIL: SMOKE_EMAIL, E2E_AUTH_PASSWORD: password, E2E_TEST_USER_ID: userId,
    E2E_WRITE_TESTS: String(write), E2E_RECIPE_TESTS: String(recipes),
  };
  smokeCredentials(testEnv);
  run("npm", ["run", "build"], { env, stdio: "inherit" });
  // JSON には画面や通信の詳細が含まれ得るため、件数と失敗箇所だけをログに出す。
  const specs = ["e2e/smoke.spec.ts"];
  if (write) specs.push("e2e/write-flows.spec.ts");
  if (recipes) specs.push("e2e/recipes.spec.ts");
  const expected = 11 + (write ? 5 : 0) + (recipes ? 2 : 0);
  function checkGroup(specs, expected, extraEnv = {}) {
    const result = spawnSync("npm", ["run", "--silent", "e2e", "--", ...specs, "--reporter=json"], {
      env: { ...testEnv, ...extraEnv }, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    });
    const report = parseReport(result.stdout, "Playwright");
    const { stats } = report;
    if (result.status !== 0 || stats.expected !== expected || stats.skipped || stats.flaky || stats.unexpected) {
      for (const suite of [...report.suites, ...report.suites.flatMap(s => s.suites ?? [])]) {
        for (const spec of suite.specs) {
          if (!spec.ok) {
            console.error(`${spec.file}:${spec.line} failed`);
            // ページ内容・通信・スタックを出さず、テスト内の失敗行を特定する。
            for (const test of spec.tests) {
              for (const result of test.results) {
                const line = result.error?.location?.line;
                if (Number.isInteger(line)) console.error(`${spec.file}:${line} check failed`);
                // 注釈の自由記述は出力せず、既知のフラグと件数だけを通す。
                const counts = result.annotations?.find(a => a.type === "monthly-goal-counts")?.description;
                if (typeof counts === "string" && /^[01] [01] [01](?: \d{1,4}){8}$/.test(counts)) {
                  console.error("Monthly goal: editing sameMonth panelVisible table/visible row/visible badge/visible input/visible", counts);
                }
              }
            }
          }
        }
      }
      throw new Error(`全 ${expected} 件の E2E テストが成功する必要があります。`);
    }
  }
  checkGroup(specs, expected);
  console.log("Smoke tests: 11 passed, 0 skipped");
  if (write) console.log("Write tests: 5 passed, 0 skipped");
  if (recipes) console.log("Recipe tests: 2 passed, 0 skipped");
  if (write) {
    run("docker", ["exec", "-i", `supabase_db_${projectId}`, "psql", "-X", "-U", "postgres",
      "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", `smoke_id=${userId}`],
      { input: readFileSync("e2e/tdee-fixture.sql") });
    checkGroup(["e2e/tdee.spec.ts"], 2);
    console.log("TDEE tests: 2 passed, 0 skipped");
  }
  if (recipes) {
    checkGroup(["e2e/foods.spec.ts"], 6);
    console.log("Foods tests: 6 passed, 0 skipped");
  }
  if (write) {
    checkGroup(["e2e/settings.spec.ts"], 4);
    console.log("Settings tests: 4 passed, 0 skipped");
    run("docker", ["exec", "-i", `supabase_db_${projectId}`, "psql", "-X", "-U", "postgres",
      "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", `smoke_id=${userId}`],
      { input: readFileSync("e2e/forecast-fixture.sql") });
    checkGroup(["e2e/forecast-accuracy.spec.ts"], 6, { E2E_FORECAST_SCORE_FAILURE: "once" });
    console.log("Forecast tests: 6 passed, 0 skipped");
  }
  // 新しい食品と食事予定を作るため、初期の食品件数や記録に依存する確認を終えてから実行する。
  if (recipes) {
    checkGroup(["e2e/meal-units.spec.ts"], 2);
    console.log("Meal unit tests: 2 passed, 0 skipped");
  }
  if (write) {
    run("docker", ["exec", "-i", `supabase_db_${projectId}`, "psql", "-X", "-U", "postgres",
      "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", `smoke_id=${userId}`],
      { input: readFileSync("e2e/export-fixture.sql") });
    checkGroup(["e2e/export.spec.ts"], 1);
    console.log("Export tests: 1 passed, 0 skipped");

    // Last group only. The browser never receives the administrative client.
    checkGroup(["e2e/mfa.spec.ts"], 1, { E2E_MFA_PROJECT: projectId, E2E_MFA_STAGE: "enroll" });
    const factors = await admin.auth.admin.mfa.listFactors({ userId });
    if (factors.error || factors.data.factors.length !== 2) throw new Error("Unexpected test factor count");
    for (const factor of factors.data.factors) {
      const result = await admin.auth.admin.mfa.deleteFactor({ userId, id: factor.id });
      if (result.error) throw new Error("Unable to simulate loss of test devices");
    }
    checkGroup(["e2e/mfa.spec.ts"], 1, { E2E_MFA_PROJECT: projectId, E2E_MFA_STAGE: "recover" });
    console.log("Authenticator tests: 2 passed, 0 skipped");
  }
} finally {
  // 毎回生成した専用 project_id の一時環境に限定する。
  cli("stop", "--project-id", projectId, "--no-backup");
  const label = `label=com.supabase.cli.project=${projectId}`;
  const containers = run("docker", ["ps", "-aq", "--filter", label]);
  const volumes = run("docker", ["volume", "ls", "-q", "--filter", label]);
  verifySmokeCleanup(containers, volumes);
  console.log("Isolated DB cleanup verified.");
}
