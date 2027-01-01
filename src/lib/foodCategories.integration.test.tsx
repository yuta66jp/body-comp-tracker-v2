import { render } from "@testing-library/react";
import { Amphora, Bean, Beef, Carrot, CupSoda, Fish, Grape, Milk, Nut, Package, Tag, Wheat } from "lucide-react";
import { categoryFilter, categoryLabel, categoryOptions, foodCategories, foodCategory, FoodCategoryMark } from "./foodCategories";

it("既存7分類と新しい3分類が一覧・登録で同じ順序とアイコンになる", () => {
  const expected = [
    ["Meat (Chicken/Beef)", "肉類", Beef],
    ["Fish (Seafood)", "魚介類", Fish],
    ["Vegetables", "野菜・きのこ・海藻", Carrot],
    ["Fruits", "果物", Grape],
    ["Egg / Dairy", "卵・乳製品", Milk],
    ["Carbs (Rice/Noodle)", "主食", Wheat],
    ["Supplements", "サプリ", CupSoda],
    ["調味料・ふりかけ", "調味料・ふりかけ", Amphora],
    ["ナッツ・種子", "ナッツ・種子", Nut],
    ["豆類・大豆製品", "豆類・大豆製品", Bean],
  ] as const;
  expect(foodCategories).toHaveLength(10);
  const foods = [...expected].reverse().flatMap(([id, label]) => [{ category: label }, { category: id }]);
  expect(categoryOptions(foods)).toEqual(foodCategories);
  expect(categoryOptions([], true)).toEqual([...foodCategories, foodCategory("General")]);
  for (const [id, label, icon] of [...expected, ["General", "その他", Package] as const]) {
    expect(foodCategory(id)).toMatchObject({ label, icon });
    expect(categoryFilter(label)).toBe(categoryFilter(id));
    expect(foodCategory(label).colors).toContain("dark:");
  }
});

it("空値、その他、独自カテゴリ、絞り込みなしを区別して部分一致では分類しない", () => {
  for (const custom of ["卵焼き用", "海の幸", "肉以外", "豆乳", "General2", "未分類", "すべて"]) {
    expect(foodCategory(custom)).toMatchObject({ label: custom, icon: Tag });
  }
  expect(foodCategory(null).label).toBe("未分類");
  expect(foodCategory("  ")).toEqual(foodCategory(undefined));
  const options = categoryOptions([{ category: null }, { category: "未分類" }, { category: "すべて" }, { category: "その他" }]);
  expect(new Set(["", ...options.map(item => categoryFilter(item.id))]).size).toBe(5);
  expect(options.map(categoryLabel)).toEqual(expect.arrayContaining(["未分類", "未分類（独自）", "すべて（独自）", "その他"]));
});

it("マークの色と線画を共通化し、読み上げはラベルに任せる", () => {
  const { container } = render(<FoodCategoryMark category="Vegetables" />);
  expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
  expect(container.firstChild).toHaveClass("size-7", "bg-green-100");
  expect(container.querySelector("svg")).toHaveAttribute("width", "16");
});
