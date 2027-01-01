/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MealLogger } from "./MealLogger";
import { MobileMealLoggerSheet } from "@/components/dashboard/MobileMealLoggerSheet";
import { saveDailyLog } from "@/app/actions/saveDailyLog";
import { toJstDateStr } from "@/lib/utils/date";
import type { DailyLog } from "@/lib/supabase/types";

jest.mock("@/app/actions/saveDailyLog", () => ({ saveDailyLog: jest.fn() }));
jest.mock("@/lib/hooks/useFoodList", () => ({
  useFoodList: () => ({ data: [{ name: "テスト食品", calories: 342, protein: 12, fat: 6, carbs: 60 }], isLoading: false }),
}));
jest.mock("@/lib/hooks/useMenuList", () => ({ useMenuList: () => ({ data: [], isLoading: false }) }));
jest.mock("@/lib/hooks/useRecipeList", () => ({ useRecipeList: () => ({ data: [], isLoading: false }) }));
jest.mock("@/lib/hooks/useDailyLogs", () => ({
  useDailyLogs: () => mockList,
  useDailyLogByDate: (date: string, enabled: boolean) => mockByDate(date, enabled),
}));

const existing = {
  log_date: toJstDateStr(), weight: 70, calories: 2200, protein: 150, fat: 60, carbs: 265,
  note: "元のメモ", is_cheat_day: true, had_bowel_movement: true, training_type: "quads", work_mode: "office",
};
const mockList = { invalidateDate: jest.fn(), data: undefined as Array<Omit<Partial<DailyLog>, "weight"> & { weight?: number | null }> | undefined, error: undefined as Error | undefined, mutate: jest.fn() };
const mockDay = { data: undefined as Partial<DailyLog> | null | undefined, error: undefined as Error | undefined, mutate: jest.fn() };
const mockByDate = jest.fn((_date: string, _enabled: boolean) => mockDay);
const button = (name: string) => screen.getByRole("button", { name });
const edit = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  jest.clearAllMocks();
  mockList.data = mockDay.data = undefined;
  mockList.error = mockDay.error = undefined;
  (saveDailyLog as jest.Mock).mockResolvedValue({ ok: true });
});

it("一覧の応答を待つ間のメモとカートを残し、既存の体重と置換前後の栄養を確認して保存する", async () => {
  const view = render(<MealLogger sidebar />);
  edit("メモ", "入力中");
  fireEvent.click(button("食品を追加"));
  fireEvent.click(button("テスト食品を追加"));
  expect(screen.queryByText("新規入力")).not.toBeInTheDocument();
  expect(screen.getByText(/記録を確認中/)).toBeVisible();
  expect(button("保存")).toBeDisabled();
  fireEvent.click(button("保存"));
  expect(saveDailyLog).not.toHaveBeenCalled();

  mockList.data = [existing];
  view.rerender(<MealLogger sidebar />);
  expect(screen.getByText(/既存ログあり/)).toBeVisible();
  expect(screen.getByLabelText("メモ")).toHaveValue("入力中");
  expect(screen.getByLabelText("体重 (kg)")).toHaveValue(70);
  expect(screen.getByText(/保存済み.*2,200 kcal/)).toHaveTextContent("P 150g / F 60g / C 265g");
  expect(screen.getByText(/保存後.*342 kcal/)).toHaveTextContent("P 12g / F 6g / C 60g");
  fireEvent.click(button("食事を置き換えて保存"));
  await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
    weight: undefined, note: "入力中", calories: 342, protein: 12, fat: 6, carbs: 60,
  })));
});

it.each(["一覧", "日付指定"])("%s取得に失敗したら保存を止め、再取得後は未編集の欄だけ補う", (source) => {
  if (source === "日付指定") mockList.data = [];
  const request = source === "一覧" ? mockList : mockDay;
  request.error = new Error("offline");
  const view = render(<MealLogger sidebar />);
  edit("体重 (kg)", "69.5");
  fireEvent.click(button("旅行"));
  fireEvent.click(button("なし"));
  fireEvent.click(button("胸"));
  expect(screen.getByRole("alert")).toHaveTextContent("記録を取得できませんでした");
  expect(button("保存")).toBeDisabled();
  fireEvent.click(button("再取得"));
  expect(request.mutate).toHaveBeenCalledTimes(1);
  expect(saveDailyLog).not.toHaveBeenCalled();

  request.error = undefined;
  if (source === "一覧") mockList.data = [existing];
  else mockDay.data = existing;
  view.rerender(<MealLogger sidebar />);
  expect(screen.getByLabelText("体重 (kg)")).toHaveValue(69.5);
  expect(screen.getByLabelText("メモ")).toHaveValue("元のメモ");
  for (const name of ["旅行", "チートデイ", "なし", "胸", "出社"]) {
    expect(button(name)).toHaveAttribute("aria-pressed", "true");
  }
  expect(button("保存")).toBeEnabled();
});

