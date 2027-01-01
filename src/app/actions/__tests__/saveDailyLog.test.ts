/**
 * saveDailyLog — テスト
 *
 * フィールドの意味:
 *   undefined  → 「今回更新しない」= ペイロードに含めない
 *   null       → 「明示的クリア」  = ペイロードに含める
 *   値あり     → 「上書き」        = ペイロードに含める
 *
 * テスト構成:
 *   1. buildUpdatePayload  — 純粋関数のユニットテスト
 *   2. saveDailyLog action — Supabase をモックした結合テスト
 */

// ── モジュールモック (Jest により import より前にホイスト) ──────────────────
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(),
  requireCurrentUser: jest.fn(async () => ({ id: "test-user-id", email: "owner@example.com" })),
}));

import { buildUpdatePayload } from "../buildUpdatePayload";
import { saveDailyLog } from "../saveDailyLog";
import { createClient, requireCurrentUser } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockRequireCurrentUser = requireCurrentUser as jest.MockedFunction<typeof requireCurrentUser>;

// ── Supabase クライアントモックヘルパー ─────────────────────────────────────

/** saveDailyLog の RPC 呼び出し引数をキャプチャする型 */
type RpcCapture = {
  name?: string;
  p_log_date?: string;
  p_fields?: Record<string, unknown>;
  calls: Array<{ name: string; p_log_date: string; p_fields: Record<string, unknown> }>;
};

/**
 * saveDailyLog が内部で呼ぶ supabase クライアントをモックする。
 *
 * - rpc("save_daily_log_partial", ...) の引数を capture に記録する
 *
 * @param rpcError - RPC が返すエラー（省略時は null = 成功）
 */
function makeRpcMock(rpcError?: { message: string }, status = 200): RpcCapture {
  const capture: RpcCapture = { calls: [] };

  const mockClient: Record<string, unknown> = {
    rpc: jest.fn().mockImplementation(
      (name: string, args: { p_log_date: string; p_fields: Record<string, unknown> }) => {
        capture.name       = name;
        capture.p_log_date = args.p_log_date;
        capture.p_fields   = args.p_fields;
        capture.calls.push({ name, p_log_date: args.p_log_date, p_fields: args.p_fields });
        return Promise.resolve({ error: rpcError ?? null, status });
      }
    ),
  };

  mockCreateClient.mockReturnValueOnce(mockClient as unknown as ReturnType<typeof createClient>);
  return capture;
}

