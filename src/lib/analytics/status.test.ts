import {
  getAnalyticsAvailability,
  getEnrichedLogsAvailability,
  errorAvailability,
  unavailableAvailability,
} from "./status";

describe("getAnalyticsAvailability", () => {
  // ── unavailable ──────────────────────────────────────────────────────────

  it("cacheUpdatedAt が null → unavailable", () => {
    const r = getAnalyticsAvailability(null, "2026-03-14");
    expect(r.status).toBe("unavailable");
    expect(r.lastUpdatedDate).toBeNull();
    expect(r.staleDays).toBeNull();
  });

  it("cacheUpdatedAt も latestRawLogDate も null → unavailable", () => {
    const r = getAnalyticsAvailability(null, null);
    expect(r.status).toBe("unavailable");
  });

  it("latestDependencyUpdatedAt が undefined (取得失敗) → unknown", () => {
    const r = getAnalyticsAvailability("2026-03-14T12:00:00Z", undefined);
    expect(r.status).toBe("unknown");
    expect(r.lastUpdatedDate).toBe("2026-03-14");
    expect(r.staleDays).toBeNull();
  });

  // ── fresh ─────────────────────────────────────────────────────────────────

  it("latestRawLogDate が null (ログなし) → fresh", () => {
    const r = getAnalyticsAvailability("2026-03-14T12:00:00Z", null);
    expect(r.status).toBe("fresh");
    expect(r.lastUpdatedDate).toBe("2026-03-14");
    expect(r.staleDays).toBeNull();
  });

  it("cacheUpdatedAt 日付 == latestRawLogDate → fresh", () => {
    const r = getAnalyticsAvailability("2026-03-14T00:00:00Z", "2026-03-14");
    expect(r.status).toBe("fresh");
    expect(r.staleDays).toBeNull();
  });

  it("cacheUpdatedAt 日付 > latestRawLogDate → fresh", () => {
    const r = getAnalyticsAvailability("2026-03-15T00:00:00Z", "2026-03-14");
    expect(r.status).toBe("fresh");
  });

  // ── stale ─────────────────────────────────────────────────────────────────

  it("cacheUpdatedAt 日付 < latestRawLogDate → stale", () => {
    const r = getAnalyticsAvailability("2026-03-12T00:00:00Z", "2026-03-14");
    expect(r.status).toBe("stale");
    expect(r.lastUpdatedDate).toBe("2026-03-12");
    expect(r.staleDays).toBe(2);
  });

  it("1日だけ古い → stale / staleDays = 1", () => {
    const r = getAnalyticsAvailability("2026-03-13T23:59:59+09:00", "2026-03-14");
    expect(r.status).toBe("stale");
    expect(r.staleDays).toBe(1);
  });

  it("stale のとき staleDays が 1 以上", () => {
    const r = getAnalyticsAvailability("2026-03-01T00:00:00Z", "2026-03-14");
    expect(r.status).toBe("stale");
    expect(r.staleDays).toBeGreaterThanOrEqual(1);
  });

  // ── intraday 比較 ─────────────────────────────────────────────────────────

  it("同日の cache より新しい updated_at → stale（intraday 修正を検知）", () => {
    // バッチが 18:00 UTC に実行後、同日 20:00 UTC に過去日の行を編集したケース
    const r = getAnalyticsAvailability("2026-03-14T18:00:00Z", "2026-03-14T20:00:00Z");
    expect(r.status).toBe("stale");
  });

  it("同日の cache より古い updated_at → fresh（バッチ後に修正なし）", () => {
    const r = getAnalyticsAvailability("2026-03-14T20:00:00Z", "2026-03-14T18:00:00Z");
    expect(r.status).toBe("fresh");
  });

  it("cache と updated_at が同一タイムスタンプ → fresh", () => {
    const r = getAnalyticsAvailability("2026-03-14T18:00:00Z", "2026-03-14T18:00:00Z");
    expect(r.status).toBe("fresh");
  });

  it.each([
    ["2026-12-29T03:00:00Z", "stale", 0],
    ["2026-12-29T00:00:01+09:00", "fresh", null],
    ["2026-12-29T15:00:00Z", "stale", 1],
    ["2026-12-28T18:00:00.001Z", "stale", 0],
    ["invalid", "unknown", null],
  ])("日本時間29日午前3時の計算と %s の入力を時刻で比較する", (latest, status, staleDays) => {
    expect(getAnalyticsAvailability("2026-12-28T18:00:00Z", latest)).toEqual({
      status, staleDays, lastUpdatedDate: "2026-12-29",
    });
  });

  // ── ISO 8601 パース ──────────────────────────────────────────────────────

  it("UTC の深夜は日本時間の翌日になる", () => {
    const r = getAnalyticsAvailability("2026-03-10T23:59:59.000Z", "2026-03-12");
    expect(r.lastUpdatedDate).toBe("2026-03-11");
    expect(r.status).toBe("stale");
  });

  it("タイムゾーンオフセット付き → 日付部分のみ抽出される", () => {
    const r = getAnalyticsAvailability("2026-03-10T12:00:00+09:00", "2026-03-12");
    expect(r.lastUpdatedDate).toBe("2026-03-10");
  });
});

// ─── ヘルパー関数 ─────────────────────────────────────────────────────────────

describe("unavailableAvailability", () => {
  it("status = unavailable、他フィールドは null", () => {
    const r = unavailableAvailability();
    expect(r.status).toBe("unavailable");
    expect(r.lastUpdatedDate).toBeNull();
    expect(r.staleDays).toBeNull();
  });
});

describe("errorAvailability", () => {
  it("status = error、他フィールドは null", () => {
    const r = errorAvailability();
    expect(r.status).toBe("error");
    expect(r.lastUpdatedDate).toBeNull();
    expect(r.staleDays).toBeNull();
  });
});

// ─── 用途別ラッパー ────────────────────────────────────────────────────────────

describe("getEnrichedLogsAvailability", () => {
  it("getAnalyticsAvailability と同じ判定を返す（fresh）", () => {
    const r = getEnrichedLogsAvailability("2026-03-14T00:00:00Z", "2026-03-14");
    expect(r.status).toBe("fresh");
  });

  it("cacheUpdatedAt が null → unavailable", () => {
    const r = getEnrichedLogsAvailability(null, "2026-03-14");
    expect(r.status).toBe("unavailable");
  });

  it("latestRawLogDate が undefined (取得失敗) → unknown", () => {
    const r = getEnrichedLogsAvailability("2026-03-14T12:00:00Z", undefined);
    expect(r.status).toBe("unknown");
  });

  it("stale 判定が伝播する", () => {
    const r = getEnrichedLogsAvailability("2026-03-12T00:00:00Z", "2026-03-14");
    expect(r.status).toBe("stale");
    expect(r.staleDays).toBe(2);
  });
});