describe("未保存の入力があるときの日付変更", () => {
  beforeEach(() => {
    mockList.data = [existing];
    mockDay.data = null;
  });

  it.each(["変更", "クリア"])("%sの確認中は元の日付のままで、続行と破棄を選べる", (action) => {
    render(<MealLogger sidebar />);
    edit("メモ", "入力中");
    fireEvent.click(button("食品を追加"));
    fireEvent.click(button("テスト食品を追加"));
    const request = () => action === "変更" ? edit("日付", "2020-01-01") : fireEvent.click(button("日付をクリア"));
    request();
    expect(screen.getByLabelText("日付")).toHaveValue(existing.log_date);
    expect(mockByDate).not.toHaveBeenCalledWith("2020-01-01", true);
    expect(button("編集を続ける")).toHaveFocus();
    fireEvent.click(button("編集を続ける"));
    expect(screen.getByLabelText("メモ")).toHaveValue("入力中");
    expect(button("食事を置き換えて保存")).toBeEnabled();
    request();
    fireEvent.click(button(`破棄して日付を${action}`));
    expect(screen.getByLabelText("日付")).toHaveValue(action === "変更" ? "2020-01-01" : "");
    expect(screen.getByLabelText("メモ")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "削除" })).not.toBeInTheDocument();
    expect(button("保存")).toBeDisabled();
    expect(saveDailyLog).not.toHaveBeenCalled();
  });

  it.each(["チートデイ", "なし", "胸", "在宅", "体重を削除予定にする", "メモを削除予定にする", "食事合計を消去する"])(
    "%s の変更を保護し、Escで確認だけを閉じる", (name) => {
      render(<MealLogger sidebar />);
      fireEvent.click(button(name));
      edit("日付", "2020-01-01");
      expect(button("編集を続ける")).toBeVisible();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByLabelText("日付")).toHaveValue(existing.log_date);
      edit("日付", "2020-01-01");
      fireEvent.click(button("破棄して日付を変更"));
      expect(button("保存")).toBeDisabled();
    },
  );

  it("値を戻したときや食品検索のみでは確認しない", () => {
    render(<MealLogger sidebar />);
    edit("体重 (kg)", "71");
    edit("体重 (kg)", "70.0");
    edit("メモ", "別のメモ");
    edit("メモ", "元のメモ");
    for (const name of ["チートデイ", "あり", "四頭", "出社"]) {
      fireEvent.click(button(name));
      fireEvent.click(button(name));
    }
    fireEvent.click(button("食品を追加"));
    fireEvent.change(screen.getByPlaceholderText("食品名で検索..."), { target: { value: "テスト" } });
    fireEvent.click(button("テスト食品を追加"));
    fireEvent.click(button("削除"));
    edit("日付", "2020-01-01");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("日付")).toHaveValue("2020-01-01");
  });

  it("体重の不正値で保存できなくても入力は保護する", () => {
    render(<MealLogger sidebar />);
    edit("体重 (kg)", "301");
    expect(button("保存")).toBeDisabled();
    edit("日付", "2020-01-01");
    fireEvent.click(button("編集を続ける"));
    expect(screen.getByLabelText("体重 (kg)")).toHaveValue(301);
  });
});

it("一覧外の日付の応答前に変更した欄を守り、別日の応答や空の日付では保存させない", () => {
  mockList.data = [existing];
  const view = render(<MealLogger sidebar />);
  fireEvent.click(button("チートデイ"));
  expect(button("チートデイ")).toHaveAttribute("aria-pressed", "false");
  edit("日付", "2020-01-02");
  fireEvent.click(button("破棄して日付を変更"));
  expect(mockByDate).toHaveBeenLastCalledWith("2020-01-02", true);
  edit("メモ", "過去の入力");
  expect(button("保存")).toBeDisabled();
  mockDay.data = { ...existing, log_date: "2020-01-02", weight: 64 };
  view.rerender(<MealLogger sidebar />);
  expect(screen.getByLabelText("メモ")).toHaveValue("過去の入力");
  expect(screen.getByLabelText("体重 (kg)")).toHaveValue(64);
  expect(button("保存")).toBeEnabled();

  edit("日付", "2020-01-01");
  fireEvent.click(button("破棄して日付を変更"));
  expect(screen.getByLabelText("メモ")).toHaveValue("");
  expect(screen.getByLabelText("体重 (kg)")).toHaveValue(null);
  edit("メモ", "新しい日");
  expect(button("保存")).toBeDisabled();
  mockDay.data = null;
  view.rerender(<MealLogger sidebar />);
  expect(screen.getByText("新規入力")).toBeVisible();
  expect(button("保存")).toBeDisabled();
  edit("体重 (kg)", "68");
  expect(button("保存")).toBeEnabled();
  fireEvent.click(button("日付をクリア"));
  fireEvent.click(button("破棄して日付をクリア"));
  edit("メモ", "日付未設定");
  expect(button("保存")).toBeDisabled();
});