describe("食事の状態", () => {
  it("合計の再送なしに確定できる", async () => {
    const rpc = makeRpcMock();
    expect(await saveDailyLog({ log_date: "2025-01-02", nutrition_status: "confirmed" })).toEqual({ ok: true });
    expect(rpc.calls).toEqual([{ name: "save_daily_log_with_status", p_log_date: "2025-01-02", p_fields: { nutrition_status: "confirmed" } }]);
  });
  it("入力中は合計と一緒に保存できる", async () => {
    const rpc = makeRpcMock();
    await saveDailyLog({ log_date: "2025-01-02", nutrition_status: "draft", calories: 420, fat: 0 });
    expect(rpc.p_fields).toEqual({ nutrition_status: "draft", calories: 420, fat: 0 });
  });
  it("未来日は実測体重を拒否し、食事だけの入力中データは受け付ける", async () => {
    const rpc = makeRpcMock();
    const plan = { log_date: "2999-01-01", calories: 420, nutrition_status: "draft" as const };
    expect(await saveDailyLog({ ...plan, weight: 70 })).toMatchObject({ ok: false, reason: "invalid" });
    expect(rpc.calls).toHaveLength(0);
    expect(await saveDailyLog(plan)).toEqual({ ok: true });
    expect(rpc.p_fields).toEqual({ calories: 420, nutrition_status: "draft" });
  });

  it("未来日の確定・不正な状態・食事なしを拒否する", async () => {
    for (const entry of [{ log_date: "2999-01-01" }, { nutrition_status: "other" }, { calories: null }, { calories: 0 }]) {
      const input = { log_date: "2025-01-02", nutrition_status: "confirmed", ...entry };
      expect(await saveDailyLog(input as Parameters<typeof saveDailyLog>[0])).toMatchObject({ ok: false });
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 1. buildUpdatePayload — 純粋関数のユニットテスト
// ════════════════════════════════════════════════════════════════════════════

describe("buildUpdatePayload — undefined/null/値の区別", () => {
  test("undefined フィールドはペイロードに含まれない", () => {
    const payload = buildUpdatePayload({ weight: 70.5 });
    expect(payload).toEqual({ weight: 70.5 });
    expect("calories" in payload).toBe(false);
    expect("protein" in payload).toBe(false);
    expect("fat" in payload).toBe(false);
    expect("carbs" in payload).toBe(false);
    expect("note" in payload).toBe(false);
    expect("is_cheat_day" in payload).toBe(false);
  });

  test("null はペイロードに含まれる（明示的クリア）", () => {
    const payload = buildUpdatePayload({ weight: null, note: null });
    expect(payload).toEqual({ weight: null, note: null });
    expect("weight" in payload).toBe(true);
    expect("note" in payload).toBe(true);
  });

  test("undefined と null は別物として扱われる", () => {
    const withNull      = buildUpdatePayload({ weight: null });
    const withUndefined = buildUpdatePayload({});
    expect("weight" in withNull).toBe(true);        // null → 含む
    expect("weight" in withUndefined).toBe(false);  // undefined → 含まない
  });

  test("boolean false もペイロードに含まれる", () => {
    const payload = buildUpdatePayload({ is_cheat_day: false });
    expect(payload).toEqual({ is_cheat_day: false });
    expect("is_cheat_day" in payload).toBe(true);
  });

  test("boolean true もペイロードに含まれる", () => {
    const payload = buildUpdatePayload({ is_cheat_day: true, is_refeed_day: true });
    expect(payload.is_cheat_day).toBe(true);
    expect(payload.is_refeed_day).toBe(true);
  });

  test("全フィールド undefined → 空ペイロード", () => {
    const payload = buildUpdatePayload({});
    expect(Object.keys(payload)).toHaveLength(0);
  });

  test("全フィールド指定 → 全て含まれる", () => {
    const input = {
      weight: 70.0,
      calories: 2000,
      protein: 150,
      fat: 60,
      carbs: 200,
      note: "テスト",
      is_cheat_day: true,
      is_refeed_day: false,
      is_eating_out: false,
      is_travel_day: false,
    } as const;
    const payload = buildUpdatePayload(input);
    expect(Object.keys(payload)).toHaveLength(10);
    expect(payload).toEqual(input);
  });

  test("macro 4 項目がすべて 0 なら食事未記録としてすべて null にする", () => {
    const payload = buildUpdatePayload({ calories: 0, protein: 0, fat: 0, carbs: 0 });
    expect(payload).toEqual({ calories: null, protein: null, fat: null, carbs: null });
  });
});

describe("buildUpdatePayload — Phase 2.5 新規フィールド", () => {
  test("had_bowel_movement: true → ペイロードに含まれる", () => {
    const payload = buildUpdatePayload({ had_bowel_movement: true });
    expect(payload.had_bowel_movement).toBe(true);
  });

  test("had_bowel_movement: false → ペイロードに含まれる", () => {
    const payload = buildUpdatePayload({ had_bowel_movement: false });
    expect(payload.had_bowel_movement).toBe(false);
    expect("had_bowel_movement" in payload).toBe(true);
  });

  // DB が BOOLEAN DEFAULT NULL になったため null 送信が可能。
  // チップ再クリック → null = 「未記録」として明示クリアし DB に null を保存する。
  test("had_bowel_movement: null → ペイロードに含まれる（明示クリア=未記録）", () => {
    const payload = buildUpdatePayload({ had_bowel_movement: null });
    expect("had_bowel_movement" in payload).toBe(true);
    expect(payload.had_bowel_movement).toBeNull();
  });

  test("had_bowel_movement: undefined → ペイロードに含まれない（既存値を保持）", () => {
    const payload = buildUpdatePayload({});
    expect("had_bowel_movement" in payload).toBe(false);
  });

  test("training_type: 'off' → leg_flag: false (オフ日 = 非レッグ日と確定)", () => {
    // off は「トレーニングなしと明示した日」。null (未記録) とは区別する。
    const payload = buildUpdatePayload({ training_type: "off" });
    expect(payload.training_type).toBe("off");
    expect(payload.leg_flag).toBe(false);
  });

  test("training_type: 'chest' → leg_flag: false が同時に設定される", () => {
    const payload = buildUpdatePayload({ training_type: "chest" });
    expect(payload.training_type).toBe("chest");
    expect(payload.leg_flag).toBe(false);
  });

  test("training_type: 'arms' → leg_flag: false が同時に設定される", () => {
    const payload = buildUpdatePayload({ training_type: "arms" });
    expect(payload.training_type).toBe("arms");
    expect(payload.leg_flag).toBe(false);
  });

  test("training_type: 'quads' → leg_flag: true が同時に設定される", () => {
    const payload = buildUpdatePayload({ training_type: "quads" });
    expect(payload.training_type).toBe("quads");
    expect(payload.leg_flag).toBe(true);
  });

  test("training_type: 'glutes_hamstrings' → leg_flag: true", () => {
    const payload = buildUpdatePayload({ training_type: "glutes_hamstrings" });
    expect(payload.training_type).toBe("glutes_hamstrings");
    expect(payload.leg_flag).toBe(true);
  });

  test("training_type: null → leg_flag: null (明示的クリア時も同時にクリア)", () => {
    const payload = buildUpdatePayload({ training_type: null });
    expect(payload.training_type).toBeNull();
    expect(payload.leg_flag).toBeNull();
  });

  test("training_type: undefined → leg_flag もペイロードに含まれない", () => {
    const payload = buildUpdatePayload({});
    expect("training_type" in payload).toBe(false);
    expect("leg_flag" in payload).toBe(false);
  });

  test("work_mode: 'office' → ペイロードに含まれる", () => {
    const payload = buildUpdatePayload({ work_mode: "office" });
    expect(payload.work_mode).toBe("office");
  });

  test("work_mode: null → 明示的クリア", () => {
    const payload = buildUpdatePayload({ work_mode: null });
    expect("work_mode" in payload).toBe(true);
    expect(payload.work_mode).toBeNull();
  });

  test("work_mode: undefined → ペイロードに含まれない", () => {
    const payload = buildUpdatePayload({});
    expect("work_mode" in payload).toBe(false);
  });

  test("Phase 2.5 全フィールドを同時指定", () => {
    const payload = buildUpdatePayload({
      had_bowel_movement: true,
      training_type: "back",
      work_mode: "remote",
    });
    expect(payload.had_bowel_movement).toBe(true);
    expect(payload.training_type).toBe("back");
    expect(payload.leg_flag).toBe(false);
    expect(payload.work_mode).toBe("remote");
  });
});

describe("buildUpdatePayload — 部分更新シナリオ", () => {
  test("体重のみ更新: macro フィールドはペイロードに含まれない", () => {
    const payload = buildUpdatePayload({ weight: 68.5 });
    expect(payload.weight).toBe(68.5);
    expect("calories" in payload).toBe(false);
    expect("protein" in payload).toBe(false);
    expect("fat" in payload).toBe(false);
    expect("carbs" in payload).toBe(false);
    expect("note" in payload).toBe(false);
  });

  test("macro のみ更新: weight・note・タグはペイロードに含まれない", () => {
    const payload = buildUpdatePayload({
      calories: 1800,
      protein: 140,
      fat: 55,
      carbs: 180,
    });
    expect(payload.calories).toBe(1800);
    expect(payload.protein).toBe(140);
    expect("weight" in payload).toBe(false);
    expect("note" in payload).toBe(false);
    expect("is_cheat_day" in payload).toBe(false);
  });

  test("タグのみ更新: weight・macro・note はペイロードに含まれない", () => {
    const payload = buildUpdatePayload({ is_cheat_day: true });
    expect(payload.is_cheat_day).toBe(true);
    expect("weight" in payload).toBe(false);
    expect("calories" in payload).toBe(false);
    expect("note" in payload).toBe(false);
  });

  test("メモのみ更新: 他フィールドはペイロードに含まれない", () => {
    const payload = buildUpdatePayload({ note: "今日は良い感じ" });
    expect(payload.note).toBe("今日は良い感じ");
    expect("weight" in payload).toBe(false);
    expect("calories" in payload).toBe(false);
  });

  test("未操作タグ (undefined) は既存値を保持するためペイロードに含まれない", () => {
    const payload = buildUpdatePayload({ weight: 70.0, is_cheat_day: true });
    expect("is_refeed_day" in payload).toBe(false);
    expect("is_eating_out" in payload).toBe(false);
  });

  // ※ buildUpdatePayload 自体は空文字を通す。呼び出し側 (MealLogger) が
  //   未操作なら undefined、空文字による明示クリアなら null へ変換する責務を持つ。
  test("空文字を渡した場合はそのまま含まれる（呼び出し側での変換が必要）", () => {
    const payload = buildUpdatePayload({ note: "" });
    expect(payload.note).toBe("");
  });
});

describe("buildUpdatePayload — null による明示的クリア", () => {
  test("weight: null → 明示的クリアとしてペイロードに含まれる", () => {
    const payload = buildUpdatePayload({ weight: null });
    expect("weight" in payload).toBe(true);
    expect(payload.weight).toBeNull();
  });

  test("note: null → 明示的クリアとしてペイロードに含まれる", () => {
    const payload = buildUpdatePayload({ note: null });
    expect("note" in payload).toBe(true);
    expect(payload.note).toBeNull();
  });

  test("複数フィールドを null でクリア", () => {
    const payload = buildUpdatePayload({ calories: null, protein: null, fat: null, carbs: null });
    expect(payload.calories).toBeNull();
    expect(payload.protein).toBeNull();
    expect(payload.fat).toBeNull();
    expect(payload.carbs).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 2. saveDailyLog action — Supabase RPC モックを使った結合テスト
//
// read-then-write (select → insert/update 分岐) を廃止し、
// save_daily_log_partial RPC の 1 呼び出しで atomic upsert を実現している。
// テストは RPC への引数 (p_log_date, p_fields) を検証する。
// ════════════════════════════════════════════════════════════════════════════

describe("saveDailyLog — atomic upsert (RPC 呼び出し検証)", () => {
  test("認証切れはログインし直しメッセージとして返す", async () => {
    mockCreateClient.mockClear();
    mockRequireCurrentUser.mockRejectedValueOnce(new Error("auth_required"));

    const result = await saveDailyLog({ log_date: "2026-03-13", weight: 70.5 });

    expect(result).toEqual({
      ok: false,
      message: "ログインし直してください",
      reason: "auth_required",
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  test("weight のみ → RPC が save_daily_log_partial で呼ばれ p_fields に weight が含まれる", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({ log_date: "2026-03-13", weight: 70.5 });

    expect(result.ok).toBe(true);
    expect(capture.name).toBe("save_daily_log_partial");
    expect(capture.p_log_date).toBe("2026-03-13");
    expect(capture.p_fields?.weight).toBe(70.5);
    // 未指定フィールドは p_fields に含まれない
    expect("calories" in (capture.p_fields ?? {})).toBe(false);
    expect("protein"  in (capture.p_fields ?? {})).toBe(false);
  });

  test("macro のみ → p_fields に calories/protein が含まれ weight は含まれない", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      calories: 2000,
      protein: 150,
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields?.calories).toBe(2000);
    expect(capture.p_fields?.protein).toBe(150);
    expect("weight" in (capture.p_fields ?? {})).toBe(false);
  });

  test("macro 4 項目がすべて 0 なら p_fields にすべて null を送る", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-09-03",
      calories: 0,
      protein: 0,
      fat: 0,
      carbs: 0,
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields).toMatchObject({
      calories: null,
      protein: null,
      fat: null,
      carbs: null,
    });
  });

  test("calories = 0 で PFC が全項目 0 でなければ保存しない", async () => {
    mockCreateClient.mockClear();
    const result = await saveDailyLog({
      log_date: "2026-09-03",
      calories: 0,
      protein: 10,
      fat: 0,
      carbs: 0,
    });

    expect(result).toEqual({
      ok: false,
      message: "カロリーは正数で入力するか、食事未記録として空にしてください",
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  // 全フィールド undefined → DB アクセスなしでエラー
  //
  // 設計判断: 全フィールド undefined の送信は「保存するデータがない」エラーとする。
  //   - no-op 成功にすると、フォームの空送信や実装バグが検出できなくなる
  //   - サーバー側のガードとして明示的に弾き、RPC も呼ばない
  //   - UI 側 (MealLogger の hasContent チェック) で通常は防がれるため、
  //     このパスはプログラミングエラー検出が主目的
  test("全フィールド undefined → ok: false (保存するデータがありません)", async () => {
    const result = await saveDailyLog({ log_date: "2026-03-13" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toBe("保存するデータがありません");
    }
  });

  it.each([401, 403])("RPC の認証失敗（status %i）は再ログインを促す", async status => {
    makeRpcMock({ message: "unauthorized" }, status);
    const result = await saveDailyLog({ log_date: "2026-03-13", weight: 70.5 });
    expect(result).toMatchObject({ ok: false, reason: "auth_required" });
  });

  it.each([0, 504])("RPC の通信失敗（status %i）は保存結果不明を伝える", async status => {
    makeRpcMock({ message: "fetch failed" }, status);
    const result = await saveDailyLog({ log_date: "2026-03-13", weight: 70.5 });
    expect(result).toMatchObject({ ok: false, reason: "unknown" });
  });

  test("増量計画の起点の体重を空にした場合は開始日変更を案内する", async () => {
    makeRpcMock({ message: "season_plan_start_log_required" }, 400);
    const result = await saveDailyLog({ log_date: "2026-03-13", weight: null });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("増量計画開始日") });
  });

  test("RPC がエラーを返す → ok: false", async () => {
    makeRpcMock({ message: "DB error" });
    const result = await saveDailyLog({ log_date: "2026-03-13", weight: 70.5 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("保存に失敗しました");
    }
  });
});

describe("saveDailyLog — 連続保存シナリオ（体重→macro）", () => {
  /**
   * RPC ベースでの partial update 意味論の確認。
   *
   * 旧: 1回目 insert / 2回目 update と分岐していた。
   * 新: 両回とも同じ RPC を呼ぶ。p_fields に「送ったフィールドのみ」が含まれることで
   *     DB 側の ON CONFLICT CASE WHEN により未指定フィールドが保持される。
   *
   * テストが担保すること:
   *   - 2回目の p_fields に weight が含まれないこと（RPC が weight を触らない = 保持）
   */
  test("weight 保存後に macro のみ保存: 2回目 p_fields に weight が含まれない", async () => {
    // --- 1回目: weight のみ ---
    const capture1 = makeRpcMock();
    const result1 = await saveDailyLog({ log_date: "2026-03-13", weight: 70.5 });

    expect(result1.ok).toBe(true);
    expect(capture1.p_fields?.weight).toBe(70.5);
    expect("calories" in (capture1.p_fields ?? {})).toBe(false);
    expect("protein"  in (capture1.p_fields ?? {})).toBe(false);

    // --- 2回目: macro のみ ---
    const capture2 = makeRpcMock();
    const result2 = await saveDailyLog({
      log_date: "2026-03-13",
      calories: 2000,
      protein: 150,
      fat: 60,
      carbs: 200,
    });

    expect(result2.ok).toBe(true);
    // macro 4 項目のみ p_fields に含まれる
    expect(capture2.p_fields?.calories).toBe(2000);
    expect(capture2.p_fields?.protein).toBe(150);
    expect(capture2.p_fields?.fat).toBe(60);
    expect(capture2.p_fields?.carbs).toBe(200);
    // weight は p_fields になし → RPC は weight を触らない → DB 値は保持される
    expect("weight"       in (capture2.p_fields ?? {})).toBe(false);
    expect("note"         in (capture2.p_fields ?? {})).toBe(false);
    expect("is_cheat_day" in (capture2.p_fields ?? {})).toBe(false);
  });

  test("タグのみ保存: p_fields に is_cheat_day のみ、weight・macro は含まれない", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      is_cheat_day: true,
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields?.is_cheat_day).toBe(true);
    expect("weight"   in (capture.p_fields ?? {})).toBe(false);
    expect("calories" in (capture.p_fields ?? {})).toBe(false);
  });

  test("note のみ保存: p_fields に note のみ、他フィールドは含まれない", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      note: "体調良好",
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields?.note).toBe("体調良好");
    expect("weight"       in (capture.p_fields ?? {})).toBe(false);
    expect("calories"     in (capture.p_fields ?? {})).toBe(false);
    expect("is_cheat_day" in (capture.p_fields ?? {})).toBe(false);
  });

  test("training_type 保存時に leg_flag が p_fields に同時に含まれる", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      training_type: "quads",
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields?.training_type).toBe("quads");
    // leg_flag は buildUpdatePayload が training_type から導出して追加する
    expect(capture.p_fields?.leg_flag).toBe(true);
  });

  test("training_type: null → leg_flag も null で p_fields に含まれる（明示クリア）", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      training_type: null,
    });

    expect(result.ok).toBe(true);
    expect("training_type" in (capture.p_fields ?? {})).toBe(true);
    expect(capture.p_fields?.training_type).toBeNull();
    expect("leg_flag" in (capture.p_fields ?? {})).toBe(true);
    expect(capture.p_fields?.leg_flag).toBeNull();
  });

  test("had_bowel_movement・work_mode のみ保存: 他フィールドは含まれない", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      had_bowel_movement: true,
      work_mode: "office",
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields?.had_bowel_movement).toBe(true);
    expect(capture.p_fields?.work_mode).toBe("office");
    expect("weight"        in (capture.p_fields ?? {})).toBe(false);
    expect("step_count"    in (capture.p_fields ?? {})).toBe(false);
    expect("training_type" in (capture.p_fields ?? {})).toBe(false);
    expect("leg_flag"      in (capture.p_fields ?? {})).toBe(false);
  });

  test("had_bowel_movement: null → p_fields にキーが含まれ値が null（明示クリア=未記録）", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      had_bowel_movement: null,
    });

    expect(result.ok).toBe(true);
    expect("had_bowel_movement" in (capture.p_fields ?? {})).toBe(true);
    expect(capture.p_fields?.had_bowel_movement).toBeNull();
  });
});

