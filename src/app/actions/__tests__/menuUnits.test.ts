jest.mock("@/lib/foodNutrition", () => ({ ...jest.requireActual("@/lib/foodNutrition"), VOLUME_ENABLED: true }));
jest.mock("@/lib/cache/revalidate", () => ({ revalidateAfterFoodMutation: jest.fn() }));
jest.mock("@/lib/supabase/server", () => ({
  requireCurrentUser: async () => ({ id: "owner" }),
  createClient: jest.fn(),
}));

import { insertMenu, updateMenu } from "@/app/actions/foods";
import { createClient } from "@/lib/supabase/server";

it("所有者の食品と単位が一致する時だけ、新規と更新の双方に単位を保存する", async () => {
  const db = {
    from: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    in: jest.fn().mockResolvedValue({ data: [{ name: "飲料", unit: "mL" }, { name: "食品" }] }),
    insert: jest.fn().mockResolvedValue({ error: null }), update: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: { name: "朝" }, error: null }),
  };
  jest.mocked(createClient).mockResolvedValue(db as never);
  const recipe = [{ name: "飲料", amount: 300, unit: "mL" as const }, { name: "食品", amount: 10 }];
  const expected = { name: "朝", recipe: [recipe[0], { ...recipe[1], unit: "g" }] };
  expect(await insertMenu({ name: "朝", recipe })).toEqual({ error: null });
  expect(await updateMenu("朝", { name: "朝", recipe })).toEqual({ error: null });
  expect(db.eq).toHaveBeenCalledWith("user_id", "owner");
  expect(db.insert).toHaveBeenCalledWith({ ...expected, user_id: "owner" });
  expect(db.update).toHaveBeenCalledWith(expected);
  db.in.mockResolvedValue({ data: [{ name: "飲料", unit: "g" }, { name: "食品" }] });
  expect((await updateMenu("朝", { name: "朝", recipe })).error).toContain("単位");
  expect(db.update).toHaveBeenCalledTimes(1);
});