it("最後の品目を外すと食事は変更せず、メモだけ保存できる", async () => {
  mockList.data = [{ ...existing, calories: 420, protein: 25, fat: 8, carbs: 62 }];
  render(<MealLogger sidebar />);
  fireEvent.click(button("食事合計を消去する"));
  expect(screen.getByText(/保存後.*未記録/)).toBeVisible();
  fireEvent.click(button("食事合計を元に戻す"));
  expect(button("保存")).toBeDisabled();
  fireEvent.click(button("食事合計を消去する"));
  fireEvent.click(button("食品を追加"));
  fireEvent.click(button("テスト食品を追加"));
  expect(button("食事を置き換えて保存")).toBeEnabled();
  fireEvent.click(button("削除"));
  expect(screen.getByText(/420 kcal/)).toHaveTextContent("P 25g / F 8g / C 62g");
  expect(button("保存")).toBeDisabled();
  edit("メモ", "変更はメモのみ");
  fireEvent.click(button("保存"));
  await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
    note: "変更はメモのみ", calories: undefined, protein: undefined, fat: undefined, carbs: undefined,
  })));
});

it("新規日で追加を取り消しても日次ログを作成しない", () => {
  mockList.data = [];
  mockDay.data = null;
  render(<MealLogger sidebar />);
  fireEvent.click(button("食品を追加"));
  fireEvent.click(button("テスト食品を追加"));
  fireEvent.click(button("削除"));
  expect(button("保存")).toBeDisabled();
  expect(screen.queryByText("食事合計を消去する")).not.toBeInTheDocument();
});

it("合計0 kcalでは食事を消去せず、数量を直すまで保存を止める", () => {
  mockList.data = [existing];
  render(<MealLogger sidebar />);
  fireEvent.click(button("食品を追加"));
  fireEvent.click(button("テスト食品を追加"));
  const grams = screen.getByDisplayValue("100");
  fireEvent.change(grams, { target: { value: "0" } });
  fireEvent.blur(grams);
  expect(screen.getByRole("alert")).toHaveTextContent("数量を修正");
  expect(button("食事を置き換えて保存")).toBeDisabled();
  expect(screen.queryByText(/保存後.*未記録/)).not.toBeInTheDocument();
  fireEvent.change(grams, { target: { value: "100" } });
  fireEvent.blur(grams);
  expect(button("食事を置き換えて保存")).toBeEnabled();
  expect(saveDailyLog).not.toHaveBeenCalled();
});

it("未登録と確定した日は通常の保存ができる", async () => {
  mockList.data = [];
  mockDay.data = null;
  render(<MealLogger sidebar />);
  edit("体重 (kg)", "68");
  fireEvent.click(button("保存"));
  await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({ weight: 68 })));
});

