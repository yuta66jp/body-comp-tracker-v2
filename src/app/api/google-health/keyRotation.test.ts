import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { getGoogleHealthConnectionByUserId } from "@/lib/googleHealth/connections";
import { fetchGoogleHealthDailyMetrics, GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES } from "@/lib/googleHealth/dailyMetrics";
import { GOOGLE_HEALTH_OAUTH_STATE_COOKIE, GOOGLE_OAUTH_REVOKE_URL, GOOGLE_OAUTH_TOKEN_URL } from "@/lib/googleHealth/oauth";
import { decryptGoogleHealthToken, getGoogleHealthTokenEncryptionKey } from "@/lib/googleHealth/tokenCrypto";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import type { Database } from "@/lib/supabase/types";
import { GET as start } from "./oauth/start/route";
import { GET as callback } from "./oauth/callback/route";
import { POST as disconnect } from "./oauth/disconnect/route";
import { POST as sync } from "./daily-metrics/route";
import { GET as status } from "./status/route";

jest.mock("@/lib/supabase/server", () => ({
  getCurrentUser: async () => ({ id: "owner" }),
  createClient: jest.fn(),
}));
jest.mock("@/lib/supabase/serviceRole", () => ({ createServiceRoleClient: jest.fn() }));
jest.mock("@/lib/cache/revalidate", () => ({ revalidateAfterDailyLogMutation: jest.fn() }));
jest.mock("@/lib/googleHealth/dailyMetrics", () => ({
  ...jest.requireActual("@/lib/googleHealth/dailyMetrics"),
  fetchGoogleHealthDailyMetrics: jest.fn(),
}));

const origin = "https://app.invalid";
const base = origin + "/api/google-health";
const day = "2026-06-03";
const google = jest.fn();
const metrics = fetchGoogleHealthDailyMetrics as jest.Mock;
const saveMetrics = jest.fn();
const post = (path: string) => new NextRequest(base + path, { method: "POST", headers: { origin } });
const syncDay = () => sync(post(`/daily-metrics?start=${day}&end=${day}`));

async function connectionStatus() {
  const response = await status();
  expect(response.status).toBe(200);
  return response.json();
}

// 架空の利用者の接続情報だけをリクエスト間で保持し、暗号化・認可・更新は実装を通す。
function connectionStore() {
  type Connection = Database["private"]["Tables"]["google_health_connections"]["Insert"];
  let row: Connection | null = null;
  const remove = jest.fn((): { error: Error | null } => {
    row = null;
    return { error: null };
  });
  function forOwner<T>(run: () => T) {
    function eq(column: string, value: string) {
      if (column !== "user_id" || value !== "owner") throw new Error("Unexpected owner");
      return run();
    }
    return { eq };
  }
  const table = {
    select: () => forOwner(() => ({ maybeSingle: () => ({ data: row, error: null }) })),
    upsert(data: Connection) {
      if (data.user_id !== "owner") throw new Error("Unexpected owner");
      row = { last_sync_at: null, ...row, ...data };
      return { select: () => ({ single: () => ({ data: row, error: null }) }) };
    },
    update: (data: Partial<Connection>) => forOwner(() => {
      if (!row) throw new Error("Missing connection");
      row = { ...row, ...data };
      return { error: null };
    }),
    delete: () => forOwner(remove),
  };
  const schema = (name: string) => ({
    from(relation: string) {
      if (name !== "private" || relation !== "google_health_connections") throw new Error("Unexpected table");
      return table;
    },
  });
  (createServiceRoleClient as jest.Mock).mockReturnValue({ schema });
  return remove;
}

