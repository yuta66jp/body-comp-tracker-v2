/**
 * SettingsForm UI 結合テスト
 *
 * テスト戦略:
 * - saveSettings (server action) を jest.mock() でモックし、ネットワーク依存を排除する
 * - lucide-react はアイコン名を持つ span に差し替えてレンダリングを単純化する
 * - jest.useFakeTimers() と userEvent の競合を避けるため、ボタン操作は fireEvent を使う
 *
 * 検証内容:
 * 1. 保存成功: saveSettings が { ok: true } を返すとき「保存しました」が表示される
 * 2. 保存失敗（バリデーションエラー）: { ok: false } を返すとき「保存に失敗しました」とフィールドエラーが表示される
 * 3. 保存中: ボタンが無効化され「保存中...」が表示される
 */

// @jest-environment jest-environment-jsdom

import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

// saveSettings server action をモック
jest.mock("@/app/settings/actions", () => ({
  saveSettings: jest.fn(),
}));

// lucide-react をシンプルな span に差し替えてアイコンのレンダリングを安定させる
jest.mock("lucide-react", () => ({
  Save: () => <span data-testid="icon-save" />,
  CheckCircle2: () => <span data-testid="icon-check" />,
  AlertCircle: () => <span data-testid="icon-alert" />,
  Loader2: () => <span data-testid="icon-loader" />,
  ChevronDown: () => <span data-testid="icon-chevron-down" />,
}));

// MonthlyGoalPlanSection はこのテストのスコープ外なのでモックする
jest.mock("@/components/settings/MonthlyGoalPlanSection", () => ({
  MonthlyGoalPlanSection: () => null,
}));

import { saveSettings } from "@/app/settings/actions";
import { SettingsForm } from "@/components/settings/SettingsForm";
import type { SaveSettingsResult } from "@/app/settings/actions";
import type { Setting } from "@/lib/supabase/types";

const mockSaveSettings = saveSettings as jest.MockedFunction<
  (input: Parameters<typeof saveSettings>[0]) => Promise<SaveSettingsResult>
>;

/** テスト用の最小限の Setting[] 初期値 */
const emptySettings: Setting[] = [];

