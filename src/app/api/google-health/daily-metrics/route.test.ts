jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(),
  getCurrentUser: jest.fn(),
}));

jest.mock("@/lib/googleHealth/dailyMetrics", () => ({
  ...jest.requireActual("@/lib/googleHealth/dailyMetrics"),
  GOOGLE_HEALTH_DAILY_REQUIRED_SCOPES: ["scope-a", "scope-b"],
  fetchGoogleHealthDailyMetrics: jest.fn(),
}));

jest.mock("@/lib/googleHealth/connections", () => ({
  markGoogleHealthConnectionError: jest.fn(),
  markGoogleHealthConnectionSynced: jest.fn(),
  resolveGoogleHealthStoredAccessToken: jest.fn(),
}));

jest.mock("@/lib/googleHealth/saveDailyMetrics", () => ({
  saveGoogleHealthDailyMetrics: jest.fn(),
}));

jest.mock("@/lib/googleHealth/saveWeightMetrics", () => ({
  saveGoogleHealthWeightMetrics: jest.fn(),
}));

jest.mock("@/lib/cache/revalidate", () => ({
  revalidateAfterDailyLogMutation: jest.fn(),
}));

import { NextRequest } from "next/server";
import { revalidateAfterDailyLogMutation } from "@/lib/cache/revalidate";
import {
  markGoogleHealthConnectionError,
  markGoogleHealthConnectionSynced,
  resolveGoogleHealthStoredAccessToken,
} from "@/lib/googleHealth/connections";
import { fetchGoogleHealthDailyMetrics } from "@/lib/googleHealth/dailyMetrics";
import { saveGoogleHealthDailyMetrics } from "@/lib/googleHealth/saveDailyMetrics";
import { saveGoogleHealthWeightMetrics } from "@/lib/googleHealth/saveWeightMetrics";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { POST } from "./route";

const mockCreateClient = createClient as jest.Mock;
const mockGetCurrentUser = getCurrentUser as jest.Mock;
const mockResolveStoredAccessToken = resolveGoogleHealthStoredAccessToken as jest.Mock;
const mockMarkConnectionError = markGoogleHealthConnectionError as jest.Mock;
const mockMarkConnectionSynced = markGoogleHealthConnectionSynced as jest.Mock;
const mockFetchGoogleHealthDailyMetrics = fetchGoogleHealthDailyMetrics as jest.Mock;
const mockSaveGoogleHealthDailyMetrics = saveGoogleHealthDailyMetrics as jest.Mock;
const mockSaveGoogleHealthWeightMetrics = saveGoogleHealthWeightMetrics as jest.Mock;
const mockRevalidate = revalidateAfterDailyLogMutation as jest.Mock;

function makeRequest(args?: {
  start?: string;
  end?: string;
  authorization?: string;
  origin?: string | null;
}): NextRequest {
  const url = new URL("http://localhost/api/google-health/daily-metrics");
  if (args?.start) url.searchParams.set("start", args.start);
  if (args?.end) url.searchParams.set("end", args.end);

  const headers = new Headers();
  if (args?.authorization) headers.set("Authorization", args.authorization);
  if (args?.origin !== null) headers.set("Origin", args?.origin ?? "http://localhost");

  return new NextRequest(url.toString(), {
    method: "POST",
    headers,
  });
}

function makeWeightResult(overrides?: Record<string, unknown>) {
  return {
    ok: true,
    dataType: "weight",
    pageCount: 1,
    dataPoints: [],
    nextPageToken: null,
    weightMetrics: {
      metrics: [],
      skipped: [],
    },
    ...overrides,
  };
}

function makeWeightSaveResult(overrides?: Record<string, unknown>) {
  return {
    ok: true,
    syncedCount: 0,
    createdCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    createdDates: [],
    updatedDates: [],
    skipped: [],
    ...overrides,
  };
}

