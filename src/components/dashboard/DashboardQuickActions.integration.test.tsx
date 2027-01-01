// @jest-environment jest-environment-jsdom

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import type { GoogleHealthStatusSnapshot } from "@/lib/googleHealth/status";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));

jest.mock("@/components/meal/MealLogger", () => ({
  MealLogger: ({ onSaveSuccess, initialDate }: { onSaveSuccess: () => void; initialDate?: string }) => (
    <div>
      <span>入力日 {initialDate}</span>
      <button type="button" onClick={onSaveSuccess}>
        保存する
      </button>
    </div>
  ),
}));

import { DashboardLayout } from "./DashboardLayout";
import { LogsAndSummaryTabs } from "./LogsAndSummaryTabs";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import { DashboardQuickActions } from "./DashboardQuickActions";

const ACTIVITY_SCOPE = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
const HEALTH_METRICS_SCOPE = "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly";
const SLEEP_SCOPE = "https://www.googleapis.com/auth/googlehealth.sleep.readonly";
const REQUIRED_SCOPES = [ACTIVITY_SCOPE, HEALTH_METRICS_SCOPE, SLEEP_SCOPE];

function makeStatus(
  overrides: Partial<GoogleHealthStatusSnapshot> = {},
): GoogleHealthStatusSnapshot {
  return {
    status: "connected",
    requiredScopes: REQUIRED_SCOPES,
    grantedScopes: REQUIRED_SCOPES,
    missingScopes: [],
    lastCheckedAt: "2026-06-05T23:00:00.000Z",
    lastSyncAt: null,
    lastErrorCode: null,
    ...overrides,
  };
}

