jest.mock("@/lib/cache/revalidate", () => ({
  revalidateAfterFoodMutation: jest.fn(),
}));

jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(),
  requireCurrentUser: jest.fn(async () => ({ id: "test-user-id", email: "owner@example.com" })),
}));

import { deleteFood, deleteMenu, insertFood, insertMenu, updateMenu, updateFood } from "@/app/actions/foods";
import { revalidateAfterFoodMutation } from "@/lib/cache/revalidate";
import { createClient, requireCurrentUser } from "@/lib/supabase/server";

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockRequireCurrentUser = requireCurrentUser as jest.MockedFunction<typeof requireCurrentUser>;
const mockRevalidateAfterFoodMutation =
  revalidateAfterFoodMutation as jest.MockedFunction<typeof revalidateAfterFoodMutation>;

function mockSupabaseAction(error: { message: string } | null = null) {
  const builder = {
    filter: jest.fn().mockReturnThis(),
    is: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    contains: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue({ data: [], error: null }),
    in: jest.fn().mockResolvedValue({ data: [{ name: "食品" }] }),
    maybeSingle: jest.fn().mockResolvedValue({ data: { name: "鶏むね" }, error }),
    insert: jest.fn().mockResolvedValue({ error }),
    update: jest.fn().mockReturnThis(),
    delete: jest.fn().mockReturnThis(),
    error,
  };
  mockCreateClient.mockResolvedValue({ from: jest.fn(() => builder) } as never);
  return builder;
}

const actions = [
  ["insertFood", () => insertFood({ name: "鶏むね", calories: 100, protein: 20, fat: 1, carbs: 0 })],
  ["updateFood", () => updateFood("鶏むね", { name: "鶏むね", calories: 0, protein: 0, fat: 0, carbs: 0 })],
  ["deleteFood", () => deleteFood("鶏むね")],
  ["insertMenu", () => insertMenu({ name: "朝食", recipe: [{ name: "食品", amount: 100 }] })],
  ["updateMenu", () => updateMenu("朝食", { name: "朝食2", recipe: [{ name: "食品", amount: 100 }] })],
  ["deleteMenu", () => deleteMenu("朝食")],
] as const;

describe("foods/menu actions — auth_required", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireCurrentUser.mockRejectedValue(new Error("auth_required"));
  });

  it.each(actions)("%s はログインし直しメッセージとして返す", async (_name, action) => {
    await expect(action()).resolves.toEqual({
      error: "ログインし直してください",
      reason: "auth_required",
    });
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockRevalidateAfterFoodMutation).not.toHaveBeenCalled();
  });
});

describe("セットの分量をサーバー側でも検証する", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireCurrentUser.mockResolvedValue({ id: "test-user-id" } as never);
  });

  it.each([0, -1, 0.5, 9999.1, NaN, Infinity])("不正な分量 %s ではDBを呼ばない", async amount => {
    const payload = { name: "朝食", recipe: [{ name: "食品", amount }] };
    expect((await insertMenu(payload)).error).toMatch(/1.*9999/);
    expect((await updateMenu("朝食", payload)).error).toMatch(/1.*9999/);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("空または取得できない材料を含むセットを保存しない", async () => {
    const db = mockSupabaseAction();
    for (const recipe of [[], [{ name: "削除済み", amount: 20 }]]) {
      expect((await insertMenu({ name: "朝食", recipe })).error).toBeTruthy();
      expect((await updateMenu("朝食", { name: "朝食", recipe })).error).toBeTruthy();
    }
    expect(db.update).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it.each([undefined, "g", "L", null])("単位 %s の旧・不正な材料をmL食品に結合しない", async unit => {
    const db = mockSupabaseAction();
    db.in.mockResolvedValue({ data: [{ name: "飲料", unit: "mL" }] });
    const payload = { name: "朝食", recipe: [{ name: "飲料", amount: 300, unit: unit as "g" }] };
    expect((await insertMenu(payload)).error).toBeTruthy();
    expect((await updateMenu("朝食", payload)).error).toBeTruthy();
    expect(db.update).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it.each([1, 1.5, 9999])("範囲内の %s gをそのまま保存する", async amount => {
    const db = mockSupabaseAction();
    const recipe = [{ name: "食品", amount }];
    expect((await insertMenu({ name: "朝食", recipe })).error).toBeNull();
    expect(db.insert).toHaveBeenCalledWith(expect.objectContaining({ recipe: [{ name: "食品", amount, unit: "g" }] }));
  });
});

describe("foods/menu actions — revalidate", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireCurrentUser.mockResolvedValue({ id: "test-user-id", email: "owner@example.com" } as never);
  });

  it.each(actions)("%s は成功時に /foods を revalidate する", async (_name, action) => {
    mockSupabaseAction(null);

    await expect(action()).resolves.toEqual({ error: null });

    expect(mockRevalidateAfterFoodMutation).toHaveBeenCalledTimes(1);
  });

  it.each(actions)("%s は DB エラー時に revalidate しない", async (_name, action) => {
    mockSupabaseAction({ message: "db error" });

    await expect(action()).resolves.toEqual({ error: "db error" });

    expect(mockRevalidateAfterFoodMutation).not.toHaveBeenCalled();
  });
});

describe("単品の削除前の照合", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireCurrentUser.mockResolvedValue({ id: "owner" } as never);
  });

  it.each([{ data: [{ name: "朝食" }] }, { data: null, error: { message: "取得失敗" } }])("使用中・照合失敗時は削除しない %o", async result => {
    const db = mockSupabaseAction();
    db.limit.mockResolvedValueOnce(result);
    expect((await deleteFood("A")).error).toMatch(/朝食|確認できません/);
    expect(db.eq).toHaveBeenCalledWith("user_id", "owner");
    expect(db.contains).toHaveBeenCalledWith("recipe", '[{"name":"A"}]');
    expect(db.delete).not.toHaveBeenCalled();
    expect(mockRevalidateAfterFoodMutation).not.toHaveBeenCalled();
  });

  it("本人の対象行がなければ失敗する", async () => {
    const db = mockSupabaseAction();
    db.maybeSingle.mockResolvedValueOnce({ data: null });
    expect((await deleteFood("A")).error).toContain("削除対象");
    expect(db.eq.mock.calls).toEqual([["user_id", "owner"], ["user_id", "owner"], ["name", "A"]]);
    expect(mockRevalidateAfterFoodMutation).not.toHaveBeenCalled();
  });
});