describe("記録画面の手動クローズ", () => {
  const open = () => {
    mockList.data = [existing];
    render(<MobileMealLoggerSheet />);
    const trigger = button("食事・体重を記録する");
    fireEvent.click(trigger);
    return trigger;
  };
  const esc = () => fireEvent.keyDown(document, { key: "Escape" });
  const close = () => fireEvent.click(button("食事ログを閉じる"));

  it.each(["背景", "×", "Esc"])("%s から編集を続けると入力とフォーカスを保ち、破棄で閉じる", (method) => {
    const trigger = open();
    const request = () => {
      if (method === "Esc") return esc();
      if (method === "×") return close();
      fireEvent.click(screen.getByRole("dialog").previousElementSibling!);
    };
    fireEvent.click(button("食品を追加"));
    fireEvent.click(button("テスト食品を追加"));
    const memo = screen.getByLabelText("メモ");
    memo.focus();
    edit("メモ", "入力を保持");
    request();
    expect(button("編集を続ける")).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(button("破棄して閉じる")).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(button("編集を続ける")).toHaveFocus();
    esc();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(memo).toHaveFocus();
    request();
    fireEvent.click(button("編集を続ける"));
    expect(memo).toHaveValue("入力を保持");
    expect(screen.getByLabelText("日付")).toHaveValue(existing.log_date);
    expect(button("食事を置き換えて保存")).toBeEnabled();
    request();
    fireEvent.click(button("破棄して閉じる"));
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(saveDailyLog).not.toHaveBeenCalled();
  });

  it("検索のみならすぐ閉じ、日付の確認からEscで戻った後も未保存の体重を保護する", () => {
    const trigger = open();
    fireEvent.click(button("食品を追加"));
    fireEvent.change(screen.getByPlaceholderText("食品名で検索..."), { target: { value: "食品" } });
    close();
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    edit("体重 (kg)", "301");
    fireEvent.click(button("日付をクリア"));
    esc();
    expect(screen.getByLabelText("体重 (kg)")).toHaveValue(301);
    close();
    expect(button("破棄して閉じる")).toBeVisible();
  });

  it("保存失敗後は確認し、再送成功後は確認なしで自動的に閉じる", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    (saveDailyLog as jest.Mock).mockResolvedValueOnce({ ok: false, message: "保存エラー" });
    const trigger = open();
    edit("体重 (kg)", "69");
    fireEvent.click(button("保存"));
    await screen.findByText("保存エラー");
    error.mockRestore();
    close();
    fireEvent.click(button("編集を続ける"));
    expect(screen.getByLabelText("体重 (kg)")).toHaveValue(69);
    fireEvent.click(button("保存"));
    await waitFor(() => expect(trigger).toHaveFocus(), { timeout: 2000 });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("保存応答と次の編集", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockList.data = [existing];
    mockDay.data = null;
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function delaySave() {
    let finish!: () => void;
    (saveDailyLog as jest.Mock).mockImplementationOnce(() =>
      new Promise((resolve) => { finish = () => resolve({ ok: true }); })
    );
    return () => act(async () => { finish(); });
  }

  it.each([existing.log_date, "2020-01-01"])("保存中に始めた %s の編集を保持する", async (date) => {
    const close = jest.fn();
    const finish = delaySave();
    render(<MealLogger sidebar onSaveSuccess={close} />);
    edit("メモ", "保存対象");
    fireEvent.click(button("保存"));
    edit("日付", date);
    if (date !== existing.log_date) fireEvent.click(button("破棄して日付を変更"));
    edit("メモ", "次の編集");
    await finish();
    act(() => jest.advanceTimersByTime(2000));
    expect(screen.getByLabelText("メモ")).toHaveValue("次の編集");
    if (date !== existing.log_date) edit("体重 (kg)", "68");
    expect(button("保存")).toBeEnabled();
    expect(close).not.toHaveBeenCalled();
    expect(mockList.mutate).toHaveBeenCalledTimes(1);
    expect(mockList.invalidateDate).toHaveBeenCalledWith(existing.log_date);
  });

  it("保存応答を待つ間に始めた編集も、手動クローズ時に破棄を確認する", async () => {
    const finish = delaySave();
    render(<MobileMealLoggerSheet />);
    fireEvent.click(button("食事・体重を記録する"));
    edit("メモ", "保存対象");
    fireEvent.click(button("保存"));
    edit("メモ", "次の編集");
    await finish();
    act(() => jest.advanceTimersByTime(2000));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(button("編集を続ける"));
    expect(screen.getByLabelText("メモ")).toHaveValue("次の編集");
    expect(saveDailyLog).toHaveBeenCalledTimes(1);
  });

  it("保存通知後に再表示した画面を古いタイマーで閉じない", async () => {
    const close = jest.fn();
    const view = render(<MealLogger onSaveSuccess={close} />);
    edit("メモ", "保存対象");
    await act(async () => { fireEvent.click(button("保存")); });
    expect(screen.getByText("保存しました")).toBeVisible();
    view.unmount();
    render(<MealLogger onSaveSuccess={close} />);
    act(() => jest.advanceTimersByTime(800));
    expect(close).not.toHaveBeenCalled();
    edit("メモ", "再表示");
    await act(async () => { fireEvent.click(button("保存")); });
    act(() => jest.advanceTimersByTime(800));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("失敗後の再送中は前回の通知期限を過ぎても二重送信しない", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    (saveDailyLog as jest.Mock).mockResolvedValueOnce({ ok: false, message: "保存失敗" });
    const finish = delaySave();
    render(<MealLogger sidebar />);
    edit("メモ", "再送");
    await act(async () => { fireEvent.click(button("保存")); });
    expect(screen.getByText("保存失敗")).toBeVisible();
    fireEvent.click(button("保存"));
    act(() => jest.advanceTimersByTime(5000));
    expect(button("保存中...")).toBeDisabled();
    fireEvent.click(button("保存中..."));
    expect(saveDailyLog).toHaveBeenCalledTimes(2);
    await finish();
  });
});

it.each(["-5", "0", "300.1", "1e2"])("不正な体重 %s の間はメモと食事を残し、修正後にまとめて保存する", async (value) => {
  mockList.data = [];
  mockDay.data = null;
  render(<MealLogger sidebar />);
  edit("メモ", "訂正待ち");
  fireEvent.click(button("食品を追加"));
  fireEvent.click(button("テスト食品を追加"));
  edit("体重 (kg)", value);
  expect(screen.getByLabelText("体重 (kg)")).toHaveAccessibleDescription(/体重は 0 kg より大きく 300 kg 以下/);
  expect(button("保存")).toBeDisabled();
  fireEvent.click(button("保存"));
  expect(saveDailyLog).not.toHaveBeenCalled();
  edit("体重 (kg)", "70.5");
  await act(async () => { fireEvent.click(button("保存")); });
  expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({ weight: 70.5, note: "訂正待ち", calories: 342 }));
});

it("体重の未編集・入力途中の空欄・削除予定を区別する", async () => {
  mockList.data = [existing];
  render(<MealLogger sidebar />);
  edit("メモ", "メモのみ");
  await act(async () => { fireEvent.click(button("保存")); });
  expect(saveDailyLog).toHaveBeenLastCalledWith(expect.objectContaining({ weight: undefined }));
  edit("体重 (kg)", "");
  expect(button("保存")).toBeDisabled();
  fireEvent.click(button("元に戻す"));
  expect(screen.getByLabelText("体重 (kg)")).toHaveValue(70);
  fireEvent.click(button("体重を削除予定にする"));
  await act(async () => { fireEvent.click(button("保存")); });
  expect(saveDailyLog).toHaveBeenLastCalledWith(expect.objectContaining({ weight: null }));
});
describe("食事の確定", () => {
  const toggle = () => fireEvent.click(screen.getByRole("checkbox", { name: "この日の食事を確定" }));
  it.each(["draft", "confirmed"] as const)("カートなしの %s を変更し、状態だけを保存する", async (nutrition_status) => {
    mockList.data = [{ ...existing, calories: 420, nutrition_status }];
    render(<MealLogger sidebar />);
    toggle();
    edit("日付", "2020-01-01");
    fireEvent.click(button("編集を続ける"));
    const confirm = nutrition_status === "draft";
    fireEvent.click(button(confirm ? "確定して保存" : "入力中に戻して保存"));
    await waitFor(() => expect(mockList.invalidateDate).toHaveBeenCalledWith(existing.log_date));
    expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
      nutrition_status: confirm ? "confirmed" : "draft", calories: undefined, protein: undefined, weight: undefined,
    }));
  });

  it("確定を取り消して元に戻せば、日付を確認なしで変更できる", () => {
    mockList.data = [{ ...existing, nutrition_status: "confirmed" }];
    mockDay.data = null;
    render(<MealLogger sidebar />);
    toggle();
    toggle();
    expect(button("保存")).toBeDisabled();
    edit("日付", "2020-01-01");
    expect(screen.getByLabelText("日付")).toHaveValue("2020-01-01");
  });

  it.each([false, true])("確定済みの食事を変更するとき再確定 %s", async (again) => {
    mockList.data = [{ ...existing, nutrition_status: "confirmed" }];
    render(<MealLogger sidebar />);
    fireEvent.click(button("食品を追加"));
    fireEvent.click(button("テスト食品を追加"));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    if (again) toggle();
    fireEvent.click(button("食事を置き換えて保存"));
    await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
      nutrition_status: again ? "confirmed" : "draft", calories: 342,
    })));
  });

  it("消去中は確定できず、取り消した場合は元の確定状態を維持する", () => {
    mockList.data = [{ ...existing, nutrition_status: "confirmed" }];
    render(<MealLogger sidebar />);
    fireEvent.click(button("食事合計を消去する"));
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(button("食事合計を元に戻す"));
    expect(screen.getByRole("checkbox")).toBeChecked();
  });

  it.each(["背景", "×", "Esc"])("状態だけの変更も%sで破棄を確認する", method => {
    mockList.data = [{ ...existing, nutrition_status: "draft" }];
    render(<MobileMealLoggerSheet />);
    fireEvent.click(button("食事・体重を記録する"));
    toggle();
    if (method === "Esc") fireEvent.keyDown(document, { key: "Escape" });
    else if (method === "×") fireEvent.click(button("食事ログを閉じる"));
    else fireEvent.click(screen.getByRole("dialog").previousElementSibling!);
    fireEvent.click(button("編集を続ける"));
    expect(screen.getByRole("checkbox")).toBeChecked();
  });

  it("未来日は予定として保存する", async () => {
    mockList.data = [];
    mockDay.data = null;
    render(<MealLogger sidebar />);
    edit("日付", "2099-01-01");
    expect(screen.getByLabelText("体重 (kg)")).toBeDisabled();
    edit("メモ", "昼");
    expect(button("保存")).toBeDisabled();
    fireEvent.click(button("食品を追加"));
    fireEvent.click(button("テスト食品を追加"));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/予定として保存/)).toBeVisible();
    fireEvent.click(button("保存"));
    await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
      nutrition_status: "draft", calories: 342, weight: undefined,
      nutritionOperation: expect.objectContaining({ expectedRevision: null }),
    })));
  });

  it("未来日の既存体重に触れず食事だけを追記する", async () => {
    mockList.data = [{ ...existing, log_date: "2099-01-01", nutrition_status: "draft",
      nutrition_revision: "12270000-0000-0000-0000-000000000001" }];
    render(<MealLogger sidebar initialDate="2099-01-01" foodEntry />);
    expect(screen.getByText(/登録済みの体重は変更しません/)).toBeVisible();
    expect(screen.getByLabelText("体重 (kg)")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "体重を削除予定にする" })).toBeNull();
    fireEvent.click(button("テスト食品を追加"));
    fireEvent.click(button("追記して保存"));
    await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
      nutrition_status: "draft", weight: undefined, nutritionOperation: expect.objectContaining({ mode: "append" }),
    })));
  });
});
it("単日取得が空のときだけ体重を要求し、移動後にも食事とメモを残す", async () => {
  mockList.data = [];
  const view = render(<MealLogger sidebar />);
  fireEvent.click(button("食品を追加"));
  fireEvent.click(button("テスト食品を追加"));
  edit("メモ", "朝");
  expect(screen.queryByText(/新しい日付の登録/)).toBeNull();
  mockDay.error = new Error("offline");
  view.rerender(<MealLogger sidebar />);
  expect(screen.queryByText(/新しい日付の登録/)).toBeNull();
  mockDay.error = undefined;
  mockDay.data = null;
  view.rerender(<MealLogger sidebar />);
  expect(screen.getByText(/新しい日付の登録/)).toBeVisible();
  expect(button("保存")).toBeDisabled();
  fireEvent.click(button("体重欄へ移動"));
  await waitFor(() => expect(screen.getByLabelText("体重 (kg)")).toHaveFocus());
  expect(saveDailyLog).not.toHaveBeenCalled();
  edit("体重 (kg)", "70");
  fireEvent.click(button("保存"));
  await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({ calories: 342, weight: 70, note: "朝" })));
});