describe("DashboardQuickActions", () => {
  it("食事・体重記録と Google Health 同期を同じアクション行に表示する", () => {
    render(<DashboardQuickActions googleHealthStatus={makeStatus()} />);

    expect(screen.getByRole("button", { name: "食事・体重を記録する" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Google Health 同期" })).toBeInTheDocument();
  });
});
const goals = { goalCalories: 2200, proteinTarget: 152, fatTarget: 60, carbsTarget: 263 };
const date = "2026-12-29";
const log = { log_date: date, calories: 420, protein: 22, fat: 8, carbs: 65, nutrition_status: "draft" as const };
const todayMeal = { date, log, failed: false, canAppend: true };

describe("今日の食事", () => {
  beforeEach(() => { jest.useFakeTimers().setSystemTime(new Date("2026-12-29T04:00:00Z")); });
  afterEach(() => { jest.useRealTimers(); });

  it("摂取済みの表示と、丸め前の量から計算した残り・超過を区別する", () => {
    const intake = { ...log, calories: 20.8, protein: 0.8, fat: 0.000001, carbs: 0, nutrition_status: "confirmed" as const };
    render(<DashboardLayout todayMeal={{ ...todayMeal, log: intake }}
      goals={{ goalCalories: 21, proteinTarget: 1, fatTarget: 0, carbsTarget: 0 }}
      googleHealthStatus={makeStatus()}><div /></DashboardLayout>);
    expect(screen.getByText("<1")).toBeVisible();
    expect(screen.getByText("残り 0.2 g")).toBeVisible();
    expect(screen.getByText("<0.1 g 超過")).toBeVisible();
    expect(screen.getByText("達成")).toBeVisible();
    expect(screen.getByText("0.8 g / 1 g")).toBeInTheDocument();
  });

  it("上部の日付とタブは同じカレンダーを使い、年越し・日別の記録と復帰先を保つ", () => {
    const logs = [log, { ...log, log_date: "2027-01-01" }].map(item => ({
      ...item, weight: 70.5, training_type: null, work_mode: null, had_bowel_movement: false,
    } as DashboardDailyLog));
    render(<DashboardLayout todayMeal={todayMeal} goals={goals} googleHealthStatus={makeStatus()}>
      <LogsAndSummaryTabs logs={logs} today={date} monthStats={[]} />
    </DashboardLayout>);
    const opener = screen.getByRole("button", { name: /カレンダーを開く/ });
    fireEvent.click(opener);
    expect(screen.getByRole("tab", { name: "カレンダー" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "カレンダーを閉じる" })).toHaveFocus();
    const day = screen.getByRole("button", { name: "2026年12月29日" });
    fireEvent.click(day);
    expect(day).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("420 kcal ・ 入力中")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "日付の詳細を閉じる" }));
    expect(day).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "2026年12月30日" }));
    expect(screen.getByText(/この日の体重・食事の記録はありません/)).toBeVisible();
    const add = screen.getByRole("button", { name: "この日に記録" });
    fireEvent.click(add);
    expect(screen.getByText("入力日 2026-12-30")).toBeVisible();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(add).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "2026年12月31日" }), { key: "ArrowRight" });
    const future = screen.getByRole("button", { name: "2027年1月1日" });
    expect(future).toHaveFocus();
    fireEvent.click(future);
    expect(screen.getByText("420 kcal ・ 予定")).toBeVisible();
    const edit = screen.getByRole("button", { name: "この日を編集" });
    fireEvent.click(edit);
    expect(screen.getByText("入力日 2027-01-01")).toBeVisible();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    expect(edit).toHaveFocus();
    expect(future).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "食事を追記" }));
    expect(screen.getByText("入力日 2026-12-29")).toBeVisible();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("1,780")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "前月" }));
    expect(screen.queryByText("420 kcal ・ 予定")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "カレンダーを閉じる" }));
    expect(opener).toHaveFocus();
    fireEvent.click(screen.getByRole("tab", { name: "カレンダー" }));
    fireEvent.click(screen.getByRole("button", { name: "翌月" }));
    expect(screen.getByRole("button", { name: "2027年1月1日" })).toBeVisible();
  });

  it("当日の設定残量を示し、1操作で記録を開き、閉じると同じボタンに戻る", () => {
    const view = render(<DashboardQuickActions todayMeal={todayMeal} goals={goals} googleHealthStatus={makeStatus()} />);
    expect(screen.getByText("1,780")).toBeVisible();
    for (const amount of [130, 52, 198]) expect(screen.getByText(`残り ${amount} g`)).toBeVisible();
    const trigger = screen.getByRole("button", { name: "食事を追記" });
    fireEvent.click(trigger);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    expect(trigger).toHaveFocus();
    view.rerender(<DashboardQuickActions todayMeal={{ ...todayMeal, log: {
      ...log, calories: 770, protein: 42, fat: 14, carbs: 119, nutrition_status: "confirmed",
    } }} goals={goals} googleHealthStatus={makeStatus()} />);
    expect(screen.getByText("1,430")).toBeVisible();
    expect(screen.getByText("確定済み")).toBeVisible();
    expect(screen.getByText("残り 110 g")).toBeVisible();
  });

  it.each([null, { ...log, calories: null }, { ...log, log_date: "2026-12-28" }, { ...log, log_date: "2026-12-30" }])(
    "食事がなければ当日以外で補わず記録を案内する", row => {
      render(<DashboardQuickActions todayMeal={{ ...todayMeal, log: row }} goals={{ ...goals, goalCalories: null }} googleHealthStatus={makeStatus()} />);
      expect(screen.getByRole("button", { name: "食事を記録" })).toBeVisible();
      expect(screen.queryByText("1,780")).toBeNull();
      expect(screen.getByRole("link", { name: "設定で摂取目標を入力" })).toHaveAttribute("href", "/settings#settings-heading-macro");
    }
  );

  it("一部の目標や実績が不明なとき他の残量を維持し、旧DBでは追記を案内しない", () => {
    render(<DashboardQuickActions todayMeal={{ ...todayMeal, canAppend: false, log: { ...log, fat: null, nutrition_status: null } }}
      goals={{ ...goals, proteinTarget: null }} googleHealthStatus={makeStatus()} />);
    fireEvent.click(screen.getByText("PFC内訳"));
    expect(screen.getByText("22 g / 未設定")).toBeVisible();
    expect(screen.getByText("不明 / 60 g")).toBeVisible();
    expect(screen.getByText("残り 198 g")).toBeVisible();
    expect(screen.getByRole("link", { name: "設定で摂取目標を入力" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "食事を追記" })).toBeNull();
  });

  it("設定目標と摂取量を開閉し、超過・達成・置換後の残りを区別する", () => {
    const card = (calories: number) => <DashboardQuickActions todayMeal={{ ...todayMeal, log: { ...log, calories } }}
      goals={goals} googleHealthStatus={makeStatus()} />;
    const view = render(card(2300));
    expect(screen.getByText("超過")).toBeVisible();
    expect(screen.getByText("22 g / 152 g")).not.toBeVisible();
    fireEvent.click(screen.getByText("PFC内訳"));
    expect(screen.getByText("22 g / 152 g")).toBeVisible();
    expect(screen.getByText("8 g / 60 g")).toBeVisible();
    expect(screen.getByText("65 g / 263 g")).toBeVisible();
    view.rerender(card(2200));
    expect(screen.getByText("達成")).toBeVisible();
    view.rerender(card(350));
    expect(screen.getByText("1,850")).toBeVisible();
  });

  it("ログや設定の取得失敗を未設定と取り違えない", () => {
    const view = render(<DashboardQuickActions todayMeal={todayMeal} goals={null} googleHealthStatus={makeStatus()} />);
    expect(screen.getByText(/設定目標を取得できません/)).toBeVisible();
    expect(screen.queryByText("設定で摂取目標を入力")).toBeNull();
    view.rerender(<DashboardQuickActions todayMeal={{ ...todayMeal, failed: true }} goals={goals} googleHealthStatus={makeStatus()} />);
    expect(screen.getByText(/今日の記録を取得できません/)).toBeVisible();
    expect(screen.queryByText("1,780")).toBeNull();
  });

  it.each([false, true])("初回と再開時は入力を優先する %s", returning => {
    render(<DashboardQuickActions googleHealthStatus={makeStatus()} goals={{ ...goals, goalCalories: null }}
      todayMeal={{ ...todayMeal, log: null, welcome: {
        returning, previous: returning ? { date: "2026-11-14", weight: 71 } : null,
      } }} />);
    expect(screen.getByText(returning ? "今日の記録を再開しましょう" : "最初の体重を記録しましょう")).toBeVisible();
    if (returning) expect(screen.getByText(/2026\/11\/14、71.0 kg/)).toBeVisible();
    expect(screen.queryByText("未入力")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "今日の体重を記録" }));
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("日付が変わったら前日のカードから別日の食事を操作しない", () => {
    render(<DashboardQuickActions todayMeal={todayMeal} goals={goals} googleHealthStatus={makeStatus()} />);
    jest.setSystemTime(new Date("2026-12-29T15:00:00Z"));
    fireEvent.click(screen.getByRole("button", { name: "食事を追記" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
