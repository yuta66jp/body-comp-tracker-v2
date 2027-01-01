/**
 * FoodTable UI 結合テスト
 *
 * テスト戦略:
 * - insertFood / deleteFood (server actions) を jest.mock() でモックし、ネットワーク依存を排除する
 * - lucide-react はアイコン名を持つ span に差し替えてレンダリングを単純化する
 *
 * 検証内容:
 * 1. 初期データ表示: initialFoods がテーブルに表示される
 * 2. 追加フォーム: 追加ボタンでフォームが開く / キャンセルで閉じる
 * 3. バリデーション: 食品名必須 / 数値必須 のエラー
 * 4. 保存成功: insertFood が呼ばれリストに追加される
 * 5. 保存失敗: エラーメッセージが表示される
 * 6. 削除: deleteFood が呼ばれリストから消える
 */

// @jest-environment jest-environment-jsdom

import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

jest.mock("@/app/actions/foods", () => ({
  insertFood: jest.fn(),
  deleteFood: jest.fn(),
}));

jest.mock("lucide-react", () => ({
  ...jest.requireActual("lucide-react"),
  Trash2: () => <span data-testid="icon-trash" />,
  Plus: () => <span data-testid="icon-plus" />,
  Search: () => <span data-testid="icon-search" />,
  ChevronUp: () => <span data-testid="icon-chevron-up" />,
  ChevronDown: () => <span data-testid="icon-chevron-down" />,
  ChevronsUpDown: () => <span data-testid="icon-chevrons" />,
}));

import { insertFood, deleteFood } from "@/app/actions/foods";
import { FoodTable } from "@/components/foods/FoodTable";
import type { FoodMaster } from "@/lib/supabase/types";

const mockInsertFood = insertFood as jest.MockedFunction<typeof insertFood>;
const mockDeleteFood = deleteFood as jest.MockedFunction<typeof deleteFood>;

const makeFoodMaster = (overrides: Partial<FoodMaster> & { name: string }): FoodMaster => ({
  id: "test-id",
  name: overrides.name,
  calories: overrides.calories ?? 100,
  protein: overrides.protein ?? 10,
  fat: overrides.fat ?? 5,
  carbs: overrides.carbs ?? 10,
  category: overrides.category ?? null,
  created_at: null,
});

const INITIAL_FOODS: FoodMaster[] = [
  makeFoodMaster({ name: "鶏むね肉", calories: 113, protein: 23, fat: 1, carbs: 0, category: "肉類" }),
  makeFoodMaster({ name: "白米", calories: 168, protein: 3, fat: 0, carbs: 37, category: "主食" }),
];

// ─── シナリオ 1: 初期データ表示 ────────────────────────────────────────────

describe("FoodTable — 初期データ表示", () => {
  it("initialFoods の食品名がリストに表示される", () => {
    render(<FoodTable initialFoods={INITIAL_FOODS} />);
    expect(screen.getAllByText("鶏むね肉").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("白米").length).toBeGreaterThanOrEqual(1);
  });

  it("食品がない場合は「食品が登録されていません」を表示", () => {
    render(<FoodTable initialFoods={[]} />);
    expect(screen.getAllByText("食品が登録されていません").length).toBeGreaterThanOrEqual(1);
  });
});

// ─── シナリオ 2: 追加フォーム ──────────────────────────────────────────────

describe("FoodTable — 追加フォーム", () => {
  it("追加ボタンをクリックするとフォームが表示される", () => {
    render(<FoodTable initialFoods={[]} />);
    fireEvent.click(screen.getByText("単品を登録"));
    expect(screen.getByText("単品を新規登録")).toBeInTheDocument();
  });

  it("キャンセルボタンでフォームが閉じる", () => {
    render(<FoodTable initialFoods={[]} />);
    fireEvent.click(screen.getByText("単品を登録"));
    fireEvent.click(screen.getByText("キャンセル"));
    expect(screen.queryByText("単品を新規登録")).not.toBeInTheDocument();
  });
});