it("既存行は体重がなくても食事のみ保存できる", async () => {
  mockList.data = [{ ...existing, weight: null, calories: null, nutrition_status: null }];
  render(<MealLogger sidebar />);
  fireEvent.click(button("食品を追加"));
  fireEvent.click(button("テスト食品を追加"));
  expect(screen.queryByText(/新しい日付の登録/)).toBeNull();
  fireEvent.click(button("保存"));
  await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({ weight: undefined, calories: 342 })));
});
describe("未登録日の食事保存", () => {
  function start(legacyNutrition = false) {
    mockList.data = [];
    mockDay.data = null;
    const view = render(<MealLogger sidebar foodEntry legacyNutrition={legacyNutrition} />);
    edit("体重 (kg)", "70.5");
    fireEvent.click(button("テスト食品を追加"));
    fireEvent.click(button("保存"));
    return view;
  }

  it("送信中のメモだけを再保存し、次の食品は別の操作で追記する", async () => {
    let finish!: () => void;
    (saveDailyLog as jest.Mock).mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ ok: true });
    }));
    start();
    expect(button("テスト食品を追加済み")).toBeDisabled();
    edit("メモ", "あとから入力");
    const revision = "12210000-0000-0000-0000-000000000001";
    mockList.data = [{ log_date: existing.log_date, weight: 70.5, calories: 342, protein: 12, fat: 6, carbs: 60,
      nutrition_status: "draft", nutrition_revision: revision }];
    await act(async () => { finish(); });
    expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
    expect(screen.getByLabelText("メモ")).toHaveValue("あとから入力");
    await act(async () => { fireEvent.click(button("保存")); });
    const calls = (saveDailyLog as jest.Mock).mock.calls;
    expect(calls[0][0]).toMatchObject({ calories: 342, weight: 70.5,
      nutritionOperation: { mode: "replace", expectedRevision: null, requestId: expect.any(String) } });
    expect(calls[1][0]).toMatchObject({ calories: undefined, note: "あとから入力" });
    fireEvent.click(screen.getByRole("button", { name: /テスト食品を追加/ }));
    await act(async () => { fireEvent.click(button("追記して保存")); });
    expect(calls[2][0]).toMatchObject({ calories: 342, nutritionOperation: { mode: "append", expectedRevision: revision } });
    expect(calls[2][0].nutritionOperation.requestId).not.toBe(calls[0][0].nutritionOperation.requestId);
  });

  it("応答喪失後も初回の内容と操作IDで再送する", async () => {
    (saveDailyLog as jest.Mock).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: true, alreadyApplied: true });
    start();
    const retry = await screen.findByRole("button", { name: "同じ内容で保存結果を確認" });
    edit("メモ", "追記分");
    await act(async () => { fireEvent.click(retry); });
    const calls = (saveDailyLog as jest.Mock).mock.calls;
    expect(calls[1][0]).toEqual(calls[0][0]);
    expect(calls[1][0].nutritionOperation.expectedRevision).toBeNull();
    expect(screen.getByLabelText("メモ")).toHaveValue("追記分");
    expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
  });

  it("先行登録を再取得し、確認前の上書きを防ぐ", async () => {
    (saveDailyLog as jest.Mock).mockResolvedValueOnce({ ok: false, reason: "conflict" });
    const view = start();
    await waitFor(() => expect(mockList.invalidateDate).toHaveBeenCalledWith(existing.log_date));
    mockList.data = [{ ...existing, weight: 71, calories: 510, nutrition_status: "confirmed",
      nutrition_revision: "12210000-0000-0000-0000-000000000002" }];
    view.rerender(<MealLogger sidebar foodEntry />);
    expect(screen.getByRole("alert")).toHaveTextContent("記録済みの体重は71 kg");
    expect(screen.getByLabelText("体重 (kg)")).toHaveValue(70.5);
    expect(button("追記して保存")).toBeDisabled();
    expect(saveDailyLog).toHaveBeenCalledTimes(1);
  });

  it("旧DBでは版付きの保存を呼ばない", async () => {
    start(true);
    await waitFor(() => expect(mockList.mutate).toHaveBeenCalledTimes(1));
    expect((saveDailyLog as jest.Mock).mock.calls[0][0]).not.toHaveProperty("nutritionOperation");
  });
});

