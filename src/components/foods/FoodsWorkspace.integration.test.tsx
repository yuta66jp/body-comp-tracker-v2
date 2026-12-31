/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { RECIPE_FOOD, TEST_RECIPE } from "@/test/recipeFixtures";
import { deleteFood, updateMenu } from "@/app/actions/foods";
import { FoodsWorkspace } from "./FoodsWorkspace";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("@/app/actions/foods", () => ({ insertFood: jest.fn(), updateMenu: jest.fn(), deleteFood: jest.fn() }));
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
