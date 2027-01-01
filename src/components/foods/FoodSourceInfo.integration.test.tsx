/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { insertFood, updateFood } from "@/app/actions/foods";
import { RECIPE_FOOD } from "@/test/recipeFixtures";
import { FoodTable } from "./FoodTable";
import { FoodSourceDetail } from "./FoodSourceInfo";

jest.mock("@/app/actions/foods", () => ({ insertFood: jest.fn(), updateFood: jest.fn() }));

const source = {
  kind: "mext", name: "文科省 食品成分表", edition: "八訂", foodNumber: "06264", checkedAt: "2026-01-20",
  url: "https://example.org/source", note: "生の可食部",
} as const;
const food = { ...RECIPE_FOOD, nutrition_source: source };
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const toggle = () => fireEvent.click(screen.getByText("出典・補足情報（任意）"));
const edit = () => { click(food.name + "の操作"); click(food.name + "を編集"); };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(updateFood).mockResolvedValue({ error: null });
  jest.mocked(insertFood).mockResolvedValue({ error: null });
});

it("初期表示を閉じ、先頭ゼロと確認日を含む出典を検証・修正して保存し、詳細で参照する", async () => {
  render(<FoodTable initialFoods={[]} />);
  click("単品を登録");
  expect(screen.getByText("出典・補足情報（任意）").parentElement).not.toHaveAttribute("open");
  fill("食品名", "野菜A");
  for (const field of ["kcal", "P (g)", "F (g)", "C (g)"]) fill(field, "1");
  toggle();
  fill("出典の種類", "mext");
  fill("出典名", source.name);
  fill("版・規格", source.edition);
  fill("食品番号（5桁）", "6264");
  fill("参照URL", "javascript:bad");
  fill("確認日", source.checkedAt);
  fill("補足", source.note);
  toggle();
  click("保存");
  expect(screen.getByLabelText("食品番号（5桁）")).toHaveFocus();
  fill("食品番号（5桁）", "06264");
  click("保存");
  expect(screen.getByLabelText("参照URL")).toHaveFocus();
  expect(insertFood).not.toHaveBeenCalled();
  fill("参照URL", source.url);
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(insertFood).toHaveBeenCalledWith(expect.objectContaining({ nutrition_source: source }));
  expect(screen.queryByText(source.name)).toBeNull();
  click("野菜Aの詳細");
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("食品番号 06264");
  expect(dialog).toHaveTextContent("確認日 2026-01-20");
  expect(screen.getByRole("link")).toHaveAttribute("href", source.url);
});

it("分類だけの変更は元の出典と確認日をそのまま渡す", async () => {
  render(<FoodTable initialFoods={[food]} />);
  edit();
  fill("カテゴリ", "肉類");
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith(food.name, expect.objectContaining({ category: "肉類", nutrition_source: source }), food);
});

it("栄養値変更後は更新した出典を再確認し、さらに数値を変えた場合は再度確認する", async () => {
  render(<FoodTable initialFoods={[food]} />);
  edit();
  fill("kcal", "130");
  click("保存");
  const checkbox = screen.getByRole("checkbox", { name: "変更後の栄養値の出典を確認しました" });
  expect(checkbox).toHaveFocus();
  expect(updateFood).not.toHaveBeenCalled();
  toggle();
  fill("補足", "訂正済み");
  fireEvent.click(checkbox);
  fill("kcal", "125");
  expect(checkbox).not.toBeChecked();
  fireEvent.click(checkbox);
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith(food.name, expect.objectContaining({
    calories: 125, nutrition_source: { ...source, note: "訂正済み" },
  }), food);
});

it("出典変更の破棄で元の表示を保持し、複製で出典を外しても元の食品の情報は変わらない", async () => {
  render(<FoodTable initialFoods={[food]} />);
  edit();
  toggle();
  click("出典を解除");
  click("キャンセル");
  click("破棄して閉じる");
  expect(updateFood).not.toHaveBeenCalled();
  click(food.name + "の操作");
  click(food.name + "を複製");
  toggle();
  expect(screen.getByLabelText("食品番号（5桁）")).toHaveValue("06264");
  click("出典を解除");
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(insertFood).toHaveBeenCalledWith(expect.objectContaining({ name: food.name + "（コピー）", nutrition_source: null }));
  edit();
  toggle();
  expect(screen.getByLabelText("食品番号（5桁）")).toHaveValue("06264");
  click("出典を解除");
  fill("kcal", "130");
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith(food.name, expect.objectContaining({ nutrition_source: null }), food);
});

it("推定値に確認日を補わず、元の表示量と栄養値を区別し、不正なURLをリンクにしない", () => {
  render(<FoodSourceDetail source={{ kind: "estimate", url: "javascript:bad",
    label: { unit: "mL", amount: 200, calories: 95, protein: 7.2, fat: 2.9, carbs: 9.9 } }} />);
  expect(screen.getByText(/推定値/)).toBeVisible();
  expect(screen.queryByText(/確認日/)).toBeNull();
  expect(screen.getByText(/元の栄養表示/)).toHaveTextContent("200mLあたり");
  expect(screen.queryByRole("link")).toBeNull();
});
