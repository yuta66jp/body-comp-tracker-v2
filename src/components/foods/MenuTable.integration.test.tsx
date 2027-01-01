/**
 * MenuTable UI 結合テスト
 *
 * テスト戦略:
 * - insertMenu / updateMenu / deleteMenu (server actions) を jest.mock() でモックする
 * - lucide-react はアイコン名を持つ span に差し替えてレンダリングを単純化する
 *
 * 検証内容:
 * 1. 初期データ表示: initialMenus がリストに表示される
 * 2. 新規セットフォーム: 新規セットボタンでフォームが開く
 * 3. バリデーション: セット名必須 / 食品 1 品以上必須 のエラー
 * 4. 保存成功（新規）: insertMenu が呼ばれリストに追加される
 * 5. 保存成功（更新）: updateMenu が呼ばれリストが更新される
 * 6. 削除: deleteMenu が呼ばれリストから消える
 */

// @jest-environment jest-environment-jsdom

import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

jest.mock("@/app/actions/foods", () => ({
  insertMenu: jest.fn(),
  updateMenu: jest.fn(),
  deleteMenu: jest.fn(),
}));

jest.mock("lucide-react", () => ({
  ...jest.requireActual("lucide-react"),
  Plus: () => <span data-testid="icon-plus" />,
  Trash2: () => <span data-testid="icon-trash" />,
  Save: () => <span data-testid="icon-save" />,
  ChevronDown: () => <span data-testid="icon-chevron-down" />,
  ChevronUp: () => <span data-testid="icon-chevron-up" />,
  X: () => <span data-testid="icon-x" />,
}));

import { insertMenu, updateMenu, deleteMenu } from "@/app/actions/foods";
import { MenuTable, sortRecipeItemsByCalories } from "@/components/foods/MenuTable";
import type { FoodMaster, RecipeItem } from "@/lib/supabase/types";
import type { MenuEntry } from "@/lib/hooks/useMenuList";

const mockInsertMenu = insertMenu as jest.MockedFunction<typeof insertMenu>;
const mockUpdateMenu = updateMenu as jest.MockedFunction<typeof updateMenu>;
const mockDeleteMenu = deleteMenu as jest.MockedFunction<typeof deleteMenu>;

const makeFoodMaster = (name: string, calories: number = 100): FoodMaster => ({
  id: "test-id",
  name,
  calories,
  protein: 10,
  fat: 5,
  carbs: 10,
  category: null,
  created_at: null,
});

const FOODS: FoodMaster[] = [
  makeFoodMaster("鶏むね肉", 113),
  makeFoodMaster("白米", 168),
];

const INITIAL_MENUS: MenuEntry[] = [
  { name: "鶏飯セット", recipe: [{ name: "鶏むね肉", amount: 200 }, { name: "白米", amount: 150 }] },
];

describe("sortRecipeItemsByCalories", () => {
  it("セット内の量を反映した合計カロリーの降順で並べる", () => {
    const foods = [
      makeFoodMaster("低カロリー食品", 100),
      makeFoodMaster("高カロリー食品", 200),
      makeFoodMaster("中カロリー食品", 150),
    ];
    const items: RecipeItem[] = [
      { name: "低カロリー食品", amount: 100 },
      { name: "高カロリー食品", amount: 250 },
      { name: "中カロリー食品", amount: 200 },
    ];

    expect(sortRecipeItemsByCalories(items, new Map(foods.map((food) => [food.name, food])))).toEqual([
      { name: "高カロリー食品", amount: 250 },
      { name: "中カロリー食品", amount: 200 },
      { name: "低カロリー食品", amount: 100 },
    ]);
    expect(items).toEqual([
      { name: "低カロリー食品", amount: 100 },
      { name: "高カロリー食品", amount: 250 },
      { name: "中カロリー食品", amount: 200 },
    ]);
  });

  it("同一カロリーの食品はセットへの登録順を維持する", () => {
    const foods = [
      makeFoodMaster("先に登録した食品", 200),
      makeFoodMaster("次に登録した食品", 100),
    ];
    const items: RecipeItem[] = [
      { name: "先に登録した食品", amount: 100 },
      { name: "次に登録した食品", amount: 200 },
    ];

    expect(sortRecipeItemsByCalories(items, new Map(foods.map((food) => [food.name, food])))).toEqual(items);
  });
});

