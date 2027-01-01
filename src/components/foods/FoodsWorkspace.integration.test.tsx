/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { RECIPE_FOOD, RECIPE_INGREDIENT, TEST_RECIPE } from "@/test/recipeFixtures";
import { saveRecipe } from "@/app/actions/recipes";
import { deleteFood, updateMenu, updateFood, insertFood } from "@/app/actions/foods";
import { FoodsWorkspace } from "./FoodsWorkspace";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("@/app/actions/foods", () => ({ insertFood: jest.fn(), updateFood: jest.fn(), updateMenu: jest.fn(), deleteFood: jest.fn() }));
jest.mock("@/app/actions/recipes", () => ({ saveRecipe: jest.fn(), setRecipeArchived: jest.fn() }));
jest.mock("@/lib/clientData/fetchJson", () => ({ fetchClientData: jest.fn() }));

const props = {
  foods: { kind: "ok", data: [RECIPE_FOOD] },
  menus: { kind: "ok", data: [{ name: "朝のセット", recipe: [{ name: RECIPE_FOOD.name, amount: 100 }] }] },
  recipes: { kind: "ok", data: [TEST_RECIPE] },
} satisfies React.ComponentProps<typeof FoodsWorkspace>;
function view(failed?: keyof typeof props) {
  const data = { ...props, ...(failed && { [failed]: { kind: "error", message: "取得失敗" } }) };
  return <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: false }}>
    <FoodsWorkspace {...data} />
  </SWRConfig>;
}
const tab = (name: string) => screen.getByRole("tab", { name });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("選択した一覧だけを表示し、タブ往復で検索と非表示条件を維持する", () => {
  render(view());
  expect(screen.getByRole("tabpanel", { name: "単品" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "料理を登録" })).toBeNull();
  fireEvent.keyDown(tab("単品"), { key: "ArrowRight" });
  expect(tab("料理")).toHaveFocus();
  fireEvent.change(screen.getByLabelText("料理名で検索"), { target: { value: "照り" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.keyDown(tab("料理"), { key: "End" });
  expect(screen.getByRole("tabpanel", { name: "セット" })).toBeVisible();
  fireEvent.click(tab("料理"));
  expect(screen.getByLabelText("料理名で検索")).toHaveValue("照り");
  expect(screen.getByRole("checkbox")).toBeChecked();
});

it("下書きの破棄を取り消した場合だけ入力を保持する", () => {
  render(view());
  fireEvent.click(tab("料理"));
  click("料理を登録");
  fireEvent.change(screen.getByLabelText("料理名"), { target: { value: "編集中" } });
  fireEvent.click(tab("単品"));
  click("入力を続ける");
  expect(screen.getByLabelText("料理名")).toHaveValue("編集中");
  fireEvent.click(tab("単品"));
  click("破棄して閉じる");
  expect(tab("単品")).toHaveAttribute("aria-selected", "true");
  fireEvent.click(tab("料理"));
  expect(screen.queryByLabelText("料理名")).toBeNull();
});

it.each([["foods", "単品"], ["recipes", "料理"], ["menus", "セット"]] as const)("%s の失敗を分離し、再取得で復帰", (failed, name) => {
  const { rerender } = render(view(failed));
  fireEvent.click(tab(name));
  click("再試行");
  expect(mockRefresh).toHaveBeenCalled();
  if (failed === "foods") {
    fireEvent.click(tab("セット"));
    expect(screen.getByText("朝のセット・合計 —")).toBeVisible();
    expect(screen.queryByText("要修正")).toBeNull();
    fireEvent.click(tab("料理"));
    expect(screen.getByText(TEST_RECIPE.name)).toBeVisible();
    expect(screen.getByRole("button", { name: "料理を登録" })).toBeDisabled();
  } else {
    fireEvent.click(tab("単品"));
    expect(screen.getByRole("button", { name: "単品を登録" })).toBeEnabled();
  }
  rerender(view());
  fireEvent.click(tab(name));
  expect(screen.getByRole("button", { name: name + "を登録" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "再試行" })).toBeNull();
});

it("2件の使用先を1件ずつ外し、再度確認するまで単品を削除しない", async () => {
  const item = props.menus.data[0]!.recipe[0]!;
  const other = { ...RECIPE_FOOD, name: "別の食品" };
  const menus = ["朝食", "夕食"].map(name => ({ name, recipe: [item, item, { name: other.name, amount: 20 }] }));
  (updateMenu as jest.Mock).mockResolvedValue({ error: null });
  render(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: false }}>
    <FoodsWorkspace {...props} foods={{ kind: "ok", data: [RECIPE_FOOD, other] }} menus={{ kind: "ok", data: menus }} />
  </SWRConfig>);
  const remove = () => fireEvent.click(screen.getAllByRole("button", { name: "鶏むね肉を削除" })[0]!);
  for (const [i, menu] of menus.entries()) {
    click("鶏むね肉の操作");
    remove();
    expect(screen.getByText("使用中のセット " + (2 - i) + "件")).toBeVisible();
    click(menu.name + "を編集");
    expect(screen.getByDisplayValue(menu.name)).toBeVisible();
    remove();
    click("削除");
    click("保存");
    await screen.findByText(/セットを保存しました/);
    fireEvent.click(tab("単品"));
  }
  click("鶏むね肉の操作");
  remove();
  expect(screen.getByText(/使用中のセット 0件/)).toBeVisible();
  click("キャンセル");
  expect(deleteFood).not.toHaveBeenCalled();
  expect(updateMenu).toHaveBeenCalledTimes(2);
});

it("セットが取得できない時に削除を保留する", () => {
  render(view("menus"));
  click("鶏むね肉の操作");
  fireEvent.click(screen.getAllByRole("button", { name: "鶏むね肉を削除" })[0]!);
  expect(screen.getByText(/使用先を確認できません/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
});

it("使用中の単品の栄養値は確認後にセットにだけ反映する", async () => {
  const single = { ...RECIPE_FOOD, name: "A", calories: 100 };
  const other = { ...RECIPE_FOOD, name: "B", calories: 70 };
  const recipe = { ...TEST_RECIPE, ingredients: [single, other].map(({ name, calories }) => ({ ...RECIPE_INGREDIENT, name, calories, grams: 100 })) };
  (updateFood as jest.Mock).mockResolvedValueOnce({ error: "失敗しました" }).mockResolvedValueOnce({ error: null });
  render(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: false }}>
    <FoodsWorkspace foods={{ kind: "ok", data: [single, other] }} recipes={{ kind: "ok", data: [recipe] }}
      menus={{ kind: "ok", data: [{ name: "朝食", recipe: [{ name: "A", amount: 100 }, { name: "B", amount: 100 }] }] }} />
  </SWRConfig>);
  click("Aの操作");
  click("Aを編集");
  expect(screen.getByLabelText("食品名")).toHaveAttribute("readonly");
  fireEvent.change(screen.getByLabelText("kcal"), { target: { value: "200" } });
  click("保存");
  click("編集に戻る");
  expect(updateFood).not.toHaveBeenCalled();
  click("保存");
  click("変更を保存");
  await screen.findByText("失敗しました");
  expect(screen.getByLabelText("kcal")).toHaveValue(200);
  click("保存");
  click("変更を保存");
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith("A", expect.objectContaining({ name: "A", calories: 200 }), single);
  fireEvent.click(tab("セット"));
  expect(screen.getByRole("cell", { name: "270" })).toBeVisible();
  fireEvent.click(tab("料理"));
  expect(screen.getByRole("cell", { name: "170" })).toBeVisible();
});

it("使用先不明の栄養値更新を保留し、カテゴリだけなら確認なしで保存する", async () => {
  (updateFood as jest.Mock).mockClear().mockResolvedValueOnce({ error: null });
  render(view("menus"));
  click("鶏むね肉の操作");
  click("鶏むね肉を編集");
  const input = screen.getByLabelText("kcal");
  fireEvent.change(input, { target: { value: "100" } });
  click("保存");
  expect(updateFood).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "113" } });
  fireEvent.change(screen.getByLabelText("カテゴリ"), { target: { value: "" } });
  click("保存");
  await screen.findByText("✓ 保存しました");
  expect(updateFood).toHaveBeenCalledWith("鶏むね肉", expect.objectContaining({ category: null }), RECIPE_FOOD);
});

