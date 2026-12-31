jest.mock("@/lib/cache/revalidate", () => ({
  revalidateAfterFoodMutation: jest.fn(),
}));

jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(),
  requireCurrentUser: jest.fn(async () => ({ id: "test-user-id", email: "owner@example.com" })),
}));

import { deleteFood, deleteMenu, insertFood, insertMenu, updateMenu } from "@/app/actions/foods";
import { revalidateAfterFoodMutation } from "@/lib/cache/revalidate";
import { createClient, requireCurrentUser } from "@/lib/supabase/server";

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockRequireCurrentUser = requireCurrentUser as jest.MockedFunction<typeof requireCurrentUser>;
const mockRevalidateAfterFoodMutation =
  revalidateAfterFoodMutation as jest.MockedFunction<typeof revalidateAfterFoodMutation>;

function mockSupabaseAction(error: { message: string } | null = null) {
  const terminal = Promise.resolve({ error });
  let eqCount = 0;
  type MockSupabaseBuilder = {
    eq: jest.Mock<MockSupabaseBuilder | typeof terminal, []>;
    insert: jest.Mock<typeof terminal, []>;
    update: jest.Mock<MockSupabaseBuilder, []>;
    delete: jest.Mock<MockSupabaseBuilder, []>;
  };
  const builder: MockSupabaseBuilder = {
    eq: jest.fn(() => {
      eqCount += 1;
      return eqCount >= 2 ? terminal : builder;
    }),
    insert: jest.fn(() => terminal),
    update: jest.fn(() => builder),
    delete: jest.fn(() => builder),
  };
  mockCreateClient.mockResolvedValue({
    from: jest.fn(() => ({ ...builder, select: () => ({ eq: () => ({ in: () => ({ data: [{ name: "食品" }] }) }) }) })),
  } as never);
  return builder;
}

const actions = [
  ["insertFood", () => insertFood({ name: "鶏むね", calories: 100, protein: 20, fat: 1, carbs: 0 })],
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

  it.each([1, 1.5, 9999])("範囲内の %s gをそのまま保存する", async amount => {
    const db = mockSupabaseAction();
    const recipe = [{ name: "食品", amount }];
    expect((await insertMenu({ name: "朝食", recipe })).error).toBeNull();
    expect(db.insert).toHaveBeenCalledWith(expect.objectContaining({ recipe }));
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
