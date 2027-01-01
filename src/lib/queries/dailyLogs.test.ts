/**
 * dailyLogs query layer テスト
 *
 * Supabase client をモックして、各クエリ関数の戻り値・エラー処理を検証する。
 */

import { buildForecastMap } from "@/lib/utils/forecastUtils";
import {
  fetchDashboardDailyLogs,
  fetchMacroDailyLogs,
  fetchTdeeDailyLogs,
  fetchTdeeHistory,
  fetchLatestUpdatedAt,
  fetchSeasonHistoryDailyLogs,
  fetchDailyLogsForSettings,
  fetchCareerLogs,
  fetchCareerLogsForDashboard,
  fetchPredictions,
  fetchDashboardPredictions,
} from "./dailyLogs";

// fetchMacroDailyLogs, fetchTdeeDailyLogs, fetchSeasonHistoryDailyLogs,
// fetchDailyLogsForSettings, fetchCareerLogs は QueryResult<T> を返す。
// fetchLatestUpdatedAt は失敗時に undefined、0件時に null を返す。
// fetchCareerLogsForDashboard, fetchPredictions はベストエフォートで null/空配列を返す。

// ── Mock ──────────────────────────────────────────────────────────────────────

const mockGte = jest.fn();
const mockLte = jest.fn();
const mockLimit = jest.fn();
const mockOrder = jest.fn();
const mockSelect = jest.fn();
const mockFrom = jest.fn();

jest.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ from: mockFrom }),
}));

// ── ヘルパー ──────────────────────────────────────────────────────────────────

type ChainResult = { data: unknown; error: unknown };

// 全件取得の range と、件数制限のない単発クエリの両方に対応する。
function setupChain(result: ChainResult) {
  const terminal = Promise.resolve({ ...result, count: Array.isArray(result.data) ? result.data.length : 0 });
  const range = () => terminal;
  mockOrder.mockReturnValue(Object.assign(terminal, { range, order: () => ({ range }) }));
  mockSelect.mockReturnValue({ order: mockOrder });
  mockFrom.mockReturnValue({ select: mockSelect });
}

/**
 * .from().select().order().limit() チェーンの最終 await 値を設定する。
 * fetchMacroDailyLogs / fetchTdeeDailyLogs / fetchLatestUpdatedAt 用。
 */
function setupLimitChain(result: ChainResult) {
  const terminal = Promise.resolve(result);
  mockLimit.mockReturnValue(terminal);
  mockOrder.mockReturnValue({ limit: mockLimit });
  mockLte.mockReturnValue({ order: mockOrder });
  mockGte.mockReturnValue({ lte: mockLte });
  mockSelect.mockReturnValue({ order: mockOrder, gte: mockGte, lte: mockLte });
  mockFrom.mockReturnValue({ select: mockSelect });
}

describe("fetchDashboardDailyLogs", () => {
  beforeEach(() => jest.clearAllMocks());

  it("所属IDと未所属のnullを含む19列を取得し、日付昇順で返す", async () => {
    const rows = [
      { log_date: "2026-06-01", weight: 70, season_id: 6 },
      { log_date: "2026-08-24", weight: 70, season_id: null },
    ];
    setupChain({ data: rows, error: null });
    expect(await fetchDashboardDailyLogs()).toEqual({ kind: "ok", data: rows });
    expect(mockFrom).toHaveBeenCalledWith("daily_logs");
    expect(mockSelect).toHaveBeenCalledWith(
      "log_date, weight, calories, protein, fat, carbs, " +
      "is_cheat_day, is_refeed_day, is_eating_out, is_travel_day, " +
      "is_tanning_day, is_posing_day, " +
      "had_bowel_movement, training_type, work_mode, updated_at, season_id, nutrition_status, nutrition_revision", { count: "exact" }
    );
    expect(mockOrder).toHaveBeenCalledWith("log_date", { ascending: true });
  });

  it.each([999, 1000, 1001, 2001])("%d件をAPIの上限が小さくても日付順にすべて取得する", async (count) => {
    const rows = Array.from({ length: count }, (_, i) => ({ log_date: new Date(Date.UTC(2022, 0, i + 1)).toISOString().slice(0, 10) }));
    const range = jest.fn(async (from: number, to: number) => ({
      count, data: rows.slice(from, Math.min(from + 600, to + 1)), error: null,
    }));
    setupChain({ data: [], error: null });
    mockOrder.mockReturnValue({ range });
    expect(await fetchDashboardDailyLogs()).toEqual({ kind: "ok", data: rows });
    expect(range).toHaveBeenCalledTimes(Math.ceil(count / 600));
  });

  it("途中で総件数が変わった場合は一部分を返さない", async () => {
    setupChain({ data: [], error: null });
    const range = jest.fn()
      .mockResolvedValueOnce({ data: [{ log_date: "2026-01-01" }], count: 2, error: null })
      .mockResolvedValueOnce({ data: [], count: 1, error: null });
    mockOrder.mockReturnValue({ range });
    expect((await fetchSeasonHistoryDailyLogs()).kind).toBe("error");
  });

  it("取得失敗を空の記録として扱わない", async () => {
    setupChain({ data: null, error: { message: "DB error", code: "PGRST000" } });
    await expect(fetchDashboardDailyLogs()).resolves.toEqual({ kind: "error", message: "DB error" });
  });

  it("正常取得のnullデータは空配列を返す", async () => {
    setupChain({ data: null, error: null });
    await expect(fetchDashboardDailyLogs()).resolves.toEqual({ kind: "ok", data: [] });
  });
});

