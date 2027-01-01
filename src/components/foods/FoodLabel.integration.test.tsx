/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { insertFood, updateFood } from "@/app/actions/foods";
import { RECIPE_FOOD } from "@/test/recipeFixtures";
import { FoodTable } from "./FoodTable";

jest.mock("@/app/actions/foods", () => ({ insertFood: jest.fn(), updateFood: jest.fn() }));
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