it.each([
  ["料理", "追加する材料", "使用量 (g)"],
  ["セット", "セットに追加する食品", "セットに追加する分量 (g)"],
])("%sで検索中・候補選択後に取り消すと材料検索に戻る", async (kind, label, amount) => {
  render(view());
  fireEvent.click(tab(kind));
  click(kind + "を登録");
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value: "未登録" } });
  click("選択を取り消す");
  expect(input).toHaveFocus();
  expect(input).toHaveValue("");
  expect(input).toHaveAttribute("aria-expanded", "false");

  fireEvent.change(input, { target: { value: "鶏" } });
  fireEvent.click(screen.getByRole("option", { name: /鶏むね肉 .*kcal/ }));
  fireEvent.change(screen.getByLabelText(amount), { target: { value: "55" } });
  const cancel = screen.getByRole("button", { name: "選択を取り消す" });
  act(() => cancel.focus());
  fireEvent.click(cancel);
  // 選択時に予約した分量欄への移動が、取り消し後に実行されないことも確認する。
  await act(async () => { await new Promise(requestAnimationFrame); });
  expect(input).toHaveFocus();
  expect(input).toHaveValue("");
  expect(input).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByLabelText(amount)).toHaveValue(100);
  expect(screen.getByRole("dialog")).toHaveTextContent("0品");
});