// ── fetchMacroDailyLogs ───────────────────────────────────────────────────────

describe("fetchMacroDailyLogs", () => {
  beforeEach(() => jest.clearAllMocks());

  it("正常系: kind=ok で MacroDailyLog[] を昇順で返す", async () => {
    // DESC LIMIT で返ってくるデータ（降順）を渡す → 関数内で昇順に reverse される
    const rows = [
      { log_date: "2026-03-02", weight: 72.3, calories: 1900, protein: 150, fat: 60, carbs: 200 },
      { log_date: "2026-03-01", weight: 72.5, calories: 2000, protein: 155, fat: 65, carbs: 210 },
    ];
    setupLimitChain({ data: rows, error: null });
    const result = await fetchMacroDailyLogs(60, "2026-03-02");
    expect(mockSelect).toHaveBeenCalledWith("log_date, weight, calories, protein, fat, carbs, season_id, nutrition_status");
    expect(mockGte).toHaveBeenCalledWith("log_date", "2026-01-02");
    expect(mockLte).toHaveBeenCalledWith("log_date", "2026-03-02");
    expect(mockOrder).toHaveBeenCalledWith("log_date", { ascending: false });
    expect(mockLimit).toHaveBeenCalledWith(60);
    expect(mockLte.mock.invocationCallOrder[0]).toBeLessThan(mockOrder.mock.invocationCallOrder[0]!);
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.data).toHaveLength(2);
      expect(result.data[0]!.log_date).toBe("2026-03-01"); // reverse 後は昇順
    }
  });

  it("正常系: データが null のとき kind=ok で空配列を返す", async () => {
    setupLimitChain({ data: null, error: null });
    const result = await fetchMacroDailyLogs();
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.data).toEqual([]);
    }
  });

  it("異常系: DB エラーのとき kind=error を返す", async () => {
    setupLimitChain({ data: null, error: { message: "connection error", code: "PGRST000" } });
    const result = await fetchMacroDailyLogs();
    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toBe("connection error");
    }
  });
});

// ── fetchTdeeDailyLogs ────────────────────────────────────────────────────────