describe("MenuTable — セットメニュー詳細", () => {
  it("展開時に食品を合計カロリーの高い順で表示する", () => {
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);

    fireEvent.click(screen.getAllByText("鶏飯セット")[0]!);

    const [chicken] = screen.getAllByText("鶏むね肉");
    const [rice] = screen.getAllByText("白米");
    expect(rice!.compareDocumentPosition(chicken!) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

// ─── シナリオ 1: 初期データ表示 ────────────────────────────────────────────

describe("MenuTable — 初期データ表示", () => {
  it("initialMenus のセット名がリストに表示される", () => {
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);
    expect(screen.getAllByText("鶏飯セット").length).toBeGreaterThanOrEqual(1);
  });

  it("メニューがない場合は「セットメニューが登録されていません」を表示", () => {
    render(<MenuTable initialMenus={[]} foods={FOODS} />);
    expect(screen.getByText("セットメニューが登録されていません")).toBeInTheDocument();
  });
});

// ─── シナリオ 2: 新規セットフォーム ──────────────────────────────────────

describe("MenuTable — 新規セットフォーム", () => {
  it("新規セットボタンでフォームが表示される", () => {
    render(<MenuTable initialMenus={[]} foods={FOODS} />);
    fireEvent.click(screen.getByText("セットを登録"));
    expect(screen.getByPlaceholderText("セット名（例: 鶏飯セット）")).toBeInTheDocument();
  });
});

// ─── シナリオ 3: バリデーション ──────────────────────────────────────────

describe("MenuTable — バリデーション", () => {
  beforeEach(() => {
    render(<MenuTable initialMenus={[]} foods={FOODS} />);
    fireEvent.click(screen.getByText("セットを登録"));
  });

  it("セット名が空のとき「セット名は必須です」を表示", async () => {
    fireEvent.click(screen.getByText("保存"));
    await waitFor(() => {
      expect(screen.getByText("セット名は必須です")).toBeInTheDocument();
    });
  });

  it("食品が 0 品のとき「1品以上追加してください」を表示", async () => {
    const nameInput = screen.getByPlaceholderText("セット名（例: 鶏飯セット）");
    fireEvent.change(nameInput, { target: { value: "空セット" } });
    fireEvent.click(screen.getByText("保存"));
    await waitFor(() => {
      expect(screen.getByText("1品以上追加してください")).toBeInTheDocument();
    });
  });
});

// ─── シナリオ 4: 保存成功（新規） ─────────────────────────────────────────

describe("MenuTable — 保存成功（新規）", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockInsertMenu.mockResolvedValue({ error: null });
    render(<MenuTable initialMenus={[]} foods={FOODS} />);
    fireEvent.click(screen.getByText("セットを登録"));
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it("insertMenu が呼ばれ「セットを保存しました」が表示される", async () => {
    // セット名を入力
    const nameInput = screen.getByPlaceholderText("セット名（例: 鶏飯セット）");
    fireEvent.change(nameInput, { target: { value: "新セット" } });

    // 食品を選択して追加
    const foodSelect = screen.getByLabelText("セットに追加する食品");
    fireEvent.change(foodSelect, { target: { value: "鶏むね肉" } });
    fireEvent.click(screen.getByRole("option", { name: /鶏むね肉 .*kcal/ }));
    // Plus アイコンを持つボタンは「新規セット」ボタンと食品追加ボタンの 2 つあるため、最後を使用
    const plusButtons = screen.getAllByRole("button").filter(
      (b) => b.querySelector("[data-testid='icon-plus']")
    );
    fireEvent.click(plusButtons[plusButtons.length - 1]!);

    fireEvent.click(screen.getByText("保存"));

    await waitFor(() => {
      expect(mockInsertMenu).toHaveBeenCalledWith(
        expect.objectContaining({ name: "新セット" })
      );
    });

    await waitFor(() => {
      expect(screen.getByText("✓ セットを保存しました")).toBeInTheDocument();
    });
  });
});

// ─── シナリオ 5: 保存成功（更新） ─────────────────────────────────────────

describe("MenuTable — 保存成功（更新）", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUpdateMenu.mockResolvedValue({ error: null });
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it("編集ボタンでフォームが開き updateMenu が呼ばれる", async () => {
    // 編集ボタンは複数ある（モバイル/デスクトップ）ので最初の1つを使う
    fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
    const editButtons = screen.getAllByText("編集");
    fireEvent.click(editButtons[0]!);

    // 名前を変更
    const nameInput = screen.getByPlaceholderText("セット名（例: 鶏飯セット）");
    fireEvent.change(nameInput, { target: { value: "鶏飯セット改" } });

    fireEvent.click(screen.getByText("保存"));

    await waitFor(() => {
      expect(mockUpdateMenu).toHaveBeenCalledWith(
        "鶏飯セット",
        expect.objectContaining({ name: "鶏飯セット改" })
      );
    });
  });
});

// ─── シナリオ 6: セット内食品削除 ─────────────────────────────────────────

describe("MenuTable — セット内食品削除", () => {
  it("食品削除ボタンで確認ダイアログが表示され、確認後にレシピから食品が消える", async () => {
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);

    // 編集フォームを開く
    fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
    const editButtons = screen.getAllByText("編集");
    fireEvent.click(editButtons[0]!);

    // レシピ内の食品削除ボタンをクリック
    const itemDeleteButton = screen.getByLabelText("鶏むね肉を削除");
    fireEvent.click(itemDeleteButton);

    // 確認ダイアログが表示される
    expect(screen.getByText("セットメニュー内の食品『鶏むね肉』を削除しますか？")).toBeInTheDocument();

    // 「削除」ボタンをクリックして確認
    fireEvent.click(screen.getByRole("button", { name: "削除" }));

    // ダイアログが閉じ、レシピ内の削除ボタンが消える
    expect(screen.queryByText("セットメニュー内の食品『鶏むね肉』を削除しますか？")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("鶏むね肉を削除")).not.toBeInTheDocument();
  });

  it("食品削除ボタンで確認ダイアログが表示され、キャンセル時は食品がレシピに残る", () => {
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);

    fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
    const editButtons = screen.getAllByText("編集");
    fireEvent.click(editButtons[0]!);

    const itemDeleteButton = screen.getByLabelText("鶏むね肉を削除");
    fireEvent.click(itemDeleteButton);

    expect(screen.getByText("セットメニュー内の食品『鶏むね肉』を削除しますか？")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    // ダイアログが閉じ、食品はレシピに残る
    expect(screen.queryByText("セットメニュー内の食品『鶏むね肉』を削除しますか？")).not.toBeInTheDocument();
    expect(screen.getByLabelText("鶏むね肉を削除")).toBeInTheDocument();
  });
});