// ─── シナリオ 3: バリデーション ──────────────────────────────────────────

describe("FoodTable — バリデーション", () => {
  beforeEach(() => {
    render(<FoodTable initialFoods={[]} />);
    fireEvent.click(screen.getByText("単品を登録"));
  });

  it("食品名が空のとき「食品名は必須です」を表示", async () => {
    fireEvent.click(screen.getByText("保存"));
    await waitFor(() => {
      expect(screen.getByText("食品名は必須です")).toBeInTheDocument();
    });
  });

  it("kcal が空のとき「kcal は必須です」を表示", async () => {
    // textbox[0]=検索ボックス, textbox[1]=食品名入力
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[1]!, { target: { value: "テスト食品" } });
    // kcal は空のまま保存
    fireEvent.click(screen.getByText("保存"));
    await waitFor(() => {
      expect(screen.getByText("kcal は必須です")).toBeInTheDocument();
    });
  });
});

// ─── シナリオ 4: 保存成功 ──────────────────────────────────────────────────

describe("FoodTable — 保存成功", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockInsertFood.mockResolvedValue({ error: null });
    render(<FoodTable initialFoods={[]} />);
    fireEvent.click(screen.getByText("単品を登録"));
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it("insertFood が呼ばれ「保存しました」が表示される", async () => {
    // textbox[0]=検索ボックス, textbox[1]=食品名入力
    const textInputs = screen.getAllByRole("textbox");
    const numberInputs = screen.getAllByRole("spinbutton");

    fireEvent.change(textInputs[1]!, { target: { value: "テスト食品" } });
    fireEvent.change(numberInputs[0]!, { target: { value: "200" } }); // calories
    fireEvent.change(numberInputs[1]!, { target: { value: "10" } });  // protein
    fireEvent.change(numberInputs[2]!, { target: { value: "5" } });   // fat
    fireEvent.change(numberInputs[3]!, { target: { value: "30" } });  // carbs

    fireEvent.click(screen.getByText("保存"));

    await waitFor(() => {
      expect(mockInsertFood).toHaveBeenCalledWith(expect.objectContaining({ name: "テスト食品" }));
    });

    await waitFor(() => {
      expect(screen.getByText("✓ 保存しました")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("単品を登録"));
    fireEvent.change(screen.getAllByRole("textbox")[1]!, { target: { value: "次の食品" } });
    act(() => { jest.advanceTimersByTime(1500); });
    expect(screen.getByDisplayValue("次の食品")).toBeInTheDocument();
  });
});

// ─── シナリオ 5: 保存失敗 ──────────────────────────────────────────────────

describe("FoodTable — 保存失敗", () => {
  beforeEach(() => {
    mockInsertFood.mockResolvedValue({ error: "duplicate key value" });
    render(<FoodTable initialFoods={[]} />);
    fireEvent.click(screen.getByText("単品を登録"));
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("insertFood がエラーを返すとエラーメッセージが表示される", async () => {
    // textbox[0]=検索ボックス, textbox[1]=食品名入力
    const textInputs = screen.getAllByRole("textbox");
    const numberInputs = screen.getAllByRole("spinbutton");

    fireEvent.change(textInputs[1]!, { target: { value: "重複食品" } });
    fireEvent.change(numberInputs[0]!, { target: { value: "100" } });
    fireEvent.change(numberInputs[1]!, { target: { value: "10" } });
    fireEvent.change(numberInputs[2]!, { target: { value: "5" } });
    fireEvent.change(numberInputs[3]!, { target: { value: "10" } });

    fireEvent.click(screen.getByText("保存"));

    await waitFor(() => {
      expect(screen.getByText("duplicate key value")).toBeInTheDocument();
    });
  });
});

// ─── シナリオ 6: 削除 ─────────────────────────────────────────────────────

describe("FoodTable — 削除", () => {
  beforeEach(() => {
    mockDeleteFood.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("削除ボタンで確認ダイアログが表示され、確認後に deleteFood が呼ばれ食品がリストから消える", async () => {
    render(<FoodTable initialFoods={[makeFoodMaster({ name: "削除対象" })]} />);

    fireEvent.click(screen.getByLabelText("削除対象の操作"));
    const deleteButton = screen.getAllByLabelText("削除対象を削除")[0]!;
    fireEvent.click(deleteButton);

    // 確認ダイアログが表示される
    expect(screen.getByText(/食品『削除対象』を削除しますか？/)).toBeInTheDocument();

    // 「削除」ボタンをクリックして確認
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "削除" }));
    });

    await waitFor(() => {
      expect(mockDeleteFood).toHaveBeenCalledWith("削除対象");
    });
    expect(screen.queryByText("削除対象")).not.toBeInTheDocument();
  });

  it("削除ボタンで確認ダイアログが表示され、キャンセル時は deleteFood が呼ばれない", async () => {
    render(<FoodTable initialFoods={[makeFoodMaster({ name: "削除対象" })]} />);

    fireEvent.click(screen.getByLabelText("削除対象の操作"));
    const deleteButton = screen.getAllByLabelText("削除対象を削除")[0]!;
    fireEvent.click(deleteButton);

    expect(screen.getByText(/食品『削除対象』を削除しますか？/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(mockDeleteFood).not.toHaveBeenCalled();
    expect(screen.queryByText(/食品『削除対象』を削除しますか？/)).not.toBeInTheDocument();
    // 食品はリストに残る
    expect(screen.getAllByText("削除対象").length).toBeGreaterThanOrEqual(1);
  });

  it("削除失敗時は追加フォームを開いていなくても一覧上部にエラーを表示する", async () => {
    mockDeleteFood.mockResolvedValueOnce({ error: "ログインし直してください", reason: "auth_required" });
    render(<FoodTable initialFoods={[makeFoodMaster({ name: "削除対象" })]} />);

    fireEvent.click(screen.getByLabelText("削除対象の操作"));
    fireEvent.click(screen.getAllByLabelText("削除対象を削除")[0]!);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "削除" }));
    });

    expect(screen.queryByText("単品を新規登録")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("ログインし直してください");
    expect(screen.getAllByText("削除対象").length).toBeGreaterThanOrEqual(1);
  });
});