describe("保存済みの食事への追記", () => {
  const initial = { ...existing, calories: 420, protein: 22, fat: 8, carbs: 65, nutrition_status: "draft" as const,
    nutrition_revision: "92500000-0000-0000-0000-000000000001" };
  const add = () => {
    mockList.data = [initial];
    const view = render(<MealLogger sidebar />);
    fireEvent.click(button("食品を追加"));
    fireEvent.click(button("テスト食品を追加"));
    return view;
  };
  const summary = () => screen.getByRole("region", { name: "保存後の見込み" });

  it.each([
    ["0.0003", false], ["0.0002001", true], ["0.0000004", false],
  ] as const)("保存用に整えた今回分 %s kcal だけを追記し、上限と微量を判定する", async (calories, valid) => {
    mockList.data = [{ ...initial, calories: 99998.9998, protein: null, fat: 0, carbs: 1.0000001 }];
    render(<MealLogger sidebar foodEntry />);
    fireEvent.click(screen.getByRole("tab", { name: "一時" }));
    fireEvent.change(screen.getByLabelText(/^食品名/), { target: { value: "微量" } });
    edit("カロリー (kcal)", calories);
    edit("たんぱく質 (g)", "0.4");
    edit("脂質 (g)", "0.000001");
    edit("炭水化物 (g)", "0.123456");
    fireEvent.click(button("一時食品として追加"));
    if (!valid) {
      expect(button("追記して保存")).toBeDisabled();
      expect(screen.getByRole("alert")).toHaveTextContent(calories === "0.0003" ? "上限" : "小数6桁で0");
      expect(saveDailyLog).not.toHaveBeenCalled();
      return;
    }
    expect(summary()).toHaveTextContent("保存後99,999不明<0.11.1");
    expect(screen.getByTitle("1.1234561")).toHaveTextContent("1.1");
    fireEvent.click(button("追記して保存"));
    await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
      calories: 0.0002, protein: 0.4, fat: 0.000001, carbs: 0.123456,
      nutritionOperation: expect.objectContaining({ mode: "append" }),
    })));
  });

  it("数量とモードを反映し、追記では今回分だけを確定状態と一緒に送る", async () => {
    add();
    expect(button("この日に追記")).toHaveAttribute("aria-pressed", "true");
    expect(summary()).toHaveTextContent("保存後7623414125");
    fireEvent.click(button("一日分を置換"));
    expect(summary()).toHaveTextContent("420 kcal を上書き");
    expect(summary()).toHaveTextContent("保存後34212660");
    fireEvent.click(button("この日に追記"));
    const grams = screen.getByLabelText("テスト食品の数量 (g)");
    fireEvent.change(grams, { target: { value: "" } });
    expect(button("追記して保存")).toBeDisabled();
    fireEvent.change(grams, { target: { value: "50" } });
    expect(summary()).toHaveTextContent("保存後591281195");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button("追記して保存"));
    await waitFor(() => expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
      nutritionOperation: { mode: "append", requestId: expect.any(String), expectedRevision: initial.nutrition_revision },
      calories: 171, protein: 6, fat: 3, carbs: 30, nutrition_status: "confirmed",
    })));
  });

  it("応答不明時の再送は最初の操作と同じID・内容を使う", async () => {
    (saveDailyLog as jest.Mock).mockResolvedValueOnce({ ok: false, reason: "unknown" })
      .mockResolvedValueOnce({ ok: true, alreadyApplied: true });
    add();
    fireEvent.click(button("追記して保存"));
    const again = await screen.findByRole("button", { name: "同じ内容で保存結果を確認" });
    expect(button("削除")).toBeDisabled();
    edit("メモ", "次の入力");
    fireEvent.click(again);
    await waitFor(() => expect(mockList.mutate).toHaveBeenCalledTimes(1));
    const calls = (saveDailyLog as jest.Mock).mock.calls;
    expect(calls[1][0]).toEqual(calls[0][0]);
    expect(screen.getByLabelText("メモ")).toHaveValue("次の入力");
    expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
  });

  it("競合したらカートを残し、新しい合計を確認するまでは保存させない", async () => {
    (saveDailyLog as jest.Mock).mockResolvedValueOnce({ ok: false, reason: "conflict" });
    const view = add();
    fireEvent.click(button("追記して保存"));
    await waitFor(() => expect(mockList.invalidateDate).toHaveBeenCalledWith(initial.log_date));
    const updated = { ...initial, calories: 500, protein: null, nutrition_revision: "92500000-0000-0000-0000-000000000002" };
    mockList.data = [updated];
    view.rerender(<MealLogger sidebar />);
    expect(summary()).toHaveTextContent("保存後842不明");
    expect(button("追記して保存")).toBeDisabled();
    fireEvent.click(button("最新の記録を確認しました"));
    fireEvent.click(button("追記して保存"));
    await waitFor(() => expect(saveDailyLog).toHaveBeenCalledTimes(2));
    const calls = (saveDailyLog as jest.Mock).mock.calls;
    expect(calls[1][0].nutritionOperation.expectedRevision).toBe(updated.nutrition_revision);
    expect(calls[1][0].nutritionOperation.requestId).not.toBe(calls[0][0].nutritionOperation.requestId);
  });
});
it("選択した日の保存後の見込みを追記・置換・取り消しに合わせる", () => {
  mockList.data = [{ ...existing, calories: 420, nutrition_status: "draft", nutrition_revision: "92500000-0000-0000-0000-000000000001" }];
  mockDay.data = null;
  const goals = { goalCalories: 2200, proteinTarget: 152, fatTarget: 60, carbsTarget: 263 };
  render(<MealLogger sidebar goals={goals} />);
  const panel = () => screen.getByRole("region", { name: "設定目標と残量" });
  expect(panel()).toHaveTextContent("残り 1,780 kcal");
  fireEvent.click(button("食品を追加"));
  fireEvent.click(button("テスト食品を追加"));
  expect(panel()).toHaveTextContent("保存後の見込み");
  expect(panel()).toHaveTextContent("残り 1,438 kcal");
  fireEvent.click(button("一日分を置換"));
  expect(panel()).toHaveTextContent("残り 1,858 kcal");
  fireEvent.click(button("削除"));
  expect(panel()).toHaveTextContent("残り 1,780 kcal");
  fireEvent.click(button("食事合計を消去する"));
  expect(panel()).toHaveTextContent("消去");
  fireEvent.click(button("食事合計を元に戻す"));
  edit("日付", "2020-01-01");
  expect(panel()).toHaveTextContent("2020-01-01");
  expect(panel()).toHaveTextContent("未入力");
});