// ─── シナリオ 7: 削除 ─────────────────────────────────────────────────────

describe("MenuTable — 削除", () => {
  beforeEach(() => {
    mockDeleteMenu.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("削除ボタンで確認ダイアログが表示され、確認後に deleteMenu が呼ばれセットがリストから消える", async () => {
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);

    fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
    const deleteButtons = screen.getAllByLabelText("鶏飯セットを削除");
    fireEvent.click(deleteButtons[0]!);

    // 確認ダイアログが表示される
    expect(screen.getByText("セットメニュー『鶏飯セット』を削除しますか？")).toBeInTheDocument();

    // 「削除」ボタンをクリックして確認
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "削除" }));
    });

    await waitFor(() => {
      expect(mockDeleteMenu).toHaveBeenCalledWith("鶏飯セット");
    });
    expect(screen.queryByText("鶏飯セット")).not.toBeInTheDocument();
  });

  it("削除ボタンで確認ダイアログが表示され、キャンセル時は deleteMenu が呼ばれない", async () => {
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);

    fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
    const deleteButtons = screen.getAllByLabelText("鶏飯セットを削除");
    fireEvent.click(deleteButtons[0]!);

    expect(screen.getByText("セットメニュー『鶏飯セット』を削除しますか？")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(mockDeleteMenu).not.toHaveBeenCalled();
    expect(screen.queryByText("セットメニュー『鶏飯セット』を削除しますか？")).not.toBeInTheDocument();
    // セットはリストに残る
    expect(screen.getAllByText("鶏飯セット").length).toBeGreaterThanOrEqual(1);
  });

  it("削除失敗時は編集フォームを開いていなくても一覧上部にエラーを表示する", async () => {
    mockDeleteMenu.mockResolvedValueOnce({ error: "ログインし直してください", reason: "auth_required" });
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);

    fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
    fireEvent.click(screen.getAllByLabelText("鶏飯セットを削除")[0]!);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "削除" }));
    });

    expect(screen.queryByPlaceholderText("セット名（例: 鶏飯セット）")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("ログインし直してください");
    expect(screen.getAllByText("鶏飯セット").length).toBeGreaterThanOrEqual(1);
  });
});

