jest.mock("@/app/actions/saveDailyLog", () => ({
  saveDailyLog: jest.fn(),
}));
jest.mock("@/lib/cache/revalidate", () => ({
  revalidateAfterDailyLogMutation: jest.fn(),
}));

import { importDailyLogs } from "@/app/actions/importDailyLogs";
import { saveDailyLog } from "@/app/actions/saveDailyLog";
import { parseCSV, type ParsedRow } from "@/lib/utils/csvParser";
import { buildUpdatePayload } from "@/app/actions/buildUpdatePayload";

const mockSaveDailyLog = saveDailyLog as jest.Mock;

function makeRow(overrides: Partial<ParsedRow> = {}): ParsedRow {
  return {
    log_date: "2026-04-01",
    weight: 70.0,
    calories: null,
    protein: null,
    fat: null,
    carbs: null,
    note: null,
    is_cheat_day: false,
    is_refeed_day: false,
    is_eating_out: false,
    is_travel_day: false,
    is_tanning_day: false,
    is_posing_day: false,
    had_bowel_movement: null,
    training_type: null,
    work_mode: null,
    leg_flag: null,
    ...overrides,
  };
}

describe("importDailyLogs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("空配列を渡すと count=0, skipped=0 を返す", async () => {
    const result = await importDailyLogs([]);

    expect(result).toEqual({ ok: true, count: 0, skipped: 0 });
    expect(mockSaveDailyLog).not.toHaveBeenCalled();
  });

  it("体重だけのCSVでは体重だけがDB更新対象になる", async () => {
    mockSaveDailyLog.mockResolvedValue({ ok: true });
    const { rows } = parseCSV("log_date,weight\n2026-04-01,75.2\n2026-04-02,70kg");
    await importDailyLogs(rows);
    expect(mockSaveDailyLog).toHaveBeenCalledTimes(1);
    expect(buildUpdatePayload(mockSaveDailyLog.mock.calls[0]![0])).toStrictEqual({ weight: 75.2 });
  });

  it("食事状態を通常保存へ引き渡し、空欄や旧形式なら状態の指定を省く", async () => {
    mockSaveDailyLog.mockResolvedValue({ ok: true });
    const { rows } = parseCSV([
      "log_date,weight,calories,nutrition_status",
      "2026-04-01,70,430,draft", "2026-04-02,70,1800,confirmed", "2026-04-03,70,2200,",
      "2999-01-01,,420,draft",
    ].join("\n"));
    await importDailyLogs([...rows, ...parseCSV("log_date,calories\n2026-04-04,420").rows]);
    expect(mockSaveDailyLog.mock.calls.map(([input]) => buildUpdatePayload(input))).toEqual([
      { weight: 70, calories: 430, nutrition_status: "draft" },
      { weight: 70, calories: 1800, nutrition_status: "confirmed" },
      { weight: 70, calories: 2200 },
      { calories: 420, nutrition_status: "draft" },
      { calories: 420 },
    ]);
  });

  it("saveDailyLog が呼ばれる", async () => {
    mockSaveDailyLog.mockResolvedValue({ ok: true });
    const row = makeRow();

    const result = await importDailyLogs([row]);

    expect(result).toEqual({ ok: true, count: 1, skipped: 0 });
    expect(mockSaveDailyLog).toHaveBeenCalledWith(
      {
        log_date: "2026-04-01",
        weight: 70.0,
        calories: null,
        protein: null,
        fat: null,
        carbs: null,
        note: null,
        is_cheat_day: false,
        is_refeed_day: false,
        is_eating_out: false,
        is_travel_day: false,
        is_tanning_day: false,
        is_posing_day: false,
        had_bowel_movement: null,
        training_type: null,
        work_mode: null,
      },
      { skipRevalidate: true },
    );
  });

  it("saveDailyLog 失敗時は skipped をインクリメントする", async () => {
    mockSaveDailyLog.mockResolvedValue({ ok: false, message: "invalid" });

    const result = await importDailyLogs([makeRow()]);

    expect(result).toEqual({ ok: true, count: 0, skipped: 1 });
  });

  it("saveDailyLog の認証切れはインポート全体のエラーとして返す", async () => {
    mockSaveDailyLog.mockResolvedValue({
      ok: false,
      message: "ログインし直してください",
      reason: "auth_required",
    });

    const result = await importDailyLogs([makeRow()]);

    expect(result).toEqual({ ok: false, message: "ログインし直してください", count: 0, skipped: 0, unknown: 0 });
  });

  it.each(["auth_required", "unknown", "exception"])("途中停止（%s）までの確定件数を返し、後続を送らない", async reason => {
    mockSaveDailyLog.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, message: "invalid" });
    if (reason === "exception") mockSaveDailyLog.mockRejectedValueOnce(new Error("offline"));
    else mockSaveDailyLog.mockResolvedValueOnce({ ok: false, reason, message: "失敗" });
    const rows = [1, 2, 3, 4].map(i => makeRow({ log_date: "2026-04-0" + i }));
    const result = await importDailyLogs(rows);
    expect(result).toMatchObject({ ok: false, count: 1, skipped: 1, unknown: reason === "auth_required" ? 0 : 1 });
    expect(mockSaveDailyLog).toHaveBeenCalledTimes(3);
  });

  it("複数行の成功・失敗件数を集計する", async () => {
    mockSaveDailyLog
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, message: "invalid" })
      .mockResolvedValueOnce({ ok: true });

    const result = await importDailyLogs([
      makeRow({ log_date: "2026-04-01" }),
      makeRow({ log_date: "2026-04-02" }),
      makeRow({ log_date: "2026-04-03" }),
    ]);

    expect(result).toEqual({ ok: true, count: 2, skipped: 1 });
  });
});