describe("項目ごとの保存", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSaveSettings.mockResolvedValue({ ok: true });
  });
  afterEach(() => { jest.useRealTimers(); });

  function changeAge() {
    render(<SettingsForm initialSettings={emptySettings} />);
    fireEvent.change(screen.getByPlaceholderText("30"), { target: { value: "31" } });
    return screen.getByRole("button", { name: "身体情報を保存" });
  }

  it("未設定の性別と活動係数を初期保存せず、選択を戻せる", () => {
    render(<SettingsForm initialSettings={emptySettings} />);
    expect(screen.getByRole("radio", { name: "未設定" })).toBeChecked();
    expect(screen.getByLabelText(/活動係数.*1.2〜2.5/)).toHaveValue(null);
    expect(screen.getByLabelText(/活動係数.*1.2〜2.5/)).toHaveAccessibleDescription(/1.55/);
    fireEvent.click(screen.getByRole("radio", { name: "女性" }));
    expect(screen.getByRole("radio", { name: "女性" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "未設定" }));
    expect(screen.queryByRole("button", { name: /保存/ })).toBeNull();
    expect(mockSaveSettings).not.toHaveBeenCalled();
  });

  it("初期状態と入力を戻したときは保存を表示しない", () => {
    render(<SettingsForm initialSettings={emptySettings} />);
    expect(screen.queryByRole("button", { name: /保存/ })).toBeNull();
    const age = screen.getByPlaceholderText("30");
    fireEvent.change(age, { target: { value: "31" } });
    fireEvent.change(age, { target: { value: "" } });
    expect(screen.queryByRole("button", { name: /保存/ })).toBeNull();
  });

  it("目標だけ保存し、年齢は下書きのまま取り消せる", async () => {
    changeAge();
    fireEvent.change(screen.getByPlaceholderText("2000"), { target: { value: "2300" } });
    fireEvent.click(screen.getByRole("button", { name: "摂取目標を保存" }));
    await screen.findByText("摂取目標を保存しました");
    expect(mockSaveSettings).toHaveBeenCalledTimes(1);
    expect(mockSaveSettings).toHaveBeenCalledWith({ group: "macro", values: { target_calories_kcal: "2300" } });
    expect(screen.getByPlaceholderText("30")).toHaveValue(31);
    fireEvent.click(screen.getByRole("button", { name: "取り消す" }));
    expect(screen.getByPlaceholderText("30")).toHaveValue(null);
    expect(screen.getByPlaceholderText("2000")).toHaveValue(2300);
  });

  it("保存済みの値を取り消しの基準にし、通知を消す", async () => {
    jest.useFakeTimers();
    const button = changeAge();
    await act(async () => { fireEvent.click(button); });
    expect(screen.getByText("身体情報を保存しました")).toBeInTheDocument();
    act(() => { jest.advanceTimersByTime(2100); });
    expect(screen.queryByText("身体情報を保存しました")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("30"), { target: { value: "32" } });
    fireEvent.click(screen.getByRole("button", { name: "取り消す" }));
    expect(screen.getByPlaceholderText("30")).toHaveValue(31);
  });

  it("該当項目の検証エラーを表示する", async () => {
    mockSaveSettings.mockResolvedValueOnce({ ok: false, error: "入力値が不正です", errors: [
      { field: "age", message: "年齢を確認してください" },
      { field: "activity_factor", message: "1.2〜2.5で入力してください" },
    ] });
    fireEvent.click(changeAge());
    await screen.findByText("年齢を確認してください");
    expect(screen.getByText("1.2〜2.5で入力してください")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("保存に失敗しました");
  });

  it("ラベルと修正欄を関連づけ、閉じた欄のエラーへ移動する", async () => {
    mockSaveSettings.mockResolvedValueOnce({ ok: false, error: "値を確認してください",
      errors: [{ field: "target_calories_kcal", message: "500〜6000 kcalで入力してください" }] });
    render(<SettingsForm initialSettings={emptySettings} />);
    const calories = screen.getByLabelText(/目標カロリー/);
    fireEvent.change(calories, { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "摂取目標を保存" }));
    await waitFor(() => expect(calories).toHaveFocus());
    expect(calories).toHaveAccessibleDescription("500〜6000 kcalで入力してください");
    expect(calories).toHaveAttribute("aria-invalid", "true");
  });

  it("通信失敗と認証切れの後も再入力せずに再試行できる", async () => {
    mockSaveSettings.mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ ok: false, reason: "auth_required", error: "ログインし直してください" });
    const save = changeAge();
    fireEvent.click(save);
    await screen.findByText(/もう一度お試しください/);
    fireEvent.click(save);
    await screen.findByText("ログインし直してください");
    expect(screen.getByLabelText(/年齢/)).toHaveValue(31);
    fireEvent.click(save);
    await screen.findByText("身体情報を保存しました");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("送信中は保存と同じグループの入力を止める", async () => {
    mockSaveSettings.mockImplementationOnce(() => new Promise<SaveSettingsResult>(() => {}));
    const button = changeAge();
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    fireEvent.click(button);
    expect(mockSaveSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByPlaceholderText("30")).toBeDisabled();
    expect(screen.getByPlaceholderText("2000")).toBeEnabled();
    expect(button).toHaveTextContent("保存中...");
  });
});

// ─── シナリオ 4: PFC kcal 整合性警告 ────────────────────────────────────────