describe("saveDailyLog — log_date バリデーション", () => {
  // 正常系
  test("通常の日付 → ok: true", async () => {
    makeRpcMock();
    const result = await saveDailyLog({ log_date: "2026-03-13", weight: 70.0 });
    expect(result.ok).toBe(true);
  });

  test("うるう年 2月29日 (2024) → ok: true", async () => {
    makeRpcMock();
    const result = await saveDailyLog({ log_date: "2024-02-29", weight: 70.0 });
    expect(result.ok).toBe(true);
  });

  test("月末 1月31日 → ok: true", async () => {
    makeRpcMock();
    const result = await saveDailyLog({ log_date: "2026-01-31", weight: 70.0 });
    expect(result.ok).toBe(true);
  });

  test("月末 4月30日 → ok: true", async () => {
    makeRpcMock();
    const result = await saveDailyLog({ log_date: "2026-04-30", weight: 70.0 });
    expect(result.ok).toBe(true);
  });

  // 異常系: フォーマット不正
  test("スラッシュ区切り (2026/03/13) → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "2026/03/13", weight: 70.0 });
    expect(result.ok).toBe(false);
  });

  test("空文字 → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "", weight: 70.0 });
    expect(result.ok).toBe(false);
  });

  test("数字のみ (20260313) → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "20260313", weight: 70.0 });
    expect(result.ok).toBe(false);
  });

  test("任意文字列 ('abc') → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "abc", weight: 70.0 });
    expect(result.ok).toBe(false);
  });

  // 異常系: 実在しない日付
  test("非うるう年 2月29日 (2026) → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "2026-02-29", weight: 70.0 });
    expect(result.ok).toBe(false);
  });

  test("存在しない日 4月31日 → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "2026-04-31", weight: 70.0 });
    expect(result.ok).toBe(false);
  });

  test("存在しない月 13月 → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "2026-13-01", weight: 70.0 });
    expect(result.ok).toBe(false);
  });

  test("0月 → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "2026-00-01", weight: 70.0 });
    expect(result.ok).toBe(false);
  });

  test("0日 → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "2026-01-00", weight: 70.0 });
    expect(result.ok).toBe(false);
  });
});