it("IME確定や単品の中断・失敗で料理を送信せず、登録後は未追加の55gで再開する", async () => {
  jest.clearAllMocks();
  (insertFood as jest.Mock).mockResolvedValueOnce({ error: "保存の失敗" }).mockResolvedValueOnce({ error: null });
  render(view());
  fireEvent.click(tab("料理"));
  click("料理を登録");
  const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
  fill("料理名", "夕食");
  fill("メモ（任意）", "そのまま");
  const input = screen.getByLabelText("追加する材料");
  fill("追加する材料", "鶏");
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(screen.getByRole("option", { name: /鶏むね肉 .*kcal/ })).toBeVisible();
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Enter" });
  click("材料を追加");
  fill("使用量 (g)", "55");
  fill("追加する材料", "ヨーグルト");
  fill("材料のカテゴリ", ":肉");
  click("この名前で単品を登録");
  fireEvent.click(screen.getAllByRole("button", { name: "キャンセル" }).at(-1)!);
  expect(input).toHaveValue("ヨーグルト");
  fireEvent.focus(input);
  click("この名前で単品を登録");
  fill("カテゴリ", "卵・乳製品");
  fireEvent.click(screen.getByText("出典・補足情報（任意）"));
  fill("出典の種類", "package");
  fill("出典名", "商品ラベル");
  fill("kcal", "120");
  fill("P (g)", "10");
  fill("F (g)", "4");
  fill("C (g)", "11");
  click("保存");
  await screen.findByText("保存の失敗");
  expect(screen.getByLabelText("食品名")).toHaveValue("ヨーグルト");
  click("保存");
  await waitFor(() => expect(screen.queryByLabelText("食品名")).toBeNull());
  expect(screen.getByText(/未追加・合計に含まれません/)).toBeVisible();
  expect(input).toHaveValue("ヨーグルト");
  expect(screen.getByLabelText("使用量 (g)")).toHaveValue(55);
  expect(screen.getByLabelText("材料のカテゴリ")).toHaveValue("");
  expect(within(screen.getByLabelText("材料のカテゴリ")).getByRole("option", { name: "卵・乳製品" })).toHaveValue(":Egg / Dairy");
  expect(screen.getByLabelText("料理名")).toHaveValue("夕食");
  expect(screen.getByLabelText("メモ（任意）")).toHaveValue("そのまま");
  expect(screen.getByText("材料 1品")).toBeVisible();
  click("料理を保存");
  expect(saveRecipe).not.toHaveBeenCalled();
  click("材料を追加");
  expect(screen.getByLabelText("ヨーグルトの使用量")).toHaveValue(55);
  click("キャンセル");
  click("破棄して閉じる");
  fireEvent.click(tab("単品"));
  click("ヨーグルトの詳細");
  expect(screen.getByRole("dialog")).toHaveTextContent("商品ラベル");
});