describe("SettingsForm — PFC kcal 整合性警告", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  /**
   * target_protein_g / target_fat_g / target_carbs_g / target_calories_kcal を
   * 持つ Setting[] を生成するヘルパー。
   * PFC 由来 kcal = P×4 + F×9 + C×4。
   */
  function makeMacroSettings(
    protein: number,
    fat: number,
    carbs: number,
    calories: number
  ): Setting[] {
    return [
      { key: "target_protein_g",     value_num: protein,  value_str: null, updated_at: null },
      { key: "target_fat_g",         value_num: fat,      value_str: null, updated_at: null },
      { key: "target_carbs_g",       value_num: carbs,    value_str: null, updated_at: null },
      { key: "target_calories_kcal", value_num: calories, value_str: null, updated_at: null },
    ];
  }

  // 基準値: P=150g, F=60g, C=200g → 150×4 + 60×9 + 200×4 = 1940 kcal

  it("差分が閾値以内（100 kcal）のとき警告が表示されない", () => {
    // target: 2040 → |2040 - 1940| = 100 ≤ 100 → 警告なし
    render(<SettingsForm initialSettings={makeMacroSettings(150, 60, 200, 2040)} />);
    expect(screen.queryByText(/入力値をご確認ください/)).not.toBeInTheDocument();
  });

  it("差分が閾値超過（101 kcal 以上）のとき警告が表示される", () => {
    // target: 2100 → |2100 - 1940| = 160 > 100 → 警告あり
    render(<SettingsForm initialSettings={makeMacroSettings(150, 60, 200, 2100)} />);
    expect(screen.getByText(/入力値をご確認ください/)).toBeInTheDocument();
  });

  it("警告メッセージに目標カロリー・PFC由来kcal・差分が含まれる", () => {
    // target: 2100, PFC: 1940, diff: 160
    render(<SettingsForm initialSettings={makeMacroSettings(150, 60, 200, 2100)} />);
    const warning = screen.getByText(/入力値をご確認ください/);
    expect(warning.textContent).toContain("2100");
    expect(warning.textContent).toContain("1940");
    expect(warning.textContent).toContain("160");
  });

  it("2,200 kcalのPFCと比較して100と101の境界と大小を判別する", () => {
    const { rerender } = render(<SettingsForm initialSettings={makeMacroSettings(150, 60, 265, 2300)} />);
    expect(screen.queryByText(/入力値をご確認ください/)).toBeNull();
    rerender(<SettingsForm initialSettings={makeMacroSettings(150, 60, 265, 2301)} />);
    expect(screen.getByText(/目標カロリーが101 kcal/)).toBeInTheDocument();
    rerender(<SettingsForm initialSettings={makeMacroSettings(150, 60, 265, 2099)} />);
    expect(screen.getByText(/PFCの熱量が101 kcal/)).toBeInTheDocument();
  });

  it("旧目標の反映を取り消せて、保存失敗後も再試行でき、成功後はカロリーのみを更新する", async () => {
    mockSaveSettings.mockResolvedValueOnce({ ok: false, error: "保存できません" }).mockResolvedValue({ ok: true });
    const old = { key: "goal_calories", value_num: 2150, value_str: null, updated_at: null };
    render(<SettingsForm group="macro" initialSettings={[old, ...makeMacroSettings(150, 60, 265, 2200).slice(0, 3)]} />);
    const input = screen.getByPlaceholderText("2000");
    fireEvent.click(screen.getByRole("button", { name: "旧目標を入力欄に反映" }));
    expect(input).toHaveValue(2150);
    fireEvent.click(screen.getByRole("button", { name: "取り消す" }));
    expect(input).toHaveValue(null);
    expect(mockSaveSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("旧目標を入力欄に反映"));
    fireEvent.click(screen.getByRole("button", { name: "摂取目標を保存" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("保存できません");
    expect(screen.getByText(/栄養ページのみ/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "摂取目標を保存" }));
    await screen.findByText("摂取目標を保存しました");
    expect(mockSaveSettings).toHaveBeenLastCalledWith({ group: "macro", values: { target_calories_kcal: "2150" } });
    expect(screen.queryByText(/栄養ページのみ/)).toBeNull();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "摂取目標を保存" }));
    await screen.findByText(/栄養ページのみ/);
    expect(input).toHaveValue(null);
  });

  it("反映中に新しい現行目標を取得したらそちらを優先して保存対象から外す", () => {
    const old = { key: "goal_calories", value_num: 2150, value_str: null, updated_at: null };
    const { rerender } = render(<SettingsForm initialSettings={[old]} />);
    fireEvent.click(screen.getByText("旧目標を入力欄に反映"));
    rerender(<SettingsForm initialSettings={[old, ...makeMacroSettings(150, 60, 265, 2200)]} />);
    expect(screen.getByPlaceholderText("2000")).toHaveValue(2200);
    expect(screen.queryByText("摂取目標を保存")).toBeNull();
  });

  it("旧目標のみなら栄養での利用を説明し、新しい入力欄には転記しない", () => {
    const old = { key: "goal_calories", value_num: 2150, value_str: null, updated_at: null };
    const { rerender } = render(<SettingsForm initialSettings={[old]} />);
    expect(screen.getByText(/旧目標の2,150 kcal/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("2000")).toHaveValue(null);
    rerender(<SettingsForm initialSettings={[old, ...makeMacroSettings(150, 60, 265, 2200)]} />);
    expect(screen.queryByText(/旧目標/)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("2000"), { target: { value: "" } });
    expect(screen.getByText(/保存後、栄養ページでは旧目標/)).toBeInTheDocument();
  });

  it("PFC が未入力のとき警告が表示されない", () => {
    // calories のみ入力 → PFC 由来 kcal が null → 警告なし
    const settings: Setting[] = [
      { key: "target_calories_kcal", value_num: 2000, value_str: null, updated_at: null },
    ];
    render(<SettingsForm initialSettings={settings} />);
    expect(screen.queryByText(/入力値をご確認ください/)).not.toBeInTheDocument();
  });

  it("target_calories_kcal が未入力のとき警告が表示されない", () => {
    // PFC のみ入力 → calories が NaN → 警告なし
    const settings: Setting[] = [
      { key: "target_protein_g", value_num: 150, value_str: null, updated_at: null },
      { key: "target_fat_g",     value_num: 60,  value_str: null, updated_at: null },
      { key: "target_carbs_g",   value_num: 200, value_str: null, updated_at: null },
    ];
    render(<SettingsForm initialSettings={settings} />);
    expect(screen.queryByText(/入力値をご確認ください/)).not.toBeInTheDocument();
  });

  it("警告が表示されていても保存ボタンが有効のまま（保存をブロックしない）", () => {
    mockSaveSettings.mockResolvedValue({ ok: true });
    render(<SettingsForm initialSettings={makeMacroSettings(150, 60, 200, 2100)} />);
    expect(screen.getByText(/入力値をご確認ください/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("2000"), { target: { value: "2101" } });
    const saveButton = screen.getByRole("button", { name: /保存/ });
    expect(saveButton).not.toBeDisabled();
  });

  it("入力変更で警告表示がリアルタイムに更新される", () => {
    // 初期: target=2100, PFC=1940 → 差分 160 → 警告あり
    render(<SettingsForm initialSettings={makeMacroSettings(150, 60, 200, 2100)} />);
    expect(screen.getByText(/入力値をご確認ください/)).toBeInTheDocument();

    // target_calories_kcal を 1940 に変更 → 差分 0 → 警告消える
    const calInput = screen.getByPlaceholderText("2000") as HTMLInputElement;
    fireEvent.change(calInput, { target: { value: "1940" } });
    expect(screen.queryByText(/入力値をご確認ください/)).not.toBeInTheDocument();
  });
});

// ─── シナリオ 5: フォームの初期値反映 ──────────────────────────────────────

describe("SettingsForm — 初期値の反映", () => {
  it("initialSettings の数値フィールドがフォームに反映される", () => {
    const settings: Setting[] = [
      { key: "goal_weight", value_num: 60.5, value_str: null, updated_at: null },
      { key: "age",         value_num: 28,   value_str: null, updated_at: null },
    ];

    render(<SettingsForm initialSettings={settings} />);

    // season lifecycle管理のgoal_weightは通常設定フォームで直接編集しない
    expect(screen.queryByPlaceholderText("58.5")).not.toBeInTheDocument();

    // age の input に 28 が反映されていることを確認する
    const ageInput = screen.getByPlaceholderText("30") as HTMLInputElement;
    expect(ageInput.value).toBe("28");
  });

  it("season lifecycle管理の文字列フィールドは通常設定フォームに表示しない", () => {
    const settings: Setting[] = [
      { key: "current_season", value_num: null, value_str: "2026_TokyoNovice", updated_at: null },
    ];

    render(<SettingsForm initialSettings={settings} />);

    expect(screen.queryByPlaceholderText("2026_TokyoNovice")).not.toBeInTheDocument();
  });
});
