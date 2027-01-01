/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { insertFood, updateFood, deleteFood } from "@/app/actions/foods";
import { RECIPE_FOOD } from "@/test/recipeFixtures";
import { FoodTable } from "./FoodTable";

jest.mock("@/app/actions/foods", () => ({ insertFood: jest.fn(), updateFood: jest.fn(), deleteFood: jest.fn() }));
jest.mock("@/lib/foodNutrition", () => ({ ...jest.requireActual("@/lib/foodNutrition"), VOLUME_ENABLED: true }));

const label = { amount: 200, unit: "mL", calories: 95, protein: 7.2, fat: 2.9, carbs: 9.9 } as const;
const milk = {
  ...RECIPE_FOOD, name: "低脂肪乳", category: null, unit: "mL", calories: 47.5, protein: 3.6, fat: 1.45, carbs: 4.95,
  nutrition_source: { kind: "package", label },
} as const;
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const edit = () => { click("低脂肪乳の操作"); click("低脂肪乳を編集"); };
const toggle = () => fireEvent.click(screen.getByText("出典・補足情報（任意）"));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(updateFood).mockResolvedValue({ error: null });
  jest.mocked(insertFood).mockResolvedValue({ error: null });
});

it("200mLの表示を保存して再編集しても二重換算せず、登録済みの単位を固定する", async () => {
  render(<FoodTable initialFoods={[]} />);
  click("単品を登録");
  expect(screen.getByLabelText("基準単位")).toHaveValue("g");
  fill("食品名", milk.name);
  fill("基準単位", "mL");
  click("1包装あたり");
  fill("kcal", "95");
  fill("P (g)", "7.2");
  fill("F (g)", "2.9");
  fill("C (g)", "9.9");
  for (const value of ["", "0", "-1"]) {
    fill("1包装の内容量 (mL)", value);
    click("保存");
    expect(screen.getByLabelText("1包装の内容量 (mL)")).toHaveFocus();
    expect(insertFood).not.toHaveBeenCalled();
  }
  fill("1包装の内容量 (mL)", "200");
  toggle();
  fill("出典の種類", "package");
  expect(screen.getByText("100mL換算・保存する値")).toBeVisible();
  expect(screen.getByText("47.5 kcal ・ P 3.6g F 1.45g C 4.95g")).toBeVisible();
  click("保存");
  await screen.findByText("✓ 保存しました");
  const payload = {
    name: milk.name, category: null, unit: "mL", calories: 47.5, protein: 3.6, fat: 1.45, carbs: 4.95,
    nutrition_source: milk.nutrition_source,
  };
  expect(insertFood).toHaveBeenCalledWith(payload);
  edit();
  expect(screen.getByLabelText("基準単位")).toBeDisabled();
  expect(screen.getByLabelText("1包装の内容量 (mL)")).toHaveValue(200);
  expect(screen.getByLabelText("kcal")).toHaveValue(95);
  expect(screen.getByLabelText("F (g)")).toHaveValue(2.9);
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith(milk.name, payload, payload);
});

it.each([true, false])("全行と詳細で基準量を区別し、元表示と換算後の値を併記する (PC=%s)", wide => {
  const saved = window.matchMedia;
  window.matchMedia = jest.fn().mockReturnValue({ matches: wide, addEventListener: jest.fn(), removeEventListener: jest.fn() });
  try {
    render(<FoodTable initialFoods={[RECIPE_FOOD, milk]} />);
    for (const [name, basis] of [[RECIPE_FOOD.name, "100g"], [milk.name, "100mL"]] as const) {
      expect(screen.getByLabelText(name + "の詳細").closest(wide ? "tr" : "li")).toHaveTextContent(basis);
    }
    click("低脂肪乳の詳細");
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("100mLあたり");
    expect(dialog).toHaveTextContent("47.5 kcal");
    expect(dialog).toHaveTextContent("元の栄養表示（200mLあたり）");
    expect(dialog).toHaveTextContent("95 kcal");
  } finally {
    window.matchMedia = saved;
  }
});

it("出典の解除は元の表示を残し、分類の変更では丸め差を更新しない", async () => {
  const rounded = { ...milk, fat: 1.4500000000000002 };
  render(<FoodTable initialFoods={[rounded]} />);
  edit();
  toggle();
  click("出典を解除");
  fill("カテゴリ", "卵・乳製品");
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith(milk.name, expect.objectContaining({
    category: "卵・乳製品", unit: "mL", fat: rounded.fat, nutrition_source: { kind: "unset", label },
  }), rounded);
});