describe("セットの分量", () => {
  const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
  const pick = (value: string) => {
    change(screen.getByLabelText("セットに追加する食品"), "鶏むね肉");
    fireEvent.click(screen.getByRole("option", { name: /鶏むね肉 .*kcal/ }));
    change(screen.getByLabelText("セットに追加する分量 (g)"), value);
    fireEvent.click(screen.getByRole("button", { name: "セットに食品を追加" }));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockInsertMenu.mockResolvedValue({ error: null });
    mockUpdateMenu.mockResolvedValue({ error: null });
    render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);
  });

  it.each(["", "0", "-1", "0.5", "10000", "1e2"])("分量「%s」を100gに置き換えず、追加も保存もしない", amount => {
    fireEvent.click(screen.getByText("セットを登録"));
    change(screen.getByPlaceholderText("セット名（例: 鶏飯セット）"), "新セット");
    expect(screen.getByLabelText("セットに追加する分量 (g)")).toHaveValue(100);
    pick(amount);
    expect(screen.getByRole("alert")).toHaveTextContent(/1.*9999/);
    expect(screen.queryByLabelText("鶏むね肉の分量 (g)")).toBeNull();
    fireEvent.click(screen.getByText("保存"));
    expect(mockInsertMenu).not.toHaveBeenCalled();
  });

  it("小数同士の合算で不要な桁が残らない", () => {
    fireEvent.click(screen.getByText("セットを登録"));
    pick("1.1");
    pick("2.2");
    expect(screen.getByLabelText("鶏むね肉の分量 (g)")).toHaveValue(3.3);
  });

  it("1.5gと同一食品の1gを合算し、保存・再表示の分量と合計を保つ", async () => {
    jest.useFakeTimers();
    try {
      fireEvent.click(screen.getByText("セットを登録"));
      change(screen.getByPlaceholderText("セット名（例: 鶏飯セット）"), "新セット");
      pick("1.5");
      expect(screen.getByLabelText("鶏むね肉の分量 (g)")).toHaveValue(1.5);
      pick("1");
      expect(screen.getByText("計 2.83 kcal")).toBeInTheDocument();
      fireEvent.click(screen.getByText("保存"));
      await screen.findByText("✓ セットを保存しました");
      expect(mockInsertMenu).toHaveBeenCalledWith({ name: "新セット", recipe: [{ name: "鶏むね肉", amount: 2.5, unit: "g" }] });
      act(() => { jest.advanceTimersByTime(1300); });
      fireEvent.click(screen.getAllByText("新セット")[0]!);
      expect(screen.getAllByText(/2.5g/).length).toBeGreaterThan(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it("編集時も不正な分量・合算後の上限超過を拒否し、9999gなら保存する", async () => {
    fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
    fireEvent.click(screen.getAllByText("編集")[0]!);
    const amount = screen.getByLabelText("鶏むね肉の分量 (g)");
    change(amount, "");
    fireEvent.click(screen.getByText("保存"));
    expect(mockUpdateMenu).not.toHaveBeenCalled();
    change(amount, "9997.5");
    pick("2");
    expect(amount).toHaveValue(9997.5);
    expect(screen.getByRole("alert")).toHaveTextContent(/9999/);
    fireEvent.click(screen.getByText("保存"));
    expect(mockUpdateMenu).not.toHaveBeenCalled();
    change(screen.getByLabelText("セットに追加する分量 (g)"), "1.5");
    fireEvent.click(screen.getByRole("button", { name: "セットに食品を追加" }));
    expect(amount).toHaveValue(9999);
    fireEvent.click(screen.getByText("保存"));
    await screen.findByText("✓ セットを保存しました");
    expect(mockUpdateMenu).toHaveBeenCalledWith("鶏飯セット", {
      name: "鶏飯セット", recipe: [{ name: "鶏むね肉", amount: 9999, unit: "g" }, { name: "白米", amount: 150, unit: "g" }],
    });
  });
});

it("分量編集中の行を固定し、未追加分を無視して保存しない", async () => {
  jest.clearAllMocks();
  mockUpdateMenu.mockResolvedValue({ error: null });
  render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);
  fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
  fireEvent.click(screen.getAllByText("編集")[0]!);
  const first = screen.getByLabelText("鶏むね肉の分量 (g)");
  first.focus();
  for (const value of ["300", "1", "100"]) {
    fireEvent.change(first, { target: { value } });
    expect(screen.getAllByLabelText(/の分量 \(g\)$/)[0]).toBe(first);
    expect(first).toHaveFocus();
  }
  fireEvent.change(screen.getByLabelText("セットに追加する食品"), { target: { value: "白米" } });
  fireEvent.click(screen.getByRole("option", { name: /白米 .*kcal/ }));
  fireEvent.change(screen.getByLabelText("セットに追加する分量 (g)"), { target: { value: "55" } });
  fireEvent.click(screen.getByText("保存"));
  expect(mockUpdateMenu).not.toHaveBeenCalled();
  expect(screen.getByLabelText("セットに食品を追加")).toHaveFocus();
  fireEvent.click(screen.getByText("選択を取り消す"));
  fireEvent.click(screen.getByText("保存"));
  await waitFor(() => expect(mockUpdateMenu).toHaveBeenCalledWith("鶏飯セット", {
    name: "鶏飯セット", recipe: [{ name: "鶏むね肉", amount: 100, unit: "g" }, { name: "白米", amount: 150, unit: "g" }],
  }));
});

it("保存失敗後も下書きを保持し、編集対象を変更する前に確認する", async () => {
  mockUpdateMenu.mockRejectedValueOnce(new Error("offline"));
  render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);
  fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
  fireEvent.click(screen.getAllByText("編集")[0]!);
  fireEvent.change(screen.getByLabelText("白米の分量 (g)"), { target: { value: "88" } });
  fireEvent.click(screen.getByText("保存"));
  await screen.findByText(/再試行してください/);
  fireEvent.click(screen.getByText("セットを登録"));
  fireEvent.click(screen.getByText("入力を続ける"));
  const amount = screen.getByLabelText("白米の分量 (g)");
  expect(amount).toHaveValue(88);
  fireEvent.keyDown(amount, { key: "Escape" });
  fireEvent.click(screen.getByText("破棄して閉じる"));
  expect(amount).not.toBeInTheDocument();
});

