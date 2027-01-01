/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { saveDailyLog } from "@/app/actions/saveDailyLog";
import { toJstDateStr } from "@/lib/utils/date";
import { RECIPE_FOOD } from "@/test/recipeFixtures";
import { mergeCartFoods, type CartItem } from "./Cart";
import { MealLogger } from "./MealLogger";

jest.mock("@/lib/foodNutrition", () => ({ ...jest.requireActual("@/lib/foodNutrition"), VOLUME_ENABLED: true }));
jest.mock("@/app/actions/saveDailyLog", () => ({ saveDailyLog: jest.fn() }));
const mockFoods = jest.fn();
jest.mock("@/lib/hooks/useFoodList", () => ({ useFoodList: () => mockFoods() }));
jest.mock("@/lib/hooks/useDailyLogs", () => ({
  useDailyLogs: () => ({ data: [{ log_date: toJstDateStr(), weight: 70 }], mutate: jest.fn(), invalidateDate: jest.fn() }),
  useDailyLogByDate: () => ({ data: null }),
}));

const drink = { ...RECIPE_FOOD, name: "試験飲料", unit: "mL" as const, calories: 95 / 2, protein: 2, fat: 1, carbs: 5 };
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const edit = (name: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

beforeEach(() => {
  jest.clearAllMocks();
  mockFoods.mockReturnValue({ data: [drink, RECIPE_FOOD] });
  jest.mocked(saveDailyLog).mockResolvedValue({ ok: true });
});

it.each([true, false])("検索・小数編集・不正量・削除と再追加で食品の単位を維持する (sidebar=%s)", sidebar => {
  render(<MealLogger sidebar={sidebar} foodEntry />);
  edit("食品名で検索", "飲料");
  expect(screen.getByText(/100mL/)).toBeVisible();
  click("試験飲料を追加");
  const label = "試験飲料の数量 (mL)";
  expect(screen.getByLabelText(label)).toHaveValue(100);
  edit(label, "300.5");
  expect(screen.getByLabelText(label)).toHaveValue(300.5);
  click("削除");
  click("試験飲料を追加");
  edit("食品名で検索", "");
  click("鶏むね肉を追加");
  for (const value of ["", "0", "10000"]) {
    edit(label, value);
    expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  }
  edit(label, "300");
  expect(screen.getByLabelText("鶏むね肉の数量 (g)")).toHaveValue(100);
  expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
});

it("同一単位の数量だけを足し、単位・栄養値の変更時はセットを一部だけ追加しない", () => {
  const item = { kind: "regular" as const, food: drink, grams: 100 };
  const current: CartItem[] = [{ ...item, grams: 200 }];
  const merged = mergeCartFoods(current, [item]).items?.[0];
  expect(merged).toMatchObject({ grams: 300 });
  if (merged?.kind !== "regular") throw Error("単品のまま合算されていません");
  expect(merged.grams * merged.food.calories! / 100).toBe(142.5);
  for (const food of [{ ...drink, unit: undefined }, { ...drink, calories: 60 }]) {
    const result = mergeCartFoods(current, [{ ...item, food: RECIPE_FOOD }, { ...item, food }]);
    expect(result.error).toContain("選び直してください");
    expect(result.items).toBeUndefined();
    expect(current).toEqual([{ ...item, grams: 200 }]);
  }
});

it("再取得後に同名別単位を追加しようとしても元の数量と単位を保つ", () => {
  const view = render(<MealLogger sidebar foodEntry />);
  click("試験飲料を追加");
  edit("試験飲料の数量 (mL)", "300");
  click("食品を追加");
  mockFoods.mockReturnValue({ data: [{ ...drink, unit: "g" }] });
  view.rerender(<MealLogger sidebar foodEntry />);
  fireEvent.click(screen.getByRole("button", { name: /^食品を追加/ }));
  click("試験飲料を追加");
  expect(screen.getByText(/カートから外して選び直してください/)).toBeVisible();
  expect(screen.getByLabelText("試験飲料の数量 (mL)")).toHaveValue(300);
  expect(screen.getByRole("button", { name: "試験飲料を追加" })).toBeEnabled();
});

it("一時食品の数量・単位を表示しても今回分を二重換算しない", async () => {
  render(<MealLogger sidebar foodEntry />);
  fireEvent.click(screen.getByRole("tab", { name: "一時" }));
  edit(/^食品名/, "飲料B");
  edit("数量（任意・表示のみ）", "300.5");
  edit("一時食品の単位", "mL");
  edit("カロリー (kcal)", "100");
  edit("たんぱく質 (g)", "4");
  edit("脂質 (g)", "3");
  edit("炭水化物 (g)", "14");
  click("一時食品として追加");
  expect(screen.getByText(/300.5mL/)).toBeVisible();
  click("保存");
  await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
    calories: 100, protein: 4, fat: 3, carbs: 14,
  })));
});
