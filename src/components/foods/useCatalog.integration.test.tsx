/** @jest-environment jsdom */
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { matchesName, useCatalog } from "./useCatalog";
import { RECIPE_FOOD } from "@/test/recipeFixtures";
import { updateFood } from "@/app/actions/foods";
import { FoodTable } from "./FoodTable";

jest.mock("@/app/actions/foods", () => ({ updateFood: jest.fn() }));

const foods = Array.from({ length: 21 }, (_, i) => ({
  ...RECIPE_FOOD, name: "ホエイ A" + (i + 1), category: i === 20 ? "粉末" : null, protein: i + 1, fat: 21 - i,
}));

it("入力表記は変えずに空白区切りの全語で検索する", () => {
  expect(matchesName("ホエイ Apple", "　ﾎｴｲ　")).toBe(true);
  expect(matchesName("ホエイ Apple", "ａｐ ほえい")).toBe(true);
  expect(matchesName("ホエイ Apple", "ぶどう ほえい")).toBe(false);
});

it.each([true, false])("絞り込みとソートの後でページ分割し、件数の減少で戻る (PC=%s)", wide => {
  const saved = window.matchMedia;
  window.matchMedia = jest.fn().mockReturnValue({ matches: wide, addEventListener: jest.fn(), removeEventListener: jest.fn() });
  try {
    const { result, rerender } = renderHook(items => useCatalog(items, "単品", item => item), { initialProps: foods });
    const names = () => result.current.visible.map(item => item.name);
    const size = wide ? 15 : 7;
    const next = () => {
      const ui = render(<>{result.current.pager}</>);
      fireEvent.click(screen.getByRole("button", { name: "次へ" }));
      ui.unmount();
    };
    expect(names()).toHaveLength(size);
    next();
    expect(names()).toHaveLength(wide ? 6 : 7);
    if (!wide) next();
    expect(names().at(-1)).toBe("ホエイ A21");
    act(() => result.current.sort("protein"));
    expect(names()[0]).toBe("ホエイ A21");
    act(() => result.current.sort("fat", "asc"));
    expect(names()[0]).toBe("ホエイ A21");
    next();
    rerender(foods.slice(0, size));
    expect(names()).toHaveLength(size);
  } finally {
    window.matchMedia = saved;
  }
});

it("値がない行は昇降とも末尾、同値なら名前順", () => {
  const { result } = renderHook(() => useCatalog(foods.slice(0, 3).reverse(), "セット", item => item.protein === 1 ? null : RECIPE_FOOD));
  for (const dir of ["asc", "desc"] as const) {
    act(() => result.current.sort("protein", dir));
    expect(result.current.visible.map(item => item.protein)).toEqual([2, 3, 1]);
  }
});

it("絞り込みから0件の新規登録へ名前を引き継ぐ", () => {
  render(<FoodTable initialFoods={foods} />);
  fireEvent.change(screen.getByLabelText("カテゴリで絞り込み"), { target: { value: ":粉末" } });
  expect(screen.getByText("1〜1件 / 1件")).toBeVisible();
  fireEvent.change(screen.getByLabelText("単品名で検索"), { target: { value: "　新しい食品 " } });
  fireEvent.click(screen.getByText("この名前で登録"));
  expect(screen.getByLabelText("食品名")).toBeVisible();
});

it("カテゴリ最後の1件が消えるとその条件だけを解除する", () => {
  const { result, rerender } = renderHook(items => useCatalog(items, "単品", item => item), { initialProps: foods });
  const ui = render(result.current.controls());
  fireEvent.change(screen.getByLabelText("カテゴリで絞り込み"), { target: { value: ":粉末" } });
  fireEvent.change(screen.getByLabelText("単品名で検索"), { target: { value: "A2" } });
  expect(result.current.visible).toHaveLength(1);
  rerender(foods.slice(0, 20));
  ui.rerender(result.current.controls());
  expect(screen.getByLabelText("カテゴリで絞り込み")).toHaveValue("");
  expect(result.current.visible.map(item => item.name)).toEqual(["ホエイ A2", "ホエイ A20"]);
});

const categories = ["Vegetables", "野菜・きのこ・海藻", "すべて", null, "__NEW__"].map((category, i) => ({
  ...RECIPE_FOOD, name: "食品" + i, category,
}));

it.each([true, false])("旧名と標準名の単品を同一の条件で絞り、詳細から一覧に戻れる (PC=%s)", wide => {
  const saved = window.matchMedia;
  window.matchMedia = jest.fn().mockReturnValue({ matches: wide, addEventListener: jest.fn(), removeEventListener: jest.fn() });
  try {
    render(<FoodTable initialFoods={categories} />);
    const filter = screen.getByLabelText("カテゴリで絞り込み");
    expect(within(filter).getByRole("option", { name: "野菜・きのこ・海藻" })).toHaveValue(":Vegetables");
    expect(within(filter).getByRole("option", { name: "すべて（独自）" })).toHaveValue(":すべて");
    fireEvent.change(filter, { target: { value: ":Vegetables" } });
    expect(screen.getByText("1〜2件 / 2件")).toBeVisible();
    const list = screen.getByRole(wide ? "table" : "list");
    expect(list.querySelectorAll("svg.lucide-carrot")).toHaveLength(2);
    expect(within(list).queryAllByText("野菜・きのこ・海藻")).toHaveLength(wide ? 2 : 0);
    fireEvent.click(screen.getByLabelText("食品0の詳細"));
    expect(screen.getByRole("dialog")).toHaveTextContent("野菜・きのこ・海藻");
    fireEvent.click(screen.getByText("閉じる"));
    expect(filter).toHaveValue(":Vegetables");
    fireEvent.click(screen.getByText("条件を解除"));
    expect(screen.getByText("1〜5件 / 5件")).toBeVisible();
  } finally {
    window.matchMedia = saved;
  }
});

it("既存のカテゴリ値を保持し、未使用の標準分類や新規入力と同名の独自分類も選べる", async () => {
  (updateFood as jest.Mock).mockResolvedValueOnce({ error: null });
  render(<FoodTable initialFoods={categories} />);
  fireEvent.click(screen.getByLabelText("食品0の操作"));
  fireEvent.click(screen.getByLabelText("食品0を編集"));
  const select = screen.getByLabelText("カテゴリ");
  expect(select).toHaveValue("野菜・きのこ・海藻");
  expect(within(select).getByRole("option", { name: "ナッツ・種子" })).toBeInTheDocument();
  expect(within(select).getByRole("option", { name: "＋ 新規カテゴリ..." })).not.toHaveValue("__NEW__");
  fireEvent.click(screen.getByText("保存"));
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith("食品0", expect.objectContaining({ category: "Vegetables" }), categories[0]);
});