it("未登録の食品を0扱いせず、分量を維持して代わりの単品で修正できる", async () => {
  jest.clearAllMocks();
  mockUpdateMenu.mockResolvedValue({ error: null });
  const foods = [
    { ...makeFoodMaster("さつまいも", 131), protein: 1.2, fat: 0.2, carbs: 31.9 },
    { ...makeFoodMaster("ホエイ", 390), protein: 75, fat: 6, carbs: 9 },
  ];
  render(<MenuTable initialMenus={[{ name: "補食", recipe: [{ name: "さつまいも", amount: 120 }, { name: "旧商品", amount: 30 }] }]} foods={foods} />);
  fireEvent.click(screen.getByLabelText("補食の操作"));
  fireEvent.click(screen.getAllByText("材料を修正")[0]!);
  expect(screen.getByText("計 — kcal")).toBeVisible();
  fireEvent.click(screen.getByText("保存"));
  expect(mockUpdateMenu).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("旧商品を置き換える"));
  expect(screen.getByLabelText("セットに追加する分量 (g)")).toHaveValue(30);
  fireEvent.change(screen.getByLabelText("セットに追加する食品"), { target: { value: "ホエイ" } });
  fireEvent.click(screen.getByRole("option", { name: /ホエイ .*kcal/ }));
  fireEvent.click(screen.getByText("保存"));
  expect(mockUpdateMenu).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("置き換える"));
  expect(screen.getByText("計 274.2 kcal")).toBeVisible();
  expect(screen.getByText("P 23.94g F 2.04g C 40.98g")).toBeVisible();
  fireEvent.click(screen.getByText("保存"));
  await screen.findByText("✓ セットを保存しました");
  expect(mockUpdateMenu).toHaveBeenCalledWith("補食", {
    name: "補食", recipe: [{ name: "さつまいも", amount: 120, unit: "g" }, { name: "ホエイ", amount: 30, unit: "g" }],
  });
});

