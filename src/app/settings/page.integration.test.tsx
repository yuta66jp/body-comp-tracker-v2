// @jest-environment jest-environment-jsdom

import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Season } from "@/lib/domain/season";

const mockRefresh = jest.fn();
let mockSeason: Season | null;
let mockHeight: string;

jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("@/app/settings/seasonActions", () => ({
  startOrSwitchSeason: jest.fn(),
  endSeason: jest.fn(),
  updateSeasonGoal: jest.fn(),
  updateSeasonPlanStart: jest.fn(),
  saveSeasonPlanOverrides: jest.fn(),
}));
jest.mock("@/app/settings/actions", () => ({ saveSettings: jest.fn() }));
jest.mock("@/lib/queries/seasons", () => ({
  ...jest.requireActual("@/lib/queries/seasons"),
  fetchSeasons: jest.fn(async () => ({ kind: "ok", data: mockSeason ? [mockSeason] : [] })),
}));
jest.mock("@/lib/queries/settings", () => ({
  fetchSettingsRows: jest.fn(async () => ({ kind: "ok", data: [{ key: "height_cm", value_num: Number(mockHeight), value_str: null }] })),
}));
jest.mock("@/lib/queries/dailyLogs", () => ({
  fetchDailyLogsForSettings: jest.fn(async () => ({ kind: "ok", data: [{ log_date: "2026-09-05", weight: 67.8 }] })),
}));
jest.mock("@/lib/supabase/server", () => ({ getCurrentUser: async () => null }));
jest.mock("@/lib/googleHealth/status", () => ({ buildGoogleHealthNotConnectedStatus: () => ({}) }));
jest.mock("@/lib/utils/date", () => ({ ...jest.requireActual("@/lib/utils/date"), toJstDateStr: () => "2026-09-05" }));
jest.mock("@/components/ui/PageShell", () => ({ PageShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
jest.mock("@/components/settings/ThemeSection", () => ({ ThemeSection: () => null }));
jest.mock("@/components/settings/GoogleHealthSection", () => ({ GoogleHealthSection: () => null }));
jest.mock("@/components/settings/ExportSection", () => ({ ExportSection: () => null }));
jest.mock("@/components/settings/ImportSection", () => ({ ImportSection: () => null }));

import { resolveSettingPage } from "@/components/settings/SettingsMenu";
import SettingsPage from "./page";
import { saveSettings } from "./actions";
import { updateSeasonGoal, updateSeasonPlanStart } from "./seasonActions";
import { fetchSettingsRows } from "@/lib/queries/settings";
import { fetchDailyLogsForSettings } from "@/lib/queries/dailyLogs";
import { fetchSeasons } from "@/lib/queries/seasons";

const initialSeason: Season = {
  id: 20,
  userId: "11111111-1111-1111-1111-111111111111",
  name: "2027_Bulk",
  phase: "Bulk",
  startDate: "2026-08-29",
  startWeight: 69.2,
  targetDate: "2027-02-14",
  targetWeight: 73,
  status: "active",
  endDate: null,
  endWeight: null,
  monthlyPlanStartDate: "2026-09-01",
  monthlyPlanStartMonth: "2026-09",
  monthlyPlanStartWeight: 68,
  monthlyPlanOverrides: [],
  monthlyPlanSnapshot: null,
  createdAt: "2026-08-29T00:00:00Z",
  updatedAt: "2026-09-05T00:00:00Z",
};

function expectSingleSections() {
  expect(screen.getAllByRole("region", { name: "シーズン設定" })).toHaveLength(1);
  expect(screen.queryAllByRole("region", { name: "月別目標" })).toHaveLength(mockSeason ? 1 : 0);
  expect(screen.getAllByRole("heading", { name: "身体情報と活動係数" })).toHaveLength(1);
}

describe("SettingsPageの通常設定の読み込み", () => {
  const failure = { kind: "error", message: "offline" } as const;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSeason = { ...initialSeason };
    mockHeight = "170";
    jest.mocked(saveSettings).mockResolvedValue({ ok: true });
  });

  it("今日終了した場合は翌日の開始を案内し、終了日の訂正先を示す", async () => {
    jest.mocked(fetchSeasons).mockResolvedValueOnce({
      kind: "ok", data: [{ ...initialSeason, status: "completed", endDate: "2026-09-05" }],
    });
    render(await SettingsPage());
    expect(screen.getByRole("button", { name: "シーズンを開始" })).toBeDisabled();
    expect(screen.getByText(/最短の開始日は2026-09-06です。/)).toHaveTextContent("本日は開始できません");
    expect(screen.getByRole("link", { name: "シーズン比較" })).toHaveAttribute("href", "/history");
  });

  it("増量開始前を除き、入力中の食事を日付と値付きで案内する", async () => {
    const meal = { calories: 420, nutrition_status: "draft", weight: 69, had_bowel_movement: true, work_mode: null, training_type: null } as const;
    jest.mocked(fetchDailyLogsForSettings).mockResolvedValueOnce({ kind: "ok", data: [
      { ...meal, log_date: "2026-08-31" }, { ...meal, log_date: "2026-09-04" },
    ] });
    render(await SettingsPage());
    expect(screen.getAllByText(/2026-09-04（420 kcal）/)).toHaveLength(2);
    expect(screen.queryByText(/2026-08-31（420 kcal）/)).not.toBeInTheDocument();
  });

  it("取得失敗時は送信手段を残さず、再取得後に年齢だけ変えると他の7項目を維持する", async () => {
    const { rerender } = render(await SettingsPage());
    fireEvent.change(screen.getByPlaceholderText("170"), { target: { value: "180" } });
    jest.mocked(fetchSettingsRows).mockResolvedValueOnce(failure);
    rerender(await SettingsPage());
    expect(screen.getAllByText(/設定データの取得中にエラー/)[0]).toHaveTextContent("再読み込み");
    expect(screen.queryByPlaceholderText("30")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "身体情報を保存" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "目標を変更" })).toBeEnabled();
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(saveSettings).not.toHaveBeenCalled();

    const values = {
      height_cm: 174, age: 31, activity_factor: 1.55, target_calories_kcal: 2200,
      target_protein_g: 150, target_fat_g: 60, target_carbs_g: 265,
    };
    jest.mocked(fetchSettingsRows).mockResolvedValueOnce({
      kind: "ok",
      data: [
        ...Object.entries(values).map(([key, value_num]) => ({ key, value_num, value_str: null, updated_at: null })),
        { key: "sex", value_str: "male", value_num: null, updated_at: null },
      ],
    });
    rerender(await SettingsPage());
    expect(screen.getByPlaceholderText("170")).toHaveValue(174);
    expect(screen.getByPlaceholderText("30")).toHaveValue(31);
    fireEvent.change(screen.getByPlaceholderText("30"), { target: { value: "32" } });
    fireEvent.click(screen.getByRole("button", { name: "身体情報を保存" }));
    await screen.findByText("身体情報を保存しました");
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledWith({ group: "profile", values: { age: "32" } });
  });

  it("記録の取得失敗と正常0件は区別し、取得できれば判定を再開する", async () => {
    jest.mocked(fetchDailyLogsForSettings).mockResolvedValueOnce(failure);
    const { rerender } = render(await SettingsPage());
    expect(screen.getByText(/記録を取得できませんでした/)).toBeInTheDocument();
    expect(screen.queryByText(/まだ記録がありません|直近14日で確認が必要な日/)).toBeNull();
    expect(screen.getByRole("button", { name: "次のシーズンを開始" })).toBeDisabled();
    fireEvent.click(screen.getAllByText("再読み込み")[0]!);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    jest.mocked(fetchDailyLogsForSettings).mockResolvedValueOnce({ kind: "ok", data: [] });
    rerender(await SettingsPage());
    expect(screen.getByText(/まだ記録がありません/)).toBeInTheDocument();
    expect(screen.queryByText(/直近14日で確認が必要な日/)).toBeNull();
    rerender(await SettingsPage());
    expect(screen.queryByText(/まだ記録がありません/)).toBeNull();
    expect(screen.getByRole("button", { name: /CSVの書き出し/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /CSVの取り込み/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^記録の確認 / }));
    expect(screen.getByText(/直近14日で確認が必要な日/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("記録とCSVの一覧に戻る"));
    expect(screen.getByRole("button", { name: /CSVの取り込み/ })).toBeInTheDocument();
  });

  it.each([
    ["#settings-heading-macro", "macro"], ["#settings-season", "season"],
    ["?google_health=cancelled#settings-heading-macro", "health"],
    ["#settings-health", "health"], ["#other", null], ["", null],
  ])("設定リンクの行き先を決める %s", (suffix, expected) => {
    expect(resolveSettingPage(new URL("https://example.test/settings" + suffix))).toBe(expected);
  });

  it("直接リンクと履歴移動では見出しに移動し、入力は保持する", async () => {
    history.replaceState(null, "", "/settings#settings-heading-macro");
    render(await SettingsPage());
    await waitFor(() => expect(document.getElementById("detail-macro")).toHaveFocus());
    fireEvent.change(screen.getByPlaceholderText("2000"), { target: { value: "2200" } });
    history.replaceState(null, "", "/settings");
    fireEvent(window, new PopStateEvent("popstate"));
    await waitFor(() => expect(document.getElementById("menu-macro")).toHaveFocus());
    expect(screen.getByPlaceholderText("2000")).toHaveValue(2200);
  });

  it("7つの入口から詳細を切り替えても入力と未保存表示が残る", async () => {
    render(await SettingsPage());
    const nav = within(screen.getByRole("navigation", { name: "設定項目" }));
    expect(nav.getAllByRole("button")).toHaveLength(7);
    const profile = nav.getByRole("button", { name: /身体情報/ });
    fireEvent.click(profile);
    fireEvent.change(screen.getByPlaceholderText("170"), { target: { value: "180" } });
    fireEvent.click(screen.getByRole("button", { name: "設定一覧に戻る" }));
    expect(profile).toHaveTextContent("未保存の変更あり");
    fireEvent.click(nav.getByRole("button", { name: /摂取目標/ }));
    fireEvent.click(profile);
    expect(screen.getByPlaceholderText("170")).toHaveValue(180);
    fireEvent.click(screen.getByRole("button", { name: "取り消す" }));
    expect(profile).not.toHaveTextContent("未保存の変更あり");
  });

  it("正常な0件なら初回登録ができる", async () => {
    jest.mocked(fetchSettingsRows).mockResolvedValueOnce({ kind: "ok", data: [] });
    render(await SettingsPage());
    expect(screen.queryByText(/設定データの取得中にエラー/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("30"), { target: { value: "32" } });
    fireEvent.click(screen.getByRole("button", { name: "身体情報を保存" }));
    await screen.findByText("身体情報を保存しました");
    expect(saveSettings).toHaveBeenCalledWith({ group: "profile", values: { age: "32" } });
  });

  it.each(["ログ", "シーズン"])("%sの取得失敗時も、取得済みの通常設定を明示的に消去できる", async (source) => {
    if (source === "ログ") jest.mocked(fetchDailyLogsForSettings).mockResolvedValueOnce(failure);
    else jest.mocked(fetchSeasons).mockResolvedValueOnce(failure);
    render(await SettingsPage());
    expect(screen.getByPlaceholderText("170")).toHaveValue(170);
    fireEvent.change(screen.getByPlaceholderText("170"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "身体情報を保存" }));
    await screen.findByText("身体情報を保存しました");
    expect(saveSettings).toHaveBeenCalledWith({ group: "profile", values: { height_cm: "" } });
  });
});