describe("saveDailyLog — Phase 2.5 バリデーション", () => {
  test("training_type: 'off' → ok: true (有効値)", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({ log_date: "2026-03-13", training_type: "off" });
    expect(result.ok).toBe(true);
    expect(capture.p_fields?.training_type).toBe("off");
    expect(capture.p_fields?.leg_flag).toBe(false);
  });

  test("training_type: 'arms' → ok: true (有効値)", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({ log_date: "2026-03-13", training_type: "arms" });
    expect(result.ok).toBe(true);
    expect(capture.p_fields?.training_type).toBe("arms");
    expect(capture.p_fields?.leg_flag).toBe(false);
  });

  test("training_type が不正な値 → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "2026-03-13", training_type: "legs" });
    expect(result.ok).toBe(false);
  });

  test("work_mode が不正な値 → ok: false", async () => {
    const result = await saveDailyLog({ log_date: "2026-03-13", work_mode: "home" });
    expect(result.ok).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// RPC 保存戦略: UPDATE 先行 / INSERT fallback
//
// 旧実装の INSERT ... ON CONFLICT DO UPDATE は、p_fields に weight がないと
// INSERT 側の NOT NULL 制約で既存行更新でも失敗する問題があった。
// 新実装は「UPDATE 先行 → 行なければ INSERT」方式で、
// 既存行への partial update は INSERT 側に触れない。
// ════════════════════════════════════════════════════════════════════════════

describe("saveDailyLog — 既存行 partial update (fix: INSERT NOT NULL 回避)", () => {
  test("既存行に training_type だけ更新: weight なしでも ok: true", async () => {
    // 既存行への partial update は INSERT 側に触れないため weight 不要
    const capture = makeRpcMock(); // RPC 成功
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      training_type: "back",
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields?.training_type).toBe("back");
    expect(capture.p_fields?.leg_flag).toBe(false);
    // weight は p_fields に含まれない（既存行の値を保持する意図）
    expect("weight" in (capture.p_fields ?? {})).toBe(false);
  });

  test("既存行に work_mode だけ更新: weight なしでも ok: true", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-13",
      work_mode: "remote",
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields?.work_mode).toBe("remote");
    expect("weight" in (capture.p_fields ?? {})).toBe(false);
  });

  test("RPC が new_log_requires_weight を返す → 分かりやすいメッセージ", async () => {
    // 新規日付への weight なし保存: RPC がエラーコードを返す
    makeRpcMock({ message: "new_log_requires_weight" });
    const result = await saveDailyLog({
      log_date: "2026-03-20",
      training_type: "chest",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toBe("新しい日付を作成するには体重の入力が必要です");
    }
  });

  test("新規日付への weight あり保存は従来通り ok: true", async () => {
    const capture = makeRpcMock();
    const result = await saveDailyLog({
      log_date: "2026-03-20",
      weight: 70.0,
      training_type: "chest",
    });

    expect(result.ok).toBe(true);
    expect(capture.p_fields?.weight).toBe(70.0);
    expect(capture.p_fields?.training_type).toBe("chest");
    expect(capture.p_fields?.leg_flag).toBe(false);
  });
});