it("参照先と単位の両方を失った材料も、分量を入力し直して修復できる", () => {
  const stale = { name: "旧商品", amount: 30, unit: "不明" as "g" };
  render(<MenuTable initialMenus={[{ name: "補食", recipe: [stale] }]} foods={FOODS} />);
  fireEvent.click(screen.getByLabelText("補食の操作"));
  fireEvent.click(screen.getAllByText("材料を修正")[0]!);
  fireEvent.click(screen.getByLabelText("旧商品を置き換える"));
  fireEvent.change(screen.getByLabelText("セットに追加する食品"), { target: { value: "白米" } });
  fireEvent.click(screen.getByRole("option", { name: /白米 .*kcal/ }));
  expect(screen.getByLabelText("置き換える")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("セットに追加する分量 (g)"), { target: { value: "120" } });
  fireEvent.click(screen.getByLabelText("置き換える"));
  expect(screen.getByLabelText("白米の分量 (g)")).toHaveValue(120);
});

it("置き換えを取り消せて、再選択で同じ食品にまとめられる", () => {
  render(<MenuTable initialMenus={[{ name: "補食", recipe: [{ name: "白米", amount: 100 }, { name: "旧商品", amount: 30 }] }]} foods={FOODS} />);
  fireEvent.click(screen.getByLabelText("補食の操作"));
  fireEvent.click(screen.getAllByText("材料を修正")[0]!);
  fireEvent.click(screen.getByLabelText("旧商品を置き換える"));
  fireEvent.click(screen.getByText("選択を取り消す"));
  fireEvent.click(screen.getByLabelText("旧商品を置き換える"));
  fireEvent.change(screen.getByLabelText("セットに追加する食品"), { target: { value: "白米" } });
  fireEvent.click(screen.getByRole("option", { name: /白米 .*kcal/ }));
  fireEvent.click(screen.getByLabelText("置き換える"));
  expect(screen.getByLabelText("白米の分量 (g)")).toHaveValue(130);
  expect(screen.queryByLabelText("旧商品を置き換える")).toBeNull();
});

it("セットの複製は元の分量を引き継ぎ、新規として保存する", async () => {
  jest.clearAllMocks();
  mockInsertMenu.mockResolvedValue({ error: null });
  render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);
  fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
  fireEvent.click(screen.getByLabelText("鶏飯セットを複製"));
  fireEvent.click(screen.getByText("保存"));
  await screen.findByText("✓ セットを保存しました");
  expect(mockInsertMenu).toHaveBeenCalledWith({ recipe: INITIAL_MENUS[0]!.recipe.map(item => ({ ...item, unit: "g" })), name: "鶏飯セット（コピー）" });
  expect(mockUpdateMenu).not.toHaveBeenCalled();
});