describe("fetchTdeeDailyLogs", () => {
  it.each([["2026-12-30", "2026-12-01"], ["2027-01-01", "2026-12-03"], ["2024-03-29", "2024-02-29"]])("末日 %s から30暦日。状態列がないときだけ再取得", async (end, start) => {
    const row = { log_date: end, calories: 620, weight: 72, season_id: null };
    setupLimitChain({ data: [row], error: null });
    mockLimit.mockResolvedValueOnce({ data: null, error: { code: "42703", message: "nutrition_status missing" } });
    expect(await fetchTdeeDailyLogs(30, end)).toEqual({ kind: "ok", data: [row] });
    expect(mockSelect).toHaveBeenLastCalledWith("log_date, weight, calories, season_id");
    expect(mockGte).toHaveBeenLastCalledWith("log_date", start);
    expect(mockLte).toHaveBeenLastCalledWith("log_date", end);
    expect(mockLimit).toHaveBeenLastCalledWith(30);
  });

  beforeEach(() => jest.clearAllMocks());

  it("正常系: kind=ok で TdeeDailyLog[] を昇順で返す", async () => {
    const rows = [
      { log_date: "2026-03-02", weight: 72.3, calories: 1900 },
      { log_date: "2026-03-01", weight: 72.5, calories: 2000 },
    ];
    setupLimitChain({ data: rows, error: null });
    const result = await fetchTdeeDailyLogs(30, "2026-03-02");
    expect(mockSelect).toHaveBeenCalledWith("log_date, weight, calories, season_id, nutrition_status");
    expect(mockGte).toHaveBeenCalledWith("log_date", "2026-02-01");
    expect(mockLte).toHaveBeenCalledWith("log_date", "2026-03-02");
    expect(mockLte.mock.invocationCallOrder[0]).toBeLessThan(mockLimit.mock.invocationCallOrder[0]!);
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.data).toHaveLength(2);
      expect(result.data[0]!.log_date).toBe("2026-03-01");
    }
  });

  it("正常系: データが null のとき kind=ok で空配列を返す", async () => {
    setupLimitChain({ data: null, error: null });
    const result = await fetchTdeeDailyLogs();
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.data).toEqual([]);
    }
  });

  it("異常系: DB エラーのとき kind=error を返す", async () => {
    setupLimitChain({ data: null, error: { message: "DB error", code: "PGRST000" } });
    const result = await fetchTdeeDailyLogs();
    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toBe("DB error");
    }
  });
});

// ── fetchLatestUpdatedAt ──────────────────────────────────────────────────────

describe("fetchLatestUpdatedAt", () => {
  beforeEach(() => jest.clearAllMocks());

  it("正常系: updated_at 文字列を返す", async () => {
    const rows = [{ updated_at: "2026-03-21T10:00:00Z" }];
    setupLimitChain({ data: rows, error: null });
    const result = await fetchLatestUpdatedAt("2026-03-21");
    expect(mockLte).toHaveBeenCalledWith("log_date", "2026-03-21");
    expect(mockOrder).toHaveBeenCalledWith("updated_at", { ascending: false });
    expect(result).toBe("2026-03-21T10:00:00Z");
  });

  it("正常系: データが空のとき null を返す", async () => {
    setupLimitChain({ data: [], error: null });
    const result = await fetchLatestUpdatedAt();
    expect(result).toBeNull();
  });

  it("異常系: DB エラーのとき undefined を返す", async () => {
    setupLimitChain({ data: null, error: { message: "DB error" } });
    const result = await fetchLatestUpdatedAt();
    expect(result).toBeUndefined();
  });
});

describe("fetchSeasonHistoryDailyLogs", () => {
  beforeEach(() => jest.clearAllMocks());

  it("season_id nullを含む履歴用projectionをQueryResultで返す", async () => {
    const rows = [
      { log_date: "2026-03-01", weight: 72.5, season_id: 1 },
      { log_date: "2026-03-02", weight: 72.3, season_id: null },
    ];
    setupChain({ data: rows, error: null });

    await expect(fetchSeasonHistoryDailyLogs()).resolves.toEqual({
      kind: "ok",
      data: rows,
    });
    expect(mockSelect).toHaveBeenCalledWith("log_date, weight, season_id", { count: "exact" });
  });

  it("DBエラーをQueryResult errorとして返す", async () => {
    setupChain({ data: null, error: { message: "DB error", code: "PGRST000" } });
    await expect(fetchSeasonHistoryDailyLogs()).resolves.toEqual({
      kind: "error",
      message: "DB error",
    });
  });
});

// ── fetchDailyLogsForSettings ─────────────────────────────────────────────────

describe("fetchDailyLogsForSettings", () => {
  beforeEach(() => jest.clearAllMocks());

  it("正常系: kind=ok でログ行を返す", async () => {
    const rows = [
      { log_date: "2026-03-01", weight: 72.5, calories: 2000 },
    ];
    setupChain({ data: rows, error: null });
    const result = await fetchDailyLogsForSettings();
    expect(mockSelect).toHaveBeenCalledWith(expect.stringContaining("season_id"), { count: "exact" });
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.data).toHaveLength(1);
    }
  });

  it("正常系: データが null のとき kind=ok で空配列を返す", async () => {
    setupChain({ data: null, error: null });
    const result = await fetchDailyLogsForSettings();
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.data).toEqual([]);
    }
  });

  it("異常系: DB エラーのとき kind=error を返す", async () => {
    setupChain({ data: null, error: { message: "DB error", code: "PGRST000" } });
    const result = await fetchDailyLogsForSettings();
    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toBe("DB error");
    }
  });
});