async function authorize(label: string, outcome: "grant" | "cancel" | "missingScope" | "noRefresh" = "grant") {
  const prompt = (await connectionStatus()).status === "not_connected" ? "" : "?prompt=consent";
  const redirect = await start(new NextRequest(base + "/oauth/start" + prompt));
  const state = new URL(redirect.headers.get("location")!).searchParams.get("state")!;
  const cookie = redirect.cookies.get(GOOGLE_HEALTH_OAUTH_STATE_COOKIE)!;
  const url = new URL(base + "/oauth/callback");
  url.searchParams.set("state", state);
  if (outcome === "cancel") {
    url.searchParams.set("error", "access_denied");
  } else {
    url.searchParams.set("code", "fixture");
    google.mockResolvedValueOnce(Response.json({
      token_type: "Bearer", expires_in: 3600,
      access_token: label + "-access",
      refresh_token: outcome === "noRefresh" ? undefined : label + "-refresh",
      scope: outcome === "missingScope" ? GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES[0] : GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES.join(" "),
    }));
  }
  const response = await callback(new NextRequest(url, { headers: { cookie: cookie.name + "=" + cookie.value } }));
  return new URL(response.headers.get("location")!).searchParams.get("google_health");
}

async function unlink(revoked = true) {
  google.mockResolvedValueOnce(new Response(null, { status: revoked ? 200 : 400 }));
  const response = await disconnect(post("/oauth/disconnect"));
  expect(await response.json()).toMatchObject({ disconnected: true, revoked, revokeAttempted: true });
  const [endpoint, request] = google.mock.lastCall;
  expect(endpoint).toBe(GOOGLE_OAUTH_REVOKE_URL);
  expect(request.body.get("token") === "old-refresh").toBe(true);
  expect((await connectionStatus()).status).toBe("not_connected");
  expect((await syncDay()).status).toBe(409);
  expect(metrics).not.toHaveBeenCalled();
}

let remove: ReturnType<typeof connectionStore>;

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(day + "T00:00:00Z") });
  jest.replaceProperty(process, "env", {
    NODE_ENV: "test",
    GOOGLE_OAUTH_CLIENT_ID: "fixture",
    GOOGLE_OAUTH_CLIENT_SECRET: "fixture",
    GOOGLE_OAUTH_REDIRECT_URI: base + "/oauth/callback",
    GOOGLE_HEALTH_OAUTH_STATE_SECRET: randomBytes(32).toString("hex"),
    GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  });
  google.mockReset().mockRejectedValue(new Error("Unexpected external request"));
  jest.spyOn(global, "fetch").mockImplementation(google);
  remove = connectionStore();
  metrics.mockReset().mockResolvedValue({
    stepsResult: { ok: true, source: "reconcile", attempts: [] },
    sourceResults: [], weightResult: { ok: true }, weightMetrics: { metrics: [], skipped: [] },
    dailyMetrics: [{ date: day, stepCount: 1200 }],
  });
  saveMetrics.mockReset().mockResolvedValue({ error: null });
  (createClient as jest.Mock).mockResolvedValue({
    from: (table: string) => {
      if (table === "google_health_daily_metrics") return { upsert: saveMetrics };
      if (table !== "daily_logs") throw new Error("Unexpected table");
      return { select: () => ({ eq: () => ({ in: () => ({ data: [{ log_date: day }], error: null }) }) }) };
    },
  });
  expect(await authorize("old")).toBe("connected");
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("解除後に鍵を交換し、新しい認可で初回同期と期限後の更新・同期を完了する", async () => {
  const oldKey = getGoogleHealthTokenEncryptionKey();
  await unlink();
  process.env.GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  expect(await authorize("new")).toBe("connected");
  const connection = await getGoogleHealthConnectionByUserId("owner");
  expect(() => decryptGoogleHealthToken(connection?.encrypted_refresh_token, { key: oldKey }))
    .toThrow("google_health_token_decryption_failed");
  expect((await connectionStatus()).lastSyncAt).toBeNull();
  expect(await (await syncDay()).json()).toMatchObject({ ok: true, savedDates: [day] });
  expect(metrics.mock.lastCall[0].accessToken === "new-access").toBe(true);
  expect((await connectionStatus()).lastSyncAt).toBe(new Date().toISOString());

  jest.setSystemTime(Date.now() + 61 * 60_000);
  google.mockResolvedValueOnce(Response.json({ access_token: "renewed-access", expires_in: 3600 }));
  expect((await syncDay()).status).toBe(200);
  const [endpoint, request] = google.mock.lastCall;
  expect(endpoint).toBe(GOOGLE_OAUTH_TOKEN_URL);
  expect(request.body.get("grant_type")).toBe("refresh_token");
  expect(request.body.get("refresh_token") === "new-refresh").toBe(true);
  expect(metrics.mock.lastCall[0].accessToken === "renewed-access").toBe(true);
  expect(saveMetrics).toHaveBeenCalledTimes(2);
  expect(await connectionStatus()).toMatchObject({ status: "connected", lastSyncAt: new Date().toISOString() });
});