describe("POST /api/google-health/daily-metrics", () => {
  let consoleInfoSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    mockCreateClient.mockReset();
    mockGetCurrentUser.mockReset();
    mockResolveStoredAccessToken.mockReset();
    mockMarkConnectionError.mockReset();
    mockMarkConnectionSynced.mockReset();
    mockFetchGoogleHealthDailyMetrics.mockReset();
    mockSaveGoogleHealthDailyMetrics.mockReset();
    mockSaveGoogleHealthWeightMetrics.mockReset();
    mockRevalidate.mockReset();
    consoleInfoSpy = jest.spyOn(console, "info").mockImplementation(() => {});
    consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleInfoSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it.each(["steps", "sleep", "weight"])("%s に続きがあると保存を開始せず再試行できる", async (key) => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-1" });
    mockResolveStoredAccessToken.mockResolvedValue({ ok: true, accessToken: "test" });
    const result = (name: string) => ({ key: name, ok: true, nextPageToken: name === key ? "next-page" : null });
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      stepsResult: { ...result("steps"), source: "reconcile", attempts: [] },
      sourceResults: [result("sleep")],
      weightResult: { ...makeWeightResult(), ...result("weight") },
      weightMetrics: { metrics: [], skipped: [] },
      dailyMetrics: [],
    });

    const response = await POST(makeRequest());
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ status: "incomplete", retryable: true });
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockSaveGoogleHealthWeightMetrics).not.toHaveBeenCalled();
    expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
    expect(mockMarkConnectionError).not.toHaveBeenCalled();
    expect(mockMarkConnectionSynced).not.toHaveBeenCalled();
  });

  it("未認証の場合は 401 を返す", async () => {
    mockGetCurrentUser.mockResolvedValue(null);

    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
    expect(mockResolveStoredAccessToken).not.toHaveBeenCalled();
    expect(mockFetchGoogleHealthDailyMetrics).not.toHaveBeenCalled();
    expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
  });

  it("same-origin ではない POST は 403 を返す", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });

    const response = await POST(makeRequest({ origin: null }));

    expect(response.status).toBe(403);
    expect(mockResolveStoredAccessToken).not.toHaveBeenCalled();
    expect(mockFetchGoogleHealthDailyMetrics).not.toHaveBeenCalled();
  });

  it("Google Health 未連携の場合は 409 を返す", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: false,
      status: "not_connected",
      statusCode: 409,
      message: "Google Health is not connected.",
      requiredScopes: ["scope-a", "scope-b"],
    });

    const response = await POST(makeRequest());
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.status).toBe("not_connected");
    expect(body.requiredScopes).toEqual(["scope-a", "scope-b"]);
    expect(mockResolveStoredAccessToken).toHaveBeenCalledWith("user-id");
    expect(mockFetchGoogleHealthDailyMetrics).not.toHaveBeenCalled();
  });

  it("未連携時に検証用の設定や Bearer があっても通常同期には使わない", async () => {
    const originalEnv = process.env;
    process.env = {
      ...originalEnv,
      GOOGLE_HEALTH_POC_ENABLED: "true",
      GOOGLE_HEALTH_ACCESS_TOKEN: "unused-env-token",
    };
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({ ok: false, status: "not_connected", statusCode: 409 });

    try {
      const response = await POST(makeRequest({ authorization: "Bearer request-token" }));
      expect(response.status).toBe(409);
      expect(mockResolveStoredAccessToken).toHaveBeenCalledWith("user-id");
      expect(mockFetchGoogleHealthDailyMetrics).not.toHaveBeenCalled();
      expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
      expect(mockSaveGoogleHealthWeightMetrics).not.toHaveBeenCalled();
    } finally {
      process.env = originalEnv;
    }
  });

  it("保存済み token 取得で例外が出た場合は sanitized 500 を返す", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockRejectedValue(new Error("supabase_service_role_env_missing"));

    const response = await POST(makeRequest());
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toEqual({
      error: "Google Health connection lookup failed.",
      status: "error",
    });
    expect(JSON.stringify(body)).not.toContain("supabase_service_role_env_missing");
    expect(mockFetchGoogleHealthDailyMetrics).not.toHaveBeenCalled();
  });

  it.each([undefined, "Bearer request-token"])("保存済みトークンで日次メトリクスを取得して保存する %#", async (authorization) => {
    const supabase = { from: jest.fn() };
    const dailyMetrics = [
      {
        date: "2026-06-02",
        stepCount: 4211,
        sleepMinutes: null,
        deepSleepMinutes: null,
        sleepBedAt: null,
        sleepWakeAt: null,
        hrvMs: null,
        rhrBpm: 45,
      },
    ];
    const weightMetrics = {
      metrics: [
        {
          date: "2026-06-02",
          weightKg: 72.5,
          sampleTime: "2026-06-01T23:00:00.000Z",
          dataPointName: "weight-1",
        },
      ],
      skipped: [
        {
          date: "2026-06-03",
          reason: "multiple_weight_logs",
          count: 2,
          message: "Google Health の体重ログが同日に2件あるためスキップしました。",
        },
      ],
    };

    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: true,
      accessToken: "stored-google-token",
      refreshed: false,
      status: "connected",
    });
    mockCreateClient.mockResolvedValue(supabase);
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [
        { ok: true, key: "sleep", dataPoints: [] },
        { ok: true, key: "heartRateVariability", dataPoints: [] },
        { ok: true, key: "restingHeartRate", dataPoints: [] },
      ],
      stepsResult: {
        ok: true,
        source: "reconcile",
        attempts: [{ source: "reconcile", ok: true, status: 200 }],
      },
      weightResult: makeWeightResult({ weightMetrics }),
      weightMetrics,
      dailyMetrics,
    });
    mockSaveGoogleHealthWeightMetrics.mockResolvedValue(makeWeightSaveResult({
      syncedCount: 1,
      createdCount: 0,
      updatedCount: 1,
      skippedCount: 1,
      updatedDates: ["2026-06-02"],
      skipped: weightMetrics.skipped,
    }));
    mockSaveGoogleHealthDailyMetrics.mockResolvedValue({
      ok: true,
      savedCount: 1,
      skippedCount: 0,
      savedDates: ["2026-06-02"],
      skippedDates: [],
    });
    mockMarkConnectionSynced.mockResolvedValue(undefined);

    const response = await POST(makeRequest({
      start: "2026-06-02",
      end: "2026-06-02",
      authorization,
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mockFetchGoogleHealthDailyMetrics).toHaveBeenCalledWith({
      range: {
        startDate: "2026-06-02",
        endDate: "2026-06-02",
        endExclusiveDate: "2026-06-03",
      },
      accessToken: "stored-google-token",
    });
    expect(mockSaveGoogleHealthDailyMetrics).toHaveBeenCalledWith(supabase, {
      userId: "user-id",
      metrics: dailyMetrics,
      stepsSource: "reconcile",
    });
    expect(mockSaveGoogleHealthWeightMetrics).toHaveBeenCalledWith(supabase, {
      userId: "user-id",
      metrics: weightMetrics.metrics,
      skipped: weightMetrics.skipped,
    });
    const weightSaveCallOrder = mockSaveGoogleHealthWeightMetrics.mock.invocationCallOrder[0];
    const dailyMetricsSaveCallOrder = mockSaveGoogleHealthDailyMetrics.mock.invocationCallOrder[0];
    expect(weightSaveCallOrder).toBeDefined();
    expect(dailyMetricsSaveCallOrder).toBeDefined();
    expect(weightSaveCallOrder!).toBeLessThan(dailyMetricsSaveCallOrder!);
    expect(mockMarkConnectionSynced).toHaveBeenCalledWith({ userId: "user-id" });
    expect(mockRevalidate).toHaveBeenCalledTimes(1);
    expect(body).toEqual({
      ok: true,
      range: {
        startDate: "2026-06-02",
        endDate: "2026-06-02",
        endExclusiveDate: "2026-06-03",
      },
      stepsSource: "reconcile",
      stepsFallbackUsed: false,
      stepsAttempts: [{ source: "reconcile", ok: true, status: 200 }],
      emptyMetricCount: 0,
      savedCount: 1,
      skippedCount: 0,
      savedDates: ["2026-06-02"],
      skippedDates: [],
      weightSync: {
        syncedCount: 1,
        createdCount: 0,
        updatedCount: 1,
        skippedCount: 1,
        createdDates: [],
        updatedDates: ["2026-06-02"],
        skipped: weightMetrics.skipped,
      },
    });
  });

  it("歩数取得がfallbackされた場合は採用sourceと試行履歴を返す", async () => {
    const supabase = { from: jest.fn() };
    const dailyMetrics = [
      {
        date: "2026-06-02",
        stepCount: null,
        sleepMinutes: null,
        deepSleepMinutes: null,
        sleepBedAt: null,
        sleepWakeAt: null,
        hrvMs: null,
        rhrBpm: null,
      },
    ];
    const stepsAttempts = [
      {
        source: "reconcile",
        ok: false,
        status: 500,
        message: "reconcile is temporarily unavailable",
      },
      {
        source: "dailyRollUp",
        ok: true,
        status: 200,
      },
    ];

    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: true,
      accessToken: "stored-google-token",
      refreshed: false,
      status: "connected",
    });
    mockCreateClient.mockResolvedValue(supabase);
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [
        { ok: true, key: "sleep", dataPoints: [] },
        { ok: true, key: "heartRateVariability", dataPoints: [] },
        { ok: true, key: "restingHeartRate", dataPoints: [] },
      ],
      stepsResult: {
        ok: true,
        source: "dailyRollUp",
        attempts: stepsAttempts,
      },
      weightResult: makeWeightResult(),
      weightMetrics: {
        metrics: [],
        skipped: [],
      },
      dailyMetrics,
    });
    mockSaveGoogleHealthWeightMetrics.mockResolvedValue(makeWeightSaveResult());
    mockSaveGoogleHealthDailyMetrics.mockResolvedValue({
      ok: true,
      savedCount: 1,
      skippedCount: 0,
      savedDates: ["2026-06-02"],
      skippedDates: [],
    });
    mockMarkConnectionSynced.mockResolvedValue(undefined);

    const response = await POST(makeRequest({
      start: "2026-06-02",
      end: "2026-06-02",
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(consoleInfoSpy).toHaveBeenCalledWith("[google-health-sync]", expect.objectContaining({
      event: "steps_fallback_used",
      stepsSource: "dailyRollUp",
      stepsAttempts,
    }));
    expect(body).toEqual(expect.objectContaining({
      ok: true,
      stepsSource: "dailyRollUp",
      stepsFallbackUsed: true,
      stepsAttempts,
      emptyMetricCount: 1,
      weightSync: {
        syncedCount: 0,
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        createdDates: [],
        updatedDates: [],
        skipped: [],
      },
    }));
  });

  it("歩数取得が失敗した場合は保存しない", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: true,
      accessToken: "stored-google-token",
      refreshed: false,
      status: "connected",
    });
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [],
      stepsResult: {
        ok: false,
        dataType: "steps",
        source: "reconcile",
        status: 403,
        message: "Required OAuth scope(s) are missing for this operation.",
        attempts: [
          {
            source: "reconcile",
            ok: false,
            status: 403,
            message: "Required OAuth scope(s) are missing for this operation.",
          },
        ],
      },
      weightResult: makeWeightResult(),
      dailyMetrics: [],
    });

    const response = await POST(makeRequest({
      start: "2026-06-02",
      end: "2026-06-02",
    }));
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(mockMarkConnectionError).toHaveBeenCalledWith({
      userId: "user-id",
      code: "google_health_steps_api_forbidden",
      message: "Required OAuth scope(s) are missing for this operation.",
    });
    expect(body.code).toBe("google_health_steps_api_forbidden");
    expect(body.stepsResult).toEqual({
      dataType: "steps",
      source: "reconcile",
      status: 403,
      message: "Required OAuth scope(s) are missing for this operation.",
      attempts: [
        {
          source: "reconcile",
          ok: false,
          status: 403,
          message: "Required OAuth scope(s) are missing for this operation.",
        },
      ],
    });
    expect(JSON.stringify(body)).not.toContain("details");
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
    expect(mockRevalidate).not.toHaveBeenCalled();
  });

  it.each(["HTTPエラー", "不正なページ", "ページ上限", "処理中"] as const)(
    "睡眠の reconcile が2ページ目以降で%sの場合、list へ戻らず保存を止める", async (failure) => {
      mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
      mockResolveStoredAccessToken.mockResolvedValue({ ok: true, accessToken: "test" });
      const actual = jest.requireActual<typeof import("@/lib/googleHealth/dailyMetrics")>("@/lib/googleHealth/dailyMetrics");
      const paths: string[] = [];
      const fetchImpl = async (input: string) => {
        const url = new URL(input);
        if (!url.pathname.includes("/sleep/")) return Response.json({});
        paths.push(url.pathname);
        const sleep = {
          interval: { startTime: "2026-01-01T14:20:00Z", endTime: "2026-01-01T22:00:00Z", endUtcOffset: "32400s" },
          summary: { minutesAsleep: "460" },
        };
        if (paths.length === 1 || failure === "ページ上限") {
          return Response.json({ dataPoints: [{ sleep }], nextPageToken: String(paths.length + 1) });
        }
        if (failure === "HTTPエラー") return Response.json({ error: { message: "unavailable" } }, { status: 503 });
        if (failure === "処理中") return Response.json({ dataPoints: [{ sleep: { ...sleep, metadata: { processed: false } } }] });
        return Response.json({ dataPoints: {} });
      };
      mockFetchGoogleHealthDailyMetrics.mockImplementationOnce(args =>
        actual.fetchGoogleHealthDailyMetrics({ ...args, fetchImpl }));
      const response = await POST(makeRequest({ start: "2026-01-02", end: "2026-01-05" }));
      expect(paths).toEqual(Array(failure === "ページ上限" ? 5 : 2).fill("/v4/users/me/dataTypes/sleep/dataPoints:reconcile"));
      expect(response.status).toBe(502);
      expect(await response.json()).toMatchObject(failure === "HTTPエラー"
        ? { code: "google_health_required_sources_api_error" }
        : { status: "incomplete", retryable: true });
      expect(mockSaveGoogleHealthWeightMetrics).not.toHaveBeenCalled();
      expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
      expect(mockMarkConnectionSynced).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "invalid"])("睡眠の現地終了日がなく時差が %s なら空日や途中の結果を保存しない", async (endUtcOffset) => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({ ok: true, accessToken: "test" });
    const actual = jest.requireActual<typeof import("@/lib/googleHealth/dailyMetrics")>("@/lib/googleHealth/dailyMetrics");
    const fetchImpl = async (input: string) => Response.json({
      dataPoints: input.includes("/sleep/") ? [
        { sleep: { interval: { startTime: "2026-01-03T05:00:00Z", endTime: "2026-01-03T06:00:00Z", endUtcOffset: "0s" }, summary: { minutesAsleep: "60" } } },
        { sleep: { interval: { startTime: "2026-01-01T14:20:00Z", endTime: "2026-01-01T22:00:00Z", endUtcOffset }, summary: { minutesAsleep: "460" } } },
      ] : [],
    });
    mockFetchGoogleHealthDailyMetrics.mockImplementationOnce(args =>
      actual.fetchGoogleHealthDailyMetrics({ ...args, fetchImpl }));
    const response = await POST(makeRequest({ start: "2026-01-02", end: "2026-01-05" }));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      code: "google_health_required_sources_api_error", results: [{ key: "sleep", status: 502 }],
    });
    expect(mockSaveGoogleHealthWeightMetrics).not.toHaveBeenCalled();
    expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
    expect(mockMarkConnectionSynced).not.toHaveBeenCalled();
  });

  it.each([503, 401, 0])("必須データの失敗 %i を保存せず再試行と再認可を区別する", async (status) => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({ ok: true, accessToken: "stored-google-token" });
    if (!status) mockFetchGoogleHealthDailyMetrics.mockRejectedValueOnce(new Error("network private detail"));
    else mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [{ ok: false, key: "sleep", status, message: "failed" }],
      stepsResult: { ok: true, source: "reconcile", attempts: [] },
      weightResult: makeWeightResult(), dailyMetrics: [],
    });
    const response = await POST(makeRequest({ start: "2026-06-02", end: "2026-06-02" }));
    const code = status === 401 ? "google_health_api_unauthorized"
      : status ? "google_health_required_sources_api_error" : "google_health_network_error";
    const body = await response.json();
    expect(body.code).toBe(code);
    expect(JSON.stringify(body)).not.toMatch(/private detail|stored-google-token/);
    expect(mockMarkConnectionError).toHaveBeenCalledWith(expect.objectContaining({ code }));
    expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
  });

  it("必須sourceの取得に失敗した場合はconnection errorを更新して保存しない", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: true,
      accessToken: "stored-google-token",
      refreshed: false,
      status: "connected",
    });
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [
        {
          ok: false,
          key: "sleep",
          status: 403,
          message: "Required OAuth scope(s) are missing for this operation.",
        },
      ],
      stepsResult: {
        ok: true,
        source: "reconcile",
        attempts: [{ source: "reconcile", ok: true, status: 200 }],
      },
      weightResult: makeWeightResult(),
      dailyMetrics: [],
    });

    const response = await POST(makeRequest({
      start: "2026-06-02",
      end: "2026-06-02",
    }));
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(mockMarkConnectionError).toHaveBeenCalledWith({
      userId: "user-id",
      code: "google_health_required_sources_api_forbidden",
      message: "sleep:403",
    });
    expect(body).toEqual({
      error: "Google Health 日次メトリクスの取得に失敗しました。",
      status: "google_health_api_error",
      code: "google_health_required_sources_api_forbidden",
      results: [
        {
          key: "sleep",
          status: 403,
          message: "Required OAuth scope(s) are missing for this operation.",
        },
      ],
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
  });

  it("体重取得が失敗した場合は保存しない", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: true,
      accessToken: "stored-google-token",
      refreshed: false,
      status: "connected",
    });
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [
        { ok: true, key: "sleep", dataPoints: [] },
        { ok: true, key: "heartRateVariability", dataPoints: [] },
        { ok: true, key: "restingHeartRate", dataPoints: [] },
      ],
      stepsResult: {
        ok: true,
        source: "reconcile",
        attempts: [{ source: "reconcile", ok: true, status: 200 }],
      },
      weightResult: {
        ok: false,
        dataType: "weight",
        status: 403,
        message: "Required OAuth scope(s) are missing for this operation.",
      },
      weightMetrics: {
        metrics: [],
        skipped: [],
      },
      dailyMetrics: [],
    });

    const response = await POST(makeRequest({
      start: "2026-06-02",
      end: "2026-06-02",
    }));
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(mockMarkConnectionError).toHaveBeenCalledWith({
      userId: "user-id",
      code: "google_health_weight_api_forbidden",
      message: "Required OAuth scope(s) are missing for this operation.",
    });
    expect(body).toEqual({
      error: "Google Health 体重ログの取得に失敗しました。",
      status: "google_health_api_error",
      code: "google_health_weight_api_forbidden",
      weightResult: {
        dataType: "weight",
        status: 403,
        message: "Required OAuth scope(s) are missing for this operation.",
      },
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockSaveGoogleHealthWeightMetrics).not.toHaveBeenCalled();
    expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
  });

  it("体重保存に失敗した場合は日次メトリクスを保存しない", async () => {
    const supabase = { from: jest.fn() };

    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: true,
      accessToken: "stored-google-token",
      refreshed: false,
      status: "connected",
    });
    mockCreateClient.mockResolvedValue(supabase);
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [
        { ok: true, key: "sleep", dataPoints: [] },
        { ok: true, key: "heartRateVariability", dataPoints: [] },
        { ok: true, key: "restingHeartRate", dataPoints: [] },
      ],
      stepsResult: {
        ok: true,
        source: "reconcile",
        attempts: [{ source: "reconcile", ok: true, status: 200 }],
      },
      weightResult: makeWeightResult({
        weightMetrics: {
          metrics: [
            {
              date: "2026-06-02",
              weightKg: 72.5,
              sampleTime: null,
              dataPointName: null,
            },
          ],
          skipped: [],
        },
      }),
      weightMetrics: {
        metrics: [
          {
            date: "2026-06-02",
            weightKg: 72.5,
            sampleTime: null,
            dataPointName: null,
          },
        ],
        skipped: [],
      },
      dailyMetrics: [],
    });
    mockSaveGoogleHealthWeightMetrics.mockResolvedValue({
      ok: false,
      message: "Google Health 体重ログの保存に失敗しました。",
    });

    const response = await POST(makeRequest({
      start: "2026-06-02",
      end: "2026-06-02",
    }));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(mockMarkConnectionError).toHaveBeenCalledWith({
      userId: "user-id",
      code: "google_health_weight_save_failed",
      message: "Google Health 体重ログの保存に失敗しました。",
    });
    expect(body).toEqual({
      error: "Google Health 体重ログの保存に失敗しました。",
      status: "error",
      code: "google_health_weight_save_failed",
      saved: { weightDates: [], metricDates: [] },
    });
    expect(mockSaveGoogleHealthDailyMetrics).not.toHaveBeenCalled();
    expect(mockMarkConnectionSynced).not.toHaveBeenCalled();
    expect(mockRevalidate).not.toHaveBeenCalled();
  });

  it("保存に失敗した場合はconnection errorを更新してsanitized 500を返す", async () => {
    const supabase = { from: jest.fn() };

    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: true,
      accessToken: "stored-google-token",
      refreshed: false,
      status: "connected",
    });
    mockCreateClient.mockResolvedValue(supabase);
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [
        { ok: true, key: "sleep", dataPoints: [] },
        { ok: true, key: "heartRateVariability", dataPoints: [] },
        { ok: true, key: "restingHeartRate", dataPoints: [] },
      ],
      stepsResult: {
        ok: true,
        source: "reconcile",
        attempts: [{ source: "reconcile", ok: true, status: 200 }],
      },
      weightResult: makeWeightResult(),
      weightMetrics: {
        metrics: [],
        skipped: [],
      },
      dailyMetrics: [],
    });
    mockSaveGoogleHealthWeightMetrics.mockResolvedValue(makeWeightSaveResult());
    mockSaveGoogleHealthDailyMetrics.mockResolvedValue({
      ok: false,
      message: "Google Health 日次メトリクスの保存に失敗しました。",
    });

    const response = await POST(makeRequest({
      start: "2026-06-02",
      end: "2026-06-02",
    }));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(mockMarkConnectionError).toHaveBeenCalledWith({
      userId: "user-id",
      code: "google_health_daily_metrics_save_failed",
      message: "Google Health 日次メトリクスの保存に失敗しました。",
    });
    expect(body).toEqual({
      error: "Google Health 日次メトリクスの保存に失敗しました。",
      status: "error",
      code: "google_health_daily_metrics_save_failed",
      saved: { weightDates: [], metricDates: [] },
    });
    expect(mockSaveGoogleHealthWeightMetrics).toHaveBeenCalled();
    expect(mockMarkConnectionSynced).not.toHaveBeenCalled();
    expect(mockRevalidate).not.toHaveBeenCalled();
  });

  it.each(["metrics", "timestamp"])("体重確定後に %s で中断した場合も保存済みの日付だけ返し、再検証する", async (stage) => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({ ok: true, accessToken: "stored-google-token" });
    mockCreateClient.mockResolvedValue({});
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [], stepsResult: { ok: true, source: "reconcile", attempts: [] },
      weightResult: makeWeightResult(), weightMetrics: { metrics: [], skipped: [] }, dailyMetrics: [],
    });
    mockSaveGoogleHealthWeightMetrics.mockResolvedValue(makeWeightSaveResult({
      createdDates: ["2026-06-03"], updatedDates: ["2026-06-02"], syncedCount: 2,
    }));
    const complete = { ok: true, savedCount: 1, skippedCount: 0, savedDates: ["2026-06-02"], skippedDates: [] };
    mockSaveGoogleHealthDailyMetrics.mockResolvedValue(complete);
    if (stage === "metrics") mockSaveGoogleHealthDailyMetrics.mockRejectedValueOnce(new Error("private detail"));
    else mockMarkConnectionSynced.mockRejectedValueOnce(new Error("private detail"));
    const sync = () => POST(makeRequest({ start: "2026-06-02", end: "2026-06-03" }));
    const partial = await sync();
    const body = await partial.json();
    expect(partial.status).toBe(500);
    expect(body.saved).toEqual({
      weightDates: ["2026-06-02", "2026-06-03"], metricDates: stage === "metrics" ? [] : ["2026-06-02"],
    });
    expect(JSON.stringify(body)).not.toContain("private detail");
    expect(mockRevalidate).toHaveBeenCalledTimes(1);
    const retry = await sync();
    expect(retry.status).toBe(200);
    expect(mockRevalidate).toHaveBeenCalledTimes(2);
  });

  it("last_sync_at の更新に失敗した場合は sanitized 500 を返す", async () => {
    const supabase = { from: jest.fn() };

    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    mockResolveStoredAccessToken.mockResolvedValue({
      ok: true,
      accessToken: "stored-google-token",
      refreshed: false,
      status: "connected",
    });
    mockCreateClient.mockResolvedValue(supabase);
    mockFetchGoogleHealthDailyMetrics.mockResolvedValue({
      sourceResults: [
        { ok: true, key: "sleep", dataPoints: [] },
        { ok: true, key: "heartRateVariability", dataPoints: [] },
        { ok: true, key: "restingHeartRate", dataPoints: [] },
      ],
      stepsResult: {
        ok: true,
        source: "reconcile",
        attempts: [{ source: "reconcile", ok: true, status: 200 }],
      },
      weightResult: makeWeightResult(),
      weightMetrics: {
        metrics: [],
        skipped: [],
      },
      dailyMetrics: [],
    });
    mockSaveGoogleHealthWeightMetrics.mockResolvedValue(makeWeightSaveResult());
    mockSaveGoogleHealthDailyMetrics.mockResolvedValue({
      ok: true,
      savedCount: 0,
      skippedCount: 0,
      savedDates: [],
      skippedDates: [],
    });
    mockMarkConnectionSynced.mockRejectedValue(new Error("supabase_service_role_env_missing"));

    const response = await POST(makeRequest({
      start: "2026-06-02",
      end: "2026-06-02",
    }));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(mockMarkConnectionError).toHaveBeenCalledWith({
      userId: "user-id",
      code: "google_health_sync_timestamp_update_failed",
      message: "Google Health sync timestamp update failed.",
    });
    expect(body).toEqual({
      error: "Google Health sync timestamp update failed.",
      status: "error",
      code: "google_health_sync_timestamp_update_failed",
      saved: { weightDates: [], metricDates: [] },
    });
    expect(JSON.stringify(body)).not.toContain("supabase_service_role_env_missing");
    expect(mockRevalidate).not.toHaveBeenCalled();
  });
});