describe("SettingsPageのシーズン更新", () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSeason = { ...initialSeason };
    mockHeight = "170";
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.mocked(updateSeasonGoal).mockImplementation(async (input) => {
      mockSeason = {
        ...mockSeason!,
        targetDate: input.targetDate,
        targetWeight: Number(input.targetWeight),
        updatedAt: new Date(Date.parse(mockSeason!.updatedAt) + 1000).toISOString(),
      };
      return { ok: true };
    });
    jest.mocked(updateSeasonPlanStart).mockImplementation(async (input) => {
      mockSeason = { ...mockSeason!, monthlyPlanStartDate: input.planStartDate, monthlyPlanStartWeight: 67.8, updatedAt: "2026-09-05T01:00:00Z" };
      return { ok: true };
    });
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it("設定フォームと同時に描画し、連続保存・再描画後も各カードが1つで最新値を示す", async () => {
    // Pageの実際の兄弟構成を使う。カード単体のrerenderではkeyの衝突を検出できない。
    const { rerender } = render(await SettingsPage());
    expectSingleSections();
    for (const [index, weight] of [72, 71].entries()) {
      fireEvent.click(screen.getByRole("button", { name: "目標を変更" }));
      fireEvent.change(screen.getByLabelText("変更後の目標体重"), { target: { value: String(weight) } });
      fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));
      fireEvent.click(screen.getByRole("button", { name: "目標変更を確定" }));
      await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(index + 1));
      // 保存に伴うRSC再取得を模擬し、同じrootへ更新後のページを反映する。
      rerender(await SettingsPage());
      expectSingleSections();
      for (const name of ["シーズン設定", "月別目標"]) {
        const section = within(screen.getByRole("region", { name }));
        expect(section.getByText(`${weight.toFixed(1)} kg`)).toBeInTheDocument();
        expect(section.queryByText(`${(weight + 1).toFixed(1)} kg`)).not.toBeInTheDocument();
      }
      expect(screen.queryByLabelText("変更後の目標体重")).not.toBeInTheDocument();
      rerender(await SettingsPage());
      expectSingleSections();
    }
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("計画開始日の保存後も身長と摂取目標の入力を保ち、取り消し時に最新値を反映する", async () => {
    const { rerender } = render(await SettingsPage());
    fireEvent.change(screen.getByPlaceholderText("170"), { target: { value: "180" } });
    fireEvent.click(screen.getByRole("button", { name: "目標を変更" }));
    fireEvent.click(screen.getByRole("button", { name: "増量計画開始日" }));
    fireEvent.change(screen.getByLabelText("増量計画開始日"), { target: { value: "2026-09-05" } });
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));
    fireEvent.click(screen.getByRole("button", { name: "開始日変更を確定" }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    mockHeight = "171";
    fireEvent.change(screen.getByPlaceholderText("2000"), { target: { value: "2300" } });
    rerender(await SettingsPage());
    expectSingleSections();
    expect(screen.getByPlaceholderText("170")).toHaveValue(180);
    expect(screen.getByPlaceholderText("2000")).toHaveValue(2300);
    expect(screen.getByText("増量計画開始日を更新しました")).toBeInTheDocument();
    expect(saveSettings).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("region", { name: "身体情報と活動係数" })).getByText("取り消す"));
    expect(screen.getByPlaceholderText("170")).toHaveValue(171);
    expect(screen.getByText("2026-09-05 ／ 67.8 kg")).toBeInTheDocument();
    expect(screen.queryByLabelText("増量計画開始日")).not.toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("今月の計画を概要に表示し、期限月では最終目標だけにする", async () => {
    const { rerender } = render(await SettingsPage());
    expect(screen.getByText("今月末の目標")).toBeInTheDocument();
    expect(screen.getByText("2026-09-30")).toBeInTheDocument();
    mockSeason = { ...initialSeason, targetDate: "2026-09-30" };
    rerender(await SettingsPage());
    expect(screen.queryByText("今月末の目標")).toBeNull();
    expect(screen.getByText("2026-09-30まで")).toBeInTheDocument();
  });

  it("編集中の再選択は入力を保ち、操作の変更では破棄を選べる", async () => {
    render(await SettingsPage());
    fireEvent.click(screen.getByText("目標を変更"));
    const weight = screen.getByLabelText("変更後の目標体重");
    fireEvent.change(weight, { target: { value: "72" } });
    fireEvent.click(screen.getByRole("button", { name: "最終目標" }));
    expect(screen.getByLabelText("変更後の目標体重")).toHaveValue(72);
    fireEvent.click(screen.getByText("シーズン管理"));
    fireEvent.click(screen.getByRole("button", { name: "シーズンを終了" }));
    fireEvent.click(screen.getByText("編集を続ける"));
    expect(weight).toHaveValue(72);
    fireEvent.click(screen.getByRole("button", { name: "シーズンを終了" }));
    fireEvent.click(screen.getByText("変更を破棄"));
    expect(screen.queryByLabelText("変更後の目標体重")).toBeNull();
  });

  it("未開始・開始・別シーズン・終了の切り替えでも各セクションは1つだけ表示する", async () => {
    mockSeason = null;
    const { rerender } = render(await SettingsPage());
    expectSingleSections();
    for (const season of [initialSeason, { ...initialSeason, id: 21, name: "2027_Cut", phase: "Cut" as const, targetWeight: 65 }, null]) {
      mockSeason = season;
      rerender(await SettingsPage());
      expectSingleSections();
      if (season) {
        expect(screen.getByText(season.name)).toBeInTheDocument();
      } else {
        expect(screen.getByText("進行中のシーズンはありません。")).toBeInTheDocument();
        expect(screen.queryByText("2027_Cut")).not.toBeInTheDocument();
      }
    }
    expect(consoleError).not.toHaveBeenCalled();
  });
});