// ─── シナリオ 7: ソートヘッダー (button / aria-sort) ─────────────────────

describe("FoodTable — ソートヘッダー", () => {
  const foods = [
    makeFoodMaster({ name: "鶏むね肉", calories: 113, protein: 23, fat: 1, carbs: 0 }),
    makeFoodMaster({ name: "白米",     calories: 168, protein: 3,  fat: 0, carbs: 37 }),
  ];

  it("ソートボタンが role=button でレンダリングされる", () => {
    render(<FoodTable initialFoods={foods} />);
    // デスクトップテーブル内のボタン（食品名・kcal・P/F/C の5列）
    const sortButtons = screen.getAllByRole("button", { name: /食品名|kcal|P \(g\)|F \(g\)|C \(g\)/ });
    expect(sortButtons.length).toBeGreaterThanOrEqual(5);
  });

  it("初期状態: 食品名列の aria-sort が ascending", () => {
    render(<FoodTable initialFoods={foods} />);
    // 初期ソートは name / asc
    const nameTh = screen.getAllByRole("columnheader", { name: /食品名/ })[0]!;
    expect(nameTh).toHaveAttribute("aria-sort", "ascending");
  });

  it("非ソート列の aria-sort が none", () => {
    render(<FoodTable initialFoods={foods} />);
    const kcalTh = screen.getAllByRole("columnheader", { name: /kcal/ })[0]!;
    expect(kcalTh).toHaveAttribute("aria-sort", "none");
  });

  it("kcalボタンをクリックすると kcal 列の aria-sort が descending になる", () => {
    render(<FoodTable initialFoods={foods} />);
    const kcalButton = screen.getAllByRole("button", { name: /kcal/ })[0]!;
    fireEvent.click(kcalButton);
    const kcalTh = screen.getAllByRole("columnheader", { name: /kcal/ })[0]!;
    expect(kcalTh).toHaveAttribute("aria-sort", "descending");
    // 食品名列は none に戻る
    const nameTh = screen.getAllByRole("columnheader", { name: /食品名/ })[0]!;
    expect(nameTh).toHaveAttribute("aria-sort", "none");
  });

  it("同じ列を2回クリックすると ascending → descending → ascending に切り替わる", () => {
    render(<FoodTable initialFoods={foods} />);
    const nameButton = screen.getAllByRole("button", { name: /食品名/ })[0]!;
    // 初期: ascending → クリックで descending
    fireEvent.click(nameButton);
    const nameTh = screen.getAllByRole("columnheader", { name: /食品名/ })[0]!;
    expect(nameTh).toHaveAttribute("aria-sort", "descending");
    // もう一度クリックで ascending
    fireEvent.click(nameButton);
    expect(nameTh).toHaveAttribute("aria-sort", "ascending");
  });
});