it("2つのセットのうち確認した飲料だけを300mLとし、他の旧材料をgのまま保持する", async () => {
  jest.clearAllMocks();
  mockUpdateMenu.mockResolvedValue({ error: null });
  mockInsertMenu.mockResolvedValue({ error: null });
  const foods = [{ ...makeFoodMaster("飲料A"), unit: "mL" as const }, makeFoodMaster("飲料B")];
  const menus = ["セットA", "セットB"].map(name => ({ name, recipe: [
    { name: "飲料A", amount: 300 }, { name: "飲料B", amount: 120 },
  ] }));
  const recipe = [
    { name: "飲料A", amount: 300, unit: "mL" as const },
    { name: "飲料B", amount: 120, unit: "g" as const },
  ];
  const view = render(<MenuTable initialMenus={menus} foods={foods} />);
  for (const { name } of menus) {
    fireEvent.click(screen.getByLabelText(name + "の操作"));
    fireEvent.click(screen.getAllByText("材料を修正")[0]!);
    expect(screen.getByText(/飲料A（単位が異なります） 300g/)).toBeVisible();
    fireEvent.click(screen.getByLabelText("飲料Aを置き換える"));
    fireEvent.change(screen.getByLabelText("セットに追加する食品"), { target: { value: "飲料A" } });
    fireEvent.click(screen.getByRole("option", { name: /飲料A .*100mL/ }));
    const amount = screen.getByLabelText("セットに追加する分量 (mL)");
    expect(amount).toHaveValue(null);
    expect(screen.getByLabelText("置き換える")).toBeDisabled();
    expect(screen.getByText(/mLで分量を入力し直してください/)).toBeVisible();
    fireEvent.change(amount, { target: { value: "300" } });
    fireEvent.click(screen.getByLabelText("置き換える"));
    expect(screen.getByLabelText("飲料Aの分量 (mL)")).toHaveValue(300);
    expect(screen.getByLabelText("飲料Bの分量 (g)")).toHaveValue(120);
    await act(async () => { fireEvent.click(screen.getByText("保存")); });
    expect(mockUpdateMenu).toHaveBeenLastCalledWith(name, { name, recipe });
  }
  view.unmount();
  render(<MenuTable initialMenus={menus.map(menu => ({ ...menu, recipe }))} foods={foods} />);
  fireEvent.click(screen.getByLabelText("セットBの操作"));
  fireEvent.click(screen.getByLabelText("セットBを複製"));
  expect(screen.getByLabelText("飲料Aの分量 (mL)")).toHaveValue(300);
  fireEvent.change(screen.getByLabelText("セットに追加する食品"), { target: { value: "飲料A" } });
  fireEvent.click(screen.getByRole("option", { name: /飲料A .*100mL/ }));
  const amount = screen.getByLabelText("セットに追加する分量 (mL)");
  fireEvent.change(amount, { target: { value: "9700" } });
  expect(screen.getByLabelText("セットに食品を追加")).toBeDisabled();
  fireEvent.change(amount, { target: { value: "10.5" } });
  fireEvent.click(screen.getByLabelText("セットに食品を追加"));
  expect(screen.getByLabelText("飲料Aの分量 (mL)")).toHaveValue(310.5);
  await act(async () => { fireEvent.click(screen.getByText("保存")); });
  expect(mockInsertMenu).toHaveBeenCalledWith({ name: "セットB（コピー）", recipe: [{ ...recipe[0], amount: 310.5 }, recipe[1]] });
});

it("元に戻す時に単品不足を検出したらセットを再表示しない", async () => {
  mockDeleteMenu.mockResolvedValue({ error: null });
  mockInsertMenu.mockResolvedValueOnce({ error: "材料が見つかりません" });
  render(<MenuTable initialMenus={INITIAL_MENUS} foods={FOODS} />);
  fireEvent.click(screen.getByLabelText("鶏飯セットの操作"));
  fireEvent.click(screen.getByLabelText("鶏飯セットを削除"));
  fireEvent.click(screen.getByText("削除"));
  fireEvent.click(await screen.findByText("元に戻す"));
  await screen.findByText("材料が見つかりません");
  expect(screen.queryByLabelText("鶏飯セットの詳細")).toBeNull();
});