// ─── skipRevalidate オプション ────────────────────────────────────────────────

const mockRevalidatePath = revalidatePath as jest.MockedFunction<typeof revalidatePath>;

describe("saveDailyLog — skipRevalidate オプション", () => {
  beforeEach(() => {
    mockRevalidatePath.mockClear();
  });

  it("オプションなし: 保存成功後に revalidatePath が呼ばれる", async () => {
    makeRpcMock(); // RPC 成功
    await saveDailyLog({ log_date: "2026-03-10", weight: 70.0 });
    expect(mockRevalidatePath).toHaveBeenCalled();
  });

  it("skipRevalidate: false: 保存成功後に revalidatePath が呼ばれる", async () => {
    makeRpcMock();
    await saveDailyLog({ log_date: "2026-03-10", weight: 70.0 }, { skipRevalidate: false });
    expect(mockRevalidatePath).toHaveBeenCalled();
  });

  it("skipRevalidate: true: 保存成功後に revalidatePath が呼ばれない", async () => {
    makeRpcMock();
    await saveDailyLog({ log_date: "2026-03-10", weight: 70.0 }, { skipRevalidate: true });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("skipRevalidate: true で RPC エラー: revalidatePath が呼ばれない", async () => {
    makeRpcMock({ message: "some error" });
    const result = await saveDailyLog(
      { log_date: "2026-03-10", weight: 70.0 },
      { skipRevalidate: true }
    );
    expect(result.ok).toBe(false);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});
describe("食事の日合計に一度だけ追記", () => {
  const nutritionOperation = { mode: "append", requestId: "ed141e2a-847b-43fe-9192-3d5ba91eb45b",
    expectedRevision: "92400000-0000-0000-0000-000000000001" } as const;
  const meal = { log_date: "2026-04-01", calories: 350, protein: 20, fat: 0, carbs: 54, note: "昼", nutritionOperation };
  const rpc = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreateClient.mockResolvedValue({ rpc } as unknown as Awaited<ReturnType<typeof createClient>>);
  });

  it("今回分と識別情報を分け、再送済みも再取得する", async () => {
    rpc.mockResolvedValueOnce({ data: "applied" }).mockResolvedValueOnce({ data: "already_applied" });
    expect(await saveDailyLog(meal)).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("save_daily_nutrition_once", {
      p_log_date: meal.log_date, p_fields: { calories: 350, protein: 20, fat: 0, carbs: 54, note: "昼" },
      p_mode: "append", p_request_id: nutritionOperation.requestId, p_expected_revision: nutritionOperation.expectedRevision,
    });
    expect(await saveDailyLog(meal)).toEqual({ ok: true, alreadyApplied: true });
    expect(revalidatePath).toHaveBeenCalledWith("/macro");
  });

  it.each(["replace", "append"] as const)("正の微量とゼロを丸めず送信する（%s）", async mode => {
    rpc.mockResolvedValueOnce({ data: "applied" });
    const nutrition = { calories: 0.0002, protein: 0.4, fat: 0, carbs: 0.123456 };
    expect(await saveDailyLog({ ...meal, ...nutrition, nutritionOperation: { ...nutritionOperation, mode } })).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("save_daily_nutrition_once", expect.objectContaining({
      p_mode: mode, p_fields: { ...nutrition, note: "昼" },
    }));
  });

  it("競合、保存結果不明、検証エラーを区別する", async () => {
    rpc.mockResolvedValueOnce({ error: { message: "nutrition_conflict" }, status: 400 })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ error: { message: "nutrition_overflow" }, status: 400 });
    for (const reason of ["conflict", "unknown", "invalid"]) {
      expect(await saveDailyLog(meal)).toMatchObject({ ok: false, reason });
    }
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([{ calories: 0 }, { calories: null }, { fat: -1 }, { protein: null }, { carbs: NaN },
    { nutritionOperation: { ...nutritionOperation, requestId: "error" } }])("不正な追記を拒否する %j", async (input) => {
    expect(await saveDailyLog({ ...meal, ...input })).toMatchObject({ ok: false, reason: "invalid" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