// ── fetchCareerLogs ───────────────────────────────────────────────────────────

describe("fetchCareerLogs", () => {
  beforeEach(() => jest.clearAllMocks());

  it("正常系: kind=ok で CareerLog[] を返す", async () => {
    const rows = [
      { id: 1, log_date: "2025-01-01", weight: 75.0, season: "2025_Spring", target_date: "2025-06-01", note: null },
    ];
    setupChain({ data: rows, error: null });
    const result = await fetchCareerLogs();
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.data).toHaveLength(1);
      expect(result.data[0]!.season).toBe("2025_Spring");
    }
  });

  it("正常系: データが null のとき kind=ok で空配列を返す", async () => {
    setupChain({ data: null, error: null });
    const result = await fetchCareerLogs();
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.data).toEqual([]);
    }
  });

  it("異常系: DB エラーのとき kind=error を返す", async () => {
    setupChain({ data: null, error: { message: "DB error", code: "PGRST000" } });
    const result = await fetchCareerLogs();
    expect(result.kind).toBe("error");
    if (result.kind === "error") {
      expect(result.message).toBe("DB error");
    }
  });
});

// ── fetchCareerLogsForDashboard ───────────────────────────────────────────────

describe("fetchCareerLogsForDashboard", () => {
  beforeEach(() => jest.clearAllMocks());

  it("正常系: log_date / season / target_date を含む行を返す", async () => {
    const rows = [
      { log_date: "2025-01-01", season: "2025_Spring", target_date: "2025-06-01" },
    ];
    setupChain({ data: rows, error: null });
    const result = await fetchCareerLogsForDashboard();
    expect(result).toHaveLength(1);
    expect(result[0]!.season).toBe("2025_Spring");
  });

  it("異常系: DB エラーのとき空配列を返す", async () => {
    setupChain({ data: null, error: { message: "err" } });
    const result = await fetchCareerLogsForDashboard();
    expect(result).toEqual([]);
  });
});

// ── fetchPredictions ──────────────────────────────────────────────────────────