// ─── シナリオ 8: 検索フィルター ──────────────────────────────────────────

describe("FoodTable — 検索フィルター (旧シナリオ 7)", () => {
  it("検索ボックスに入力すると一致しない食品が非表示になる", () => {
    render(<FoodTable initialFoods={INITIAL_FOODS} />);
    const searchInput = screen.getByPlaceholderText("単品名で検索");
    fireEvent.change(searchInput, { target: { value: "鶏" } });
    expect(screen.getAllByText("鶏むね肉").length).toBeGreaterThanOrEqual(1);
    // 白米はモバイル/デスクトップ両方で非表示になるはず
    expect(screen.queryByText("白米")).not.toBeInTheDocument();
  });
});

it("保存中の二重送信を防ぎ、失敗後も入力を維持して再試行できる", async () => {
  jest.clearAllMocks();
  let finish!: (result: { error: string }) => void;
  mockInsertFood.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce({ error: null });
  render(<FoodTable initialFoods={[]} />);
  fireEvent.click(screen.getByText("単品を登録"));
  fireEvent.change(screen.getAllByRole("textbox")[1]!, { target: { value: "試作" } });
  for (const input of screen.getAllByRole("spinbutton")) fireEvent.change(input, { target: { value: "1" } });
  const save = screen.getByText("保存");
  fireEvent.click(save);
  fireEvent.click(save);
  expect(mockInsertFood).toHaveBeenCalledTimes(1);
  expect(screen.getByText("キャンセル")).toBeDisabled();
  await act(async () => finish({ error: "再試行" }));
  expect(screen.getByDisplayValue("試作")).toBeInTheDocument();
  fireEvent.click(screen.getByText("保存"));
  await screen.findByText("✓ 保存しました");
  expect(mockInsertFood).toHaveBeenCalledTimes(2);
});

it("行メニューをEscで閉じ、複製で元の食品を変更しない", () => {
  render(<FoodTable initialFoods={[makeFoodMaster({ name: "豆乳", calories: 54, category: "飲料" })]} />);
  const menu = screen.getByRole("button", { name: "豆乳の操作" });
  fireEvent.click(menu);
  fireEvent.keyDown(screen.getByRole("button", { name: "豆乳を複製" }), { key: "Escape" });
  expect(menu).toHaveFocus();
  expect(menu).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(menu);
  fireEvent.click(screen.getByRole("button", { name: "豆乳を複製" }));
  expect(screen.getByLabelText("食品名")).toHaveValue("豆乳（コピー）");
  expect(screen.getByDisplayValue("54")).toBeVisible();
  expect(screen.getByText("豆乳")).toBeInTheDocument();
});