it("Google 側の解除が未確認でもアプリの同期を止め、旧鍵だけでは再開しない", async () => {
  await unlink(false);
  expect(await (await disconnect(post("/oauth/disconnect"))).json()).toMatchObject({
    alreadyDisconnected: true, revoked: false, revokeAttempted: false,
  });
  expect(remove).toHaveBeenCalledTimes(1);
  expect(google).toHaveBeenCalledTimes(2);
  expect(saveMetrics).not.toHaveBeenCalled();
});

it("旧鍵がないときは Google 側の解除を未確認とし、アプリ側の同期を止める", async () => {
  delete process.env.GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY;
  google.mockClear();
  const response = await disconnect(post("/oauth/disconnect"));
  expect(await response.json()).toMatchObject({ disconnected: true, revoked: false, revokeAttempted: false });
  expect(google).not.toHaveBeenCalled();
  expect((await connectionStatus()).status).toBe("not_connected");
  expect((await syncDay()).status).toBe(409);
  expect(saveMetrics).not.toHaveBeenCalled();
});

it("アプリ側の解除で中断したら未完了とし、同じ鍵のまま解除をやり直す", async () => {
  remove.mockReturnValueOnce({ error: new Error("fixture") });
  google.mockResolvedValueOnce(new Response(null, { status: 200 }));
  await expect(disconnect(post("/oauth/disconnect"))).rejects.toThrow("google_health_connection_delete_failed");
  await unlink(false);
  expect(remove).toHaveBeenCalledTimes(2);
});

it("設定の反映失敗・同意の中断・権限不足では同期せず、新しい認可で復旧する", async () => {
  await unlink();
  process.env.GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY = "";
  expect(await authorize("interrupted")).toBe("error");
  expect((await connectionStatus()).status).toBe("not_connected");
  process.env.GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  expect(await authorize("retry", "cancel")).toBe("cancelled");
  expect((await syncDay()).status).toBe(409);
  expect(await authorize("retry", "noRefresh")).toBe("reauthorization_required");
  expect((await syncDay()).status).toBe(409);
  expect(await authorize("retry", "missingScope")).toBe("scope_missing");
  expect((await syncDay()).status).toBe(403);
  expect(metrics).not.toHaveBeenCalled();
  expect(await authorize("new")).toBe("connected");
  expect((await syncDay()).status).toBe(200);
});

it("再連携後の保存失敗を完了扱いにせず、新しい鍵を保って再同期する", async () => {
  await unlink();
  process.env.GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  expect(await authorize("new")).toBe("connected");
  jest.spyOn(console, "error").mockImplementation(() => {});
  saveMetrics.mockResolvedValueOnce({ error: { message: "fixture" } });
  expect((await syncDay()).status).toBe(500);
  expect(await connectionStatus()).toMatchObject({ lastSyncAt: null, lastErrorCode: "google_health_daily_metrics_save_failed" });
  expect((await syncDay()).status).toBe(200);
  expect(await connectionStatus()).toMatchObject({ lastSyncAt: new Date().toISOString(), lastErrorCode: null });
});