describe("fetchPredictions", () => {
  beforeEach(() => jest.clearAllMocks());

  const day = (d: number) => new Date(Date.UTC(2026, 0, d)).toISOString().slice(0, 10);
  const series = (anchor: number, run: number) => Array.from({ length: 180 }, (_, i) => ({
    ds: day(anchor + i + 1), created_at: `2026-01-20T01:00:0${run}Z`, yhat: 70 + run,
  }));

  function setupPredictions(result: ChainResult) {
    mockLimit.mockResolvedValue(result);
    mockOrder.mockReturnValue({ order: mockOrder, limit: mockLimit });
    mockSelect.mockReturnValue({ order: mockOrder });
    mockFrom.mockReturnValue({ select: mockSelect });
  }

  it("起点の前進・旅行5日目の後退・同日再実行でも最新回だけを全体表示に渡す", async () => {
    const saved = new Map<string, ReturnType<typeof series>[number]>();
    for (const [run, anchor] of [15, 19, 15, 15].entries()) {
      const rows = series(anchor, run);
      rows.forEach(row => saved.set(row.ds, row));
      const ordered = [...saved.values()].sort((a, b) =>
        b.created_at.localeCompare(a.created_at) || a.ds.localeCompare(b.ds)
      );
      setupPredictions({ data: ordered.slice(0, 180), error: null });
      const latest = await fetchPredictions();
      expect(mockOrder).toHaveBeenCalledWith("created_at", { ascending: false });
      expect(mockOrder).toHaveBeenCalledWith("ds", { ascending: true });
      expect(mockLimit).toHaveBeenCalledWith(180);
      expect(latest).toEqual(rows);
      if (run >= 2) {
        expect(ordered.filter(row => row.ds > day(20))).toHaveLength(179);
        const map = buildForecastMap(latest, day(20));
        expect(map.size).toBe(175);
        expect([...map.keys()][0]).toBe(day(21));
        expect([...map.keys()].at(-1)).toBe(day(195));
        expect(map.has(day(20))).toBe(false);
        expect(new Set(map.values())).toEqual(new Set([70 + run]));
      }
    }
  });

  it("予測の取得処理が例外でもホームの他の表示を継続できる", async () => {
    setupPredictions({ data: [], error: null });
    mockLimit.mockRejectedValueOnce(new Error("internal detail"));
    expect(await fetchDashboardPredictions()).toEqual({ kind: "error", message: "体重予測を取得できませんでした。" });
  });

  it("欠落や別の計算回との混在を完全な結果として扱わない", async () => {
    const rows = series(15, 1);
    for (const data of [rows.slice(1), [...rows.slice(1), series(16, 0)[179]], [...rows.slice(1), rows[179]]]) {
      setupPredictions({ data, error: null });
      expect(await fetchPredictions()).toEqual([]);
      expect(await fetchDashboardPredictions()).toEqual({ kind: "ok", data: [] });
    }
  });

  it("正常系: データが空のとき空配列を返す", async () => {
    setupPredictions({ data: [], error: null });
    const result = await fetchPredictions();
    expect(result).toEqual([]);
  });

  it("異常系: DB エラーのとき空配列を返す", async () => {
    setupPredictions({ data: null, error: { message: "DB error" } });
    expect(await fetchDashboardPredictions()).toMatchObject({ kind: "error" });
    const result = await fetchPredictions();
    expect(result).toEqual([]);
  });
});
describe("食事状態の投影", () => {
  beforeEach(() => jest.clearAllMocks());
  it.each(["draft", "confirmed", null] as const)("同じ日の状態 %s を各画面へ渡す", async (nutrition_status) => {
    const data = [{ log_date: "2026-12-30", calories: 420, nutrition_status }];
    setupChain({ data, error: null });
    expect(await fetchDashboardDailyLogs()).toEqual({ kind: "ok", data });
    expect(await fetchDailyLogsForSettings()).toEqual({ kind: "ok", data });
    setupLimitChain({ data, error: null });
    expect(await fetchMacroDailyLogs(60, "2026-12-30")).toEqual({ kind: "ok", data });
    for (const [projection] of mockSelect.mock.calls) expect(projection).toContain("nutrition_status");
  });

  it("状態だけ導入済みの環境では、版以外の列は維持する", async () => {
    const data = [{ log_date: "2026-12-30", nutrition_status: "draft", calories: 420 }];
    setupChain({ data, error: null });
    mockOrder.mockReturnValueOnce({ range: async () => ({
      data: null, count: null, error: { code: "42703", message: "daily_logs.nutrition_revision does not exist" },
    }) });
    expect(await fetchDashboardDailyLogs()).toEqual({ kind: "ok", data });
    expect(mockSelect.mock.calls[1][0]).toContain("nutrition_status");
    expect(mockSelect.mock.calls[1][0]).not.toContain("nutrition_revision");
  });

  it("旧DBの列未定義だけ旧投影を使う", async () => {
    setupLimitChain({ data: [], error: null });
    mockLimit.mockResolvedValueOnce({ data: null, error: { code: "42703", message: "daily_logs.nutrition_status does not exist" } });
    expect(await fetchMacroDailyLogs()).toEqual({ kind: "ok", data: [] });
    expect(mockSelect.mock.calls[1][0]).not.toContain("nutrition_status");
    mockLimit.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "nutrition_status" } });
    expect((await fetchMacroDailyLogs()).kind).toBe("error");
    expect(mockSelect).toHaveBeenCalledTimes(3);
  });
});

describe("fetchTdeeHistory", () => {
  it("上限より少ないページも実件数で続行し、不完全な結果を拒否", async () => {
    const row = { log_date: "2026-12-29", calories: 2000, weight: 72 };
    const range = jest.fn().mockResolvedValueOnce({ data: [row], count: 2, error: null })
      .mockResolvedValueOnce({ data: [{ ...row, log_date: "2026-12-30" }], count: 2, error: null })
      .mockResolvedValueOnce({ data: [], count: 1, error: null });
    mockFrom.mockReturnValue({ select: mockSelect });
    mockSelect.mockReturnValue({ lte: mockLte });
    mockLte.mockReturnValue({ order: mockOrder });
    mockOrder.mockReturnValue({ range });
    const result = await fetchTdeeHistory("2026-12-30");
    expect(result.kind === "ok" && result.data.length).toBe(2);
    expect(range).toHaveBeenNthCalledWith(2, 1, 1000);
    expect(mockLte).toHaveBeenLastCalledWith("log_date", "2026-12-30");
    expect((await fetchTdeeHistory("2026-12-30")).kind).toBe("error");
  });
});