it("条件を変えずに保存し、表示するを選ぶと保存したページの名前へ移動する", async () => {
  mockInsertFood.mockResolvedValue({ error: null });
  render(<FoodTable initialFoods={Array.from({ length: 17 }, (_, i) => makeFoodMaster({ name: "A" + i }))} />);
  fireEvent.change(screen.getByLabelText("単品名で検索"), { target: { value: "A1" } });
  fireEvent.click(screen.getByLabelText("単品を登録"));
  fireEvent.change(screen.getByLabelText("食品名"), { target: { value: "Z" } });
  for (const input of screen.getAllByRole("spinbutton")) fireEvent.change(input, { target: { value: "0" } });
  fireEvent.click(screen.getByText("保存"));
  await screen.findByText("表示する");
  expect(screen.getByLabelText("単品名で検索")).toHaveValue("A1");
  fireEvent.click(screen.getByText("表示する"));
  expect(screen.getByLabelText("Zの詳細")).toHaveFocus();
  expect(screen.getByText("16〜18件 / 18件")).toBeVisible();
});

it("削除を元に戻すとき同名なら上書きせず、成功時だけ復元する", async () => {
  mockDeleteFood.mockResolvedValue({ error: null });
  mockInsertFood.mockResolvedValueOnce({ error: "同名の食品です" }).mockResolvedValueOnce({ error: null });
  render(<FoodTable initialFoods={[makeFoodMaster({ name: "豆乳" })]} />);
  fireEvent.click(screen.getByLabelText("豆乳の操作"));
  fireEvent.click(screen.getByLabelText("豆乳を削除"));
  fireEvent.click(screen.getByText("削除"));
  fireEvent.click(await screen.findByText("元に戻す"));
  await screen.findByText("同名の食品です");
  expect(screen.queryByLabelText("豆乳の詳細")).toBeNull();
  fireEvent.click(screen.getByText("元に戻す"));
  expect(await screen.findByLabelText("豆乳の詳細")).toBeVisible();
});

it("包装換算と破棄の確認を繰り返しても、登録する値は100gのまま", async () => {
  jest.clearAllMocks();
  mockInsertFood.mockResolvedValue({ error: null });
  render(<FoodTable initialFoods={INITIAL_FOODS} />);
  fireEvent.click(screen.getByLabelText("単品を登録"));
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fill("食品名", "包装A");
  fill("カテゴリ", "主食");
  fireEvent.click(screen.getByText("1包装あたり"));
  fill("1包装の内容量 (g)", "0");
  fireEvent.click(screen.getByText("保存"));
  expect(mockInsertFood).not.toHaveBeenCalled();
  fill("1包装の内容量 (g)", "150");
  fill("kcal", "180");
  fill("P (g)", "15");
  fill("F (g)", "6");
  fill("C (g)", "16.5");
  expect(screen.getByText("120 kcal ・ P 10g F 4g C 11g")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "100gあたり" }));
  fireEvent.click(screen.getByRole("dialog", { name: "栄養表示の基準を変更" }).querySelector("button")!);
  expect(screen.getByLabelText("kcal")).toHaveValue(180);
  fireEvent.click(screen.getByText("保存"));
  await screen.findByText("✓ 保存しました");
  expect(mockInsertFood).toHaveBeenCalledWith({
    name: "包装A", category: "主食", unit: "g", calories: 120, protein: 10, fat: 4, carbs: 11,
    nutrition_source: { kind: "unset", label: { unit: "g", amount: 150, calories: 180, protein: 15, fat: 6, carbs: 16.5 } },
  });
  fireEvent.click(screen.getByLabelText("包装Aの操作"));
  fireEvent.click(screen.getByLabelText("包装Aを編集"));
  expect(screen.getByLabelText("1包装の内容量 (g)")).toHaveValue(150);
  expect(screen.getByLabelText("kcal")).toHaveValue(180);
  fireEvent.click(screen.getByText("100gあたり"));
  fireEvent.click(screen.getByText("切り替える"));
  expect(screen.getByLabelText("kcal")).toHaveValue(null);
  expect(screen.getByLabelText("食品名")).toHaveValue("包装A");
  expect(screen.getByLabelText("カテゴリ")).toHaveValue("主食");
});
