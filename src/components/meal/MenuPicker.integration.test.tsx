/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { foodCategories } from "@/lib/foodCategories";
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

it("マスタだけ単位が変わった場合は対象と修正方法を示して一括追加を止める", () => {
  mockFoods.mockReturnValue({ data: [rice, { ...fish, unit: "mL" }] });
  const { onAddSet } = open();
  expect(screen.getByText(/単位が一致しません：魚/)).toBeVisible();
  expect(screen.getByText(/食品DBでセットの材料と分量を修正/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "まとめて追加" }));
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

it("旧形式のgと明示したmLを混在でき、未知・異単位の同名材料を含むセットは全行保留する", () => {
  const base = { id: "1", category: null, protein: 1, fat: 0, carbs: 0, created_at: null };
  const drink = { ...base, name: "飲料", calories: 50, unit: "mL" as const };
  const solid = { ...base, name: "食品", calories: 30 };
  const foods = new Map([[drink.name, drink], [solid.name, solid]]);
  const legacy = { name: solid.name, amount: 100 };
  const liquid = { name: drink.name, amount: 150, unit: "mL" as const };
  expect(resolveMenu([legacy, liquid, liquid], foods)).toMatchObject({
    items: [{ food: solid, grams: 100 }, { food: drink, grams: 300 }],
    totals: { calories: 180 },
  });
  for (const unit of ["L", "g", undefined, null]) {
    const result = resolveMenu([legacy, liquid, { ...liquid, unit: unit as "g" }], foods);
    expect(result).toMatchObject({ items: [], totals: null, mismatched: [drink.name] });
  }
});

it("同名の分量は丸める前に合算し、0 kcalの食品は欠落として扱わない", () => {
  const base = { id: "1", category: null, protein: 1, fat: 0, carbs: 0, created_at: null };
  const map = new Map([
    ["A", { ...base, name: "A", calories: 33 }],
    ["B", { ...base, name: "B", calories: 0 }],
  ]);
  const result = resolveMenu([{ name: "A", amount: 1.1 }, { name: "A", amount: 1.1 }, { name: "B", amount: 100 }], map);
  expect(result.items).toHaveLength(2);
  expect(result.totals).toEqual({ calories: 0.726, protein: 1.022, fat: 0, carbs: 0 });
  expect(resolveMenu([{ name: "B", amount: 10 }], map).totals?.calories).toBe(0);
  expect(resolveMenu([], map).totals).toBeNull();
});

it("食事の単品で10分類と旧名称、未分類、同名の独自分類、複数語の組み合わせを絞り込める", () => {
  const categories = [...foodCategories.map(cat => cat.id), "主食", "すべて", null];
  mockFoods.mockReturnValue({ data: categories.map((category, i) => ({ ...rice, category, name: "ご飯 A" + i })) });
  render(<FoodPicker cartItems={[]} onAdd={jest.fn()} onAddSet={jest.fn()} tempForm={null} onAddRecipe={jest.fn()} />);
  function select(name: string) {
    const button = screen.getByRole("button", { name });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    return button;
  }
  for (const [i, category] of foodCategories.entries()) {
    expect(select(category.label).querySelector("svg")).toBeInTheDocument();
    expect(screen.getByLabelText("ご飯 A" + i + "を追加")).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(category.label === "主食" ? 2 : 1);
  }
  select("すべて（独自）");
  expect(screen.getByLabelText("ご飯 A11を追加")).toBeVisible();
  select("未分類");
  expect(screen.getByLabelText("ご飯 A12を追加")).toBeVisible();
  fireEvent.change(screen.getByLabelText("食品名で検索"), { target: { value: "ａ５　ゴ飯" } });
  fireEvent.click(screen.getByRole("button", { name: "条件を解除" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(categories.length);
  select("主食");
  fireEvent.change(screen.getByLabelText("食品名で検索"), { target: { value: "ａ５　ゴ飯" } });
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByLabelText("ご飯 A5を追加")).toBeVisible();
});