it("表示量の修正を再換算し、出典を再確認するまで保存しない", async () => {
  render(<FoodTable initialFoods={[milk]} />);
  edit();
  fill("1包装の内容量 (mL)", "250");
  click("保存");
  expect(updateFood).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith(milk.name, expect.objectContaining({
    calories: 38, nutrition_source: { kind: "package", label: { ...label, amount: 250 } },
  }), milk);
});

it("複製中の単位切り替えは確認後に入力値をクリアし、元の食品を変更しない", () => {
  render(<FoodTable initialFoods={[milk]} />);
  click("低脂肪乳の操作");
  click("低脂肪乳を複製");
  fill("基準単位", "g");
  const confirm = screen.getByRole("dialog", { name: "栄養表示の基準を変更" });
  fireEvent.click(within(confirm).getByRole("button", { name: "キャンセル" }));
  expect(screen.getByLabelText("基準単位")).toHaveValue("mL");
  expect(screen.getByLabelText("kcal")).toHaveValue(95);
  fill("基準単位", "g");
  click("切り替える");
  expect(screen.getByLabelText("基準単位")).toHaveValue("g");
  expect(screen.getByLabelText("1包装の内容量 (g)")).toHaveValue(null);
  expect(screen.getByLabelText("kcal")).toHaveValue(null);
  expect(updateFood).not.toHaveBeenCalled();
});

const custom = { ...RECIPE_FOOD, name: "食品A", category: "独自,分類" };
const labeled = {
  ...milk, category: "飲料", fat: 1.4500000000000002,
  nutrition_source: { ...milk.nutrition_source, name: "商品表示", checkedAt: "2026-01-20" },
};

it("出典付きの複製では名称や分量に応じて再確認し、元の単位・表示量・栄養値と確認日を維持する", async () => {
  render(<FoodTable initialFoods={[labeled]} />);
  click("低脂肪乳の操作");
  click("低脂肪乳を複製");
  click("保存");
  expect(insertFood).not.toHaveBeenCalled();
  const review = screen.getByRole("checkbox", { name: /複製先/ });
  expect(review).toHaveFocus();
  fireEvent.click(review);
  fill("1包装の内容量 (mL)", "300");
  expect(review).not.toBeChecked();
  fireEvent.click(review);
  fill("食品名", "低脂肪乳B");
  expect(review).not.toBeChecked();
  fill("1包装の内容量 (mL)", "200");
  fireEvent.click(review);
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(insertFood).toHaveBeenCalledWith({
    name: "低脂肪乳B", unit: "mL", calories: 47.5, protein: 3.6, fat: labeled.fat, carbs: 4.95, category: "飲料",
    nutrition_source: labeled.nutrition_source,
  });
  expect(updateFood).not.toHaveBeenCalled();
});

it("出典がない旧形式の複製は再確認を求めず、独自分類と栄養値を保持する", async () => {
  render(<FoodTable initialFoods={[custom]} />);
  click("食品Aの操作");
  click("食品Aを複製");
  expect(screen.queryByRole("checkbox")).toBeNull();
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(insertFood).toHaveBeenCalledWith({
    name: "食品A（コピー）", calories: 113, protein: 23.3, fat: 1.9, carbs: 0,
    category: "独自,分類", unit: "g", nutrition_source: null,
  });
});

it.each([
  { food: custom, unit: "g", source: null },
  { food: labeled, unit: "mL", source: labeled.nutrition_source },
])("削除を取り消すときに$unitの基準量・分類・出典を含む全項目を復元する", async ({ food, unit, source }) => {
  jest.mocked(deleteFood).mockResolvedValueOnce({ error: null });
  render(<FoodTable initialFoods={[food]} />);
  click(food.name + "の操作");
  click(food.name + "を削除");
  click("削除");
  fireEvent.click(await screen.findByText("元に戻す"));
  expect(await screen.findByLabelText(food.name + "の詳細")).toBeVisible();
  const { name, calories, protein, fat, carbs, category } = food;
  expect(insertFood).toHaveBeenCalledWith({ name, calories, protein, fat, carbs, category, unit, nutrition_source: source });
  click(food.name + "の詳細");
  expect(screen.getByRole("dialog")).toHaveTextContent("100" + unit + "あたり");
  if (source) expect(screen.getByRole("dialog")).toHaveTextContent("商品表示");
});