describe("カートに未追加の一時食品", () => {
  const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
  const draft = [
    [/^食品名/, "試作"], ["数量（任意・表示のみ）", "100"], ["カロリー (kcal)", "185"],
    ["たんぱく質 (g)", "10"], ["脂質 (g)", "5"], ["炭水化物 (g)", "25"],
  ] as const;
  const fill = () => {
    tab("一時");
    for (const [label, value] of draft) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  };
  const expectDraft = (filled: boolean) => {
    for (const [label, value] of draft) {
      expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe(filled ? value : "");
    }
  };

  beforeEach(() => {
    mockList.data = [{ ...existing, nutrition_status: "draft", nutrition_revision: "92500000-0000-0000-0000-000000000001" }];
    mockDay.data = null;
  });

  it("単品・セットや開閉を経ても保持し、日付変更の破棄でだけ消す", () => {
    render(<MealLogger sidebar foodEntry />);
    fill();
    tab("単品");
    tab("セット");
    tab("一時");
    expectDraft(true);
    fireEvent.click(button("食品を追加"));
    edit("日付", "2020-01-01");
    fireEvent.click(button("編集を続ける"));
    fireEvent.click(button("食品を追加"));
    tab("一時");
    expectDraft(true);
    expect(button("保存")).toBeDisabled();
    edit("日付", "2020-01-01");
    fireEvent.click(button("破棄して日付を変更"));
    expectDraft(false);
    edit("日付", existing.log_date);
    expect(screen.queryByRole("dialog")).toBeNull();
    expectDraft(false);
  });

  it("未追加の内容だけでもシートを閉じる前に確認し、破棄後と空欄では確認しない", () => {
    render(<MobileMealLoggerSheet />);
    const open = () => {
      fireEvent.click(button("食事・体重を記録する"));
      fireEvent.click(button("食品を追加"));
    };
    open();
    fill();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(button("編集を続ける"));
    expectDraft(true);
    tab("単品");
    fireEvent.click(button("食事ログを閉じる"));
    fireEvent.click(button("破棄して閉じる"));
    open();
    tab("一時");
    expectDraft(false);
    fireEvent.click(button("食事ログを閉じる"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("他の記録だけを保存したときも未追加の一時食品を合算せず、シートを自動で閉じない", async () => {
    jest.useFakeTimers();
    try {
      const close = jest.fn();
      render(<MealLogger sidebar foodEntry onSaveSuccess={close} />);
      fill();
      edit("メモ", "メモのみ");
      await act(async () => { fireEvent.click(button("保存")); });
      expect(saveDailyLog).toHaveBeenCalledWith(expect.objectContaining({
        note: "メモのみ", calories: undefined, protein: undefined, fat: undefined, carbs: undefined,
      }));
      act(() => jest.advanceTimersByTime(2000));
      expect(close).not.toHaveBeenCalled();
      expectDraft(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("追加後は空に戻り、保存結果の確認でも1件分だけ同じ操作IDで送る", async () => {
    (saveDailyLog as jest.Mock).mockResolvedValueOnce({ ok: false, reason: "unknown" })
      .mockResolvedValueOnce({ ok: true, alreadyApplied: true });
    render(<MealLogger sidebar foodEntry />);
    fill();
    fireEvent.click(button("一時食品として追加"));
    tab("単品");
    tab("一時");
    expectDraft(false);
    fireEvent.click(button("追記して保存"));
    fireEvent.click(await screen.findByRole("button", { name: "同じ内容で保存結果を確認" }));
    await waitFor(() => expect(mockList.mutate).toHaveBeenCalledTimes(1));
    const calls = (saveDailyLog as jest.Mock).mock.calls;
    expect(calls[0][0]).toMatchObject({
      calories: 185, protein: 10, fat: 5, carbs: 25,
      nutritionOperation: { mode: "append", requestId: expect.any(String) },
    });
    expect(calls[1][0]).toEqual(calls[0][0]);
    expect(button("保存")).toBeDisabled();
  });
});