it("削除対象のセットがない場合に成功を返さない", async () => {
  jest.clearAllMocks();
  mockRequireCurrentUser.mockResolvedValue({ id: "owner" } as never);
  const db = mockSupabaseAction();
  db.maybeSingle.mockResolvedValueOnce({ data: null });
  expect((await deleteMenu("朝食")).error).toContain("削除対象");
  expect(mockRevalidateAfterFoodMutation).not.toHaveBeenCalled();
});

describe("単品の更新", () => {
  const values = { name: "A", calories: 120, protein: 10, fat: 0, carbs: 11, category: "乳製品" };
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireCurrentUser.mockResolvedValue({ id: "owner" } as never);
  });
  it("本人の保存名で絞り、栄養値とカテゴリだけを書き込む", async () => {
    const db = mockSupabaseAction();
    expect(await updateFood("A", { ...values, user_id: "other" })).toEqual({ error: null });
    expect(db.update).toHaveBeenCalledWith({ calories: 120, protein: 10, fat: 0, carbs: 11, category: "乳製品" });
    expect(db.eq.mock.calls).toEqual([["user_id", "owner"], ["name", "A"], ["unit", "g"]]);
    expect(db.is).toHaveBeenCalledWith("nutrition_source", null);
  });
  it("出典の明示解除と元の値の競合検査を区別する", async () => {
    const db = mockSupabaseAction();
    const src = { kind: "mext" as const, foodNumber: "06264" };
    await updateFood("A", { ...values, nutrition_source: null }, { ...values, nutrition_source: src });
    expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ nutrition_source: null }));
    expect(db.filter).toHaveBeenCalledWith("nutrition_source", "eq", JSON.stringify(src));
  });
  it("ラベルとの不一致や未対応の単位は保存しない", async () => {
    const label = { unit: "g" as const, amount: 100, calories: 15, protein: 10, fat: 0, carbs: 11 };
    expect((await insertFood({ ...values, nutrition_source: { kind: "package", label } })).error).toBeTruthy();
    expect((await updateFood("A", { ...values, unit: "kg" as "g" })).error).toBeTruthy();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
  it.each([null, -1, NaN, Infinity])("未設定・負・非有限値を拒否 %s", async fat => {
    expect((await updateFood("A", { ...values, fat })).error).toBeTruthy();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
  it("改名と対象なしを拒否し、新規保存しない", async () => {
    const db = mockSupabaseAction();
    expect((await updateFood("B", values)).error).toContain("食品名");
    db.maybeSingle.mockResolvedValueOnce({ data: null });
    expect((await updateFood("A", values)).error).toContain("更新対象");
    expect(db.insert).not.toHaveBeenCalled();
    expect(mockRevalidateAfterFoodMutation).not.toHaveBeenCalled();
  });
});
