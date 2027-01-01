/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { resolveMenu } from "./resolveMenu";
import { FoodPicker } from "./FoodPicker";

const rice = { name: "ご飯", calories: 160 };
const fish = { name: "魚", calories: 100 };
const mockFoods = jest.fn();
jest.mock("@/lib/hooks/useFoodList", () => ({ useFoodList: () => mockFoods() }));
jest.mock("@/lib/hooks/useMenuList", () => ({
  useMenuList: () => ({ data: [{
    name: "定食", recipe: [{ name: "ご飯", amount: 150 }, { name: "魚", amount: 50.5 }],
  }] }),
}));

function open() {
  const onAddSet = jest.fn();
  const ui = <FoodPicker cartItems={[]} onAdd={jest.fn()} onAddSet={onAddSet} tempForm={null} onAddRecipe={jest.fn()} />;
  render(ui);
  fireEvent.click(screen.getByRole("tab", { name: "セット" }));
  return { onAddSet };
}

it.each([
  { data: [rice], missing: "魚" },
  { data: [], missing: "ご飯、魚" },
])("参照できない食品 $missing を表示し、一部だけ追加しない", ({ data, missing }) => {
  mockFoods.mockReturnValue({ data });
  const { onAddSet } = open();
  expect(screen.getByText(`追加できません。見つからない食品：${missing}`)).toBeVisible();
  expect(screen.queryByText(/計 .* kcal/)).toBeNull();
  const add = screen.getByRole("button", { name: "まとめて追加" });
  expect(add).toBeDisabled();
  fireEvent.click(add);
  expect(onAddSet).not.toHaveBeenCalled();
});

it("全品が揃った場合は表示に使った食品と分量を追加する", () => {
  mockFoods.mockReturnValue({ data: [rice, fish] });
  const { onAddSet } = open();
  expect(screen.getByText("2 品 | 計 291 kcal")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "まとめて追加" }));
  expect(onAddSet).toHaveBeenCalledWith([
    { kind: "regular", food: rice, grams: 150 },
    { kind: "regular", food: fish, grams: 50.5 },
  ]);
});

it.each([
  { result: { isValidating: true, data: [rice, fish] }, message: /食品一覧を読み込み中/ },
  { result: { isLoading: true }, message: /食品一覧を読み込み中/ },
  { result: { error: new Error(), data: [rice] }, message: /食品一覧を取得できません/ },
])("取得中と失敗を食品不足にしない $message", ({ result, message }) => {
  mockFoods.mockReturnValue(result);
  open();
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.queryByText(/見つからない食品/)).toBeNull();
  expect(screen.queryByText("まとめて追加")).toBeNull();
});

it("同名の分量は丸める前に合算し、0 kcalの食品は欠落として扱わない", () => {
  const base = { id: "1", category: null, protein: 1, fat: 0, carbs: 0, created_at: null };
  const map = new Map([
    ["A", { ...base, name: "A", calories: 33 }],
    ["B", { ...base, name: "B", calories: 0 }],
  ]);
  const result = resolveMenu([{ name: "A", amount: 1.1 }, { name: "A", amount: 1.1 }, { name: "B", amount: 100 }], map);
  expect(result.items).toHaveLength(2);
  expect(result.totals).toEqual({ calories: 1, protein: 1, fat: 0, carbs: 0 });
  expect(resolveMenu([{ name: "B", amount: 10 }], map).totals?.calories).toBe(0);
  expect(resolveMenu([], map).totals).toBeNull();
});
