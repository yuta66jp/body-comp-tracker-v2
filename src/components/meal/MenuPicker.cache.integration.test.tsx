/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { MenuTable } from "@/components/foods/MenuTable";
import { updateMenu, deleteMenu, insertMenu } from "@/app/actions/foods";
import { fetchClientData } from "@/lib/clientData/fetchJson";
import { MenuPicker } from "./MenuPicker";

jest.mock("@/app/actions/foods", () => ({ updateMenu: jest.fn(), deleteMenu: jest.fn(), insertMenu: jest.fn() }));
jest.mock("@/lib/clientData/fetchJson", () => ({ fetchClientData: jest.fn() }));

const foods = [{ id: "1", name: "白米", calories: 160, protein: 3, fat: 0, carbs: 37, category: null, created_at: null }];
const menus = (amount: number) => [{ name: "朝食", recipe: [{ name: "白米", amount }] }];
beforeEach(() => { jest.resetAllMocks(); });
const add = () => screen.queryByRole("button", { name: "まとめて追加" });

it("再取得の応答順が逆でも保存前の100gを追加できず、200gの分量を一度だけ渡す", async () => {
  const onAdd = jest.fn();
  const get = jest.mocked(fetchClientData);
  let finishOld!: (value: unknown) => void;
  let finishNew!: (value: unknown) => void;
  get.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve; }));
  jest.mocked(updateMenu).mockResolvedValueOnce({ error: null });
  const cache = new Map([["menu_master", { data: menus(100) }]]);
  render(<SWRConfig value={{ provider: () => cache, shouldRetryOnError: false }}>
    <MenuTable initialMenus={menus(100)} foods={foods} />
    <MenuPicker foods={foods} onAddSet={onAdd} />
  </SWRConfig>);
  await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  expect(screen.getByText(/セットの内容を確認中/)).toBeVisible();
  expect(add()).toBeNull();
  fireEvent.click(screen.getByLabelText("朝食の操作"));
  fireEvent.click(screen.getByLabelText("朝食を編集"));
  fireEvent.change(screen.getByLabelText("白米の分量 (g)"), { target: { value: "200" } });
  await act(async () => { fireEvent.click(screen.getByText("保存")); });
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(cache.get("menu_master")?.data).toEqual([{ name: "朝食", recipe: [{ name: "白米", amount: 200, unit: "g" }] }]);
  expect(add()).toBeNull();
  await act(async () => { finishNew(menus(200)); });
  await act(async () => { finishOld(menus(100)); });
  expect(await screen.findByText("1 品 | 計 320 kcal")).toBeVisible();
  fireEvent.click(add()!);
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(onAdd).toHaveBeenCalledWith([{ kind: "regular", food: foods[0], grams: 200 }]);
});

it("食事画面が閉じている間の削除・復元を共有キャッシュへ反映する", async () => {
  const cache = new Map([["menu_master", { data: menus(100) }]]);
  jest.mocked(deleteMenu).mockResolvedValueOnce({ error: null });
  jest.mocked(insertMenu).mockResolvedValueOnce({ error: null });
  render(<SWRConfig value={{ provider: () => cache }}>
    <MenuTable initialMenus={menus(100)} foods={foods} />
  </SWRConfig>);
  fireEvent.click(screen.getByLabelText("朝食の操作"));
  fireEvent.click(screen.getByLabelText("朝食を削除"));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "削除" })); });
  expect(cache.get("menu_master")?.data).toEqual([]);
  await act(async () => { fireEvent.click(screen.getByText("元に戻す")); });
  expect(cache.get("menu_master")?.data).toEqual(menus(100));
});

it("再取得に失敗した場合もキャッシュのセットを追加できない", async () => {
  jest.mocked(fetchClientData).mockRejectedValueOnce(new Error("offline"));
  const cache = new Map([["menu_master", { data: menus(100) }]]);
  render(<SWRConfig value={{ provider: () => cache, shouldRetryOnError: false }}>
    <MenuPicker foods={foods} onAddSet={jest.fn()} />
  </SWRConfig>);
  expect(await screen.findByRole("alert")).toHaveTextContent("セットメニューを取得できません");
  expect(add()).toBeNull();
});