it("セットの置き換え中に登録した食品は元の30gで確定を待つ", async () => {
  jest.clearAllMocks();
  (insertFood as jest.Mock).mockResolvedValueOnce({ error: null });
  render(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: false }}>
    <FoodsWorkspace {...props} menus={{ kind: "ok", data: [{ name: "夕食", recipe: [{ name: "旧品", amount: 30 }] }] }} />
  </SWRConfig>);
  fireEvent.click(tab("セット"));
  click("夕食の操作");
  click("夕食の材料を修正");
  click("旧品を置き換える");
  const input = screen.getByLabelText("セットに追加する食品");
  fireEvent.change(input, { target: { value: "新商品" } });
  click("この名前で単品を登録");
  for (const name of ["kcal", "P (g)", "F (g)", "C (g)"]) {
    fireEvent.change(screen.getByLabelText(name), { target: { value: "10" } });
  }
  fireEvent.click(screen.getAllByRole("button", { name: "保存" }).at(-1)!);
  await waitFor(() => expect(screen.queryByLabelText("食品名")).toBeNull());
  expect(input).toHaveValue("新商品");
  expect(screen.getByLabelText("セットに追加する分量 (g)")).toHaveValue(30);
  expect(screen.getByText("計 — kcal")).toBeVisible();
  expect(updateMenu).not.toHaveBeenCalled();
  click("置き換える");
  expect(screen.getByText("計 3 kcal")).toBeVisible();
});

it.each([
  ["セット", "セットに追加する食品", "セットに追加する分量 (g)", "セットに食品を追加"],
  ["料理", "追加する材料", "使用量 (g)", "材料を追加"],
])("%sの材料を別名・検索で探し、解除・取消後に候補を選び直して追加する", (kind, label, amount, add) => {
  const foods = ["Vegetables", "野菜・きのこ・海藻", "すべて", null].map((category, i) =>
    ({ ...RECIPE_FOOD, category, name: "かぶ A" + i }));
  render(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: false }}>
    <FoodsWorkspace {...props} foods={{ kind: "ok", data: foods }} />
  </SWRConfig>);
  fireEvent.click(tab(kind));
  click(kind + "を登録");
  const input = screen.getByLabelText(label);
  const filter = screen.getByLabelText("材料のカテゴリ");
  const select = (value: string) => fireEvent.change(filter, { target: { value } });
  fireEvent.change(screen.getByLabelText(amount), { target: { value: "85" } });
  select(":Vegetables");
  fireEvent.change(input, { target: { value: "ａ　カブ" } });
  expect(screen.getAllByRole("option", { name: /かぶ .*kcal/ })).toHaveLength(2);
  expect(screen.getByLabelText(amount)).toHaveValue(85);
  fireEvent.change(input, { target: { value: "A2" } });
  click("絞り込みを解除");
  expect(input).toHaveValue("A2");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input).toHaveValue("かぶ A2");
  click("選択を取り消す");
  expect(input).toHaveFocus();
  select(":すべて");
  fireEvent.click(input);
  fireEvent.click(screen.getByRole("option", { name: /かぶ A2 .*kcal/ }));
  click(add);
  expect(input).toHaveValue("");
  expect(within(screen.getByRole("dialog")).getByText("かぶ A2")).toBeVisible();
});
