// @jest-environment jest-environment-jsdom

import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import DashboardPage from "./page";
import { fetchCareerLogsForDashboard, fetchDashboardDailyLogs, fetchDashboardPredictions } from "@/lib/queries/dailyLogs";
import { getCurrentUser } from "@/lib/supabase/server";
import { fetchEnrichedLogs } from "@/lib/queries/analytics";
import { getGoogleHealthStatusForUser } from "@/lib/googleHealth/status";
import { fetchSeasons } from "@/lib/queries/seasons";
import { fetchSettings } from "@/lib/queries/settings";
import { mapToAppSettings } from "@/lib/domain/settings";
import type { Season } from "@/lib/domain/season";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import { dateRangeStr } from "@/lib/utils/date";
import { KpiCards } from "@/components/dashboard/KpiCards";
import { GoalNavigator } from "@/components/dashboard/GoalNavigator";
import { ForecastChart } from "@/components/charts/ForecastChart";

// 品質・週次・月別表示は実装を通し、DBと無関係な画面部品だけを分離する。
jest.mock("@/lib/queries/weeklyForecasts", () => ({ fetchHomeWeeks: jest.fn(async () => ({ kind: "ok", data: [] })) }));
jest.mock("@/lib/queries/dailyLogs", () => ({
  fetchDashboardDailyLogs: jest.fn(),
  fetchDashboardPredictions: jest.fn(async () => ({ kind: "ok", data: [] })),
  fetchCareerLogsForDashboard: jest.fn(async () => []),
}));
jest.mock("@/lib/queries/seasons", () => ({
  ...jest.requireActual("@/lib/queries/seasons"),
  fetchSeasons: jest.fn(),
}));
jest.mock("@/lib/queries/settings", () => ({ fetchSettings: jest.fn() }));
jest.mock("@/lib/queries/analytics", () => ({
  fetchEnrichedLogs: jest.fn(async () => ({ rows: [], availability: { status: "unavailable" } })),
}));
jest.mock("@/lib/queries/googleHealthDailyMetrics", () => ({
  fetchGoogleHealthDailyMetricsForRange: jest.fn(async () => ({ kind: "ok", data: [] })),
}));
jest.mock("@/lib/supabase/server", () => ({ getCurrentUser: jest.fn(async () => ({ id: "test-user" })) }));
jest.mock("@/lib/googleHealth/status", () => ({
  getGoogleHealthStatusForUser: jest.fn(async () => ({ status: "not_connected" })),
}));
jest.mock("@/components/dashboard/DashboardLayout", () => ({
  DashboardLayout: ({ children, header, weightCard }: { children: React.ReactNode; header: React.ReactNode; weightCard?: React.ReactNode }) => <>{header}{weightCard}{children}</>,
}));
jest.mock("@/components/dashboard/KpiCards", () => ({ KpiCards: jest.fn(() => null) }));
jest.mock("@/components/dashboard/GoalNavigator", () => ({ GoalNavigator: jest.fn(() => null) }));
jest.mock("@/components/charts/ForecastChart", () => ({ ForecastChart: jest.fn(() => null) }));

const season: Season = {
  id: 1,
  userId: "test-user",
  name: "Bulk test",
  phase: "Bulk",
  startDate: "2026-08-29",
  startWeight: 70,
  targetDate: "2026-09-30",
  targetWeight: 71,
  status: "active",
  endDate: null,
  endWeight: null,
  monthlyPlanStartDate: "2026-08-29",
  monthlyPlanStartMonth: "2026-08",
  monthlyPlanStartWeight: 70,
  monthlyPlanOverrides: [],
  monthlyPlanSnapshot: null,
  createdAt: "2026-08-29T00:00:00Z",
  updatedAt: "2026-08-29T00:00:00Z",
};

function makeLogs(startDate = "2026-08-24"): DashboardDailyLog[] {
  return dateRangeStr(startDate, "2026-08-30").map((log_date) => ({
    id: `log-${log_date}`,
    log_date,
    created_at: null,
    weight: 70,
    calories: 2000,
    protein: 140,
    fat: 60,
    carbs: 220,
    had_bowel_movement: true,
    work_mode: "office",
    training_type: "chest",
    is_cheat_day: false,
    is_refeed_day: false,
    is_eating_out: false,
    is_travel_day: false,
    is_tanning_day: false,
    is_posing_day: false,
    updated_at: "2026-08-30T00:00:00Z",
  }));
}

describe("DashboardPageの認証・予測表示・週次品質集計", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-08-30T03:00:00Z"));
    jest.mocked(fetchSettings).mockResolvedValue({ kind: "ok", data: mapToAppSettings([]) });
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [season] });
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: makeLogs() });
  });

  afterEach(() => { jest.useRealTimers(); });

  it("前日までの集計は対象日と待機理由を表示し、当日分取得後のみ収支を示す", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [] });
    const estimate = (log_date: string) => jest.mocked(fetchEnrichedLogs).mockResolvedValueOnce({
      availability: { status: "fresh", lastUpdatedDate: "2026-08-30", staleDays: null },
      rows: [{ log_date, weight_sma7: 70, tdee_estimated: 2650, avg_tdee_14d: 2650 }],
      updatedAt: "2026-08-30T01:00:00Z",
    });
    estimate("2026-08-29");
    const view = render(await DashboardPage());
    fireEvent.click(screen.getByText("直近7日", { selector: "summary span" }));
    expect(screen.getByText(/8\/29 時点の推定結果です。本日分は集計待ち/)).toBeVisible();
    expect(screen.queryByText("-650 kcal/日")).toBeNull();
    estimate("2026-08-30");
    view.rerender(await DashboardPage());
    expect(screen.getByText("8/30 時点の推定です。")).toBeVisible();
    expect(screen.getByText("-650 kcal/日")).toBeVisible();
  });

  it("旧カロリー目標のみなら適用先を案内し、現行値を取得すると案内が消える", async () => {
    const legacy = { key: "goal_calories", value_num: 2150, value_str: null };
    const old = mapToAppSettings([legacy]);
    expect(old.goalCalories).toBeNull();
    jest.mocked(fetchSettings).mockResolvedValue({ kind: "ok", data: old });
    const view = render(await DashboardPage());
    expect(screen.getByText(/旧目標の2,150 kcalは栄養ページのみ/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /摂取目標の設定/ })).toHaveAttribute("href", "/settings#settings-macro");
    jest.mocked(fetchSettings).mockResolvedValue({ kind: "ok", data: mapToAppSettings([
      legacy, { key: "target_calories_kcal", value_num: 2200, value_str: null },
    ]) });
    view.rerender(await DashboardPage());
    expect(screen.queryByText(/旧目標/)).toBeNull();
  });

  it("栄養分析と同様に期間外の記録と未来の予定を含めず7暦日で集計する", async () => {
    jest.setSystemTime(new Date("2026-12-29T14:59:59Z"));
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [] });
    const data = dateRangeStr("2026-12-22", "2026-12-30")
      .filter(date => date !== "2026-12-25")
      .map(log_date => ({
        ...makeLogs()[0]!, id: log_date, log_date,
        calories: log_date === "2026-12-22" || log_date === "2026-12-30" ? 2800 : 2100,
      }));
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data });
    render(await DashboardPage());
    const summary = screen.getByText("直近7日", { selector: "summary span" }).closest("summary")!;
    expect(summary).toHaveTextContent("12/23〜12/29");
    expect(summary).toHaveTextContent("2,100 kcal集計6日");
    expect(summary).not.toHaveTextContent("確定6日");
    const period = screen.getByText("2026-12-23〜2026-12-29");
    expect(period).not.toBeVisible();
    fireEvent.click(summary);
    expect(period).toBeVisible();
    expect(GoalNavigator).not.toHaveBeenCalled();
    const nutrition = screen.getByText("集計6日（確定0日・旧記録6日）");
    expect(nutrition).toBeVisible();
    expect(nutrition.parentElement?.parentElement).toHaveTextContent("カロリー2,100kcal");
    fireEvent.click(summary);
    expect(period).not.toBeVisible();
  });

  it.each([null, 8])("減量初日の目標と試算には以前の所属%sの記録を混ぜない", async prior => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [{
      ...season, phase: "Cut", startDate: "2026-08-30", targetDate: "2026-10-30", targetWeight: 79,
    }] });
    const data = makeLogs("2026-08-17").map(log => log.log_date === "2026-08-30"
      ? { ...log, season_id: season.id, weight: 80, calories: 2250 }
      : { ...log, season_id: prior, weight: 78.8 });
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data });
    render(await DashboardPage());
    const kpi = jest.mocked(KpiCards).mock.calls[0]![0];
    expect(kpi.goalReachResult.status).toBe("no_data");
    expect(kpi.logs).toHaveLength(14);
    expect(jest.mocked(GoalNavigator).mock.calls[0]![0]).toMatchObject({
      metrics: { weight_7d_avg: 80, weekly_rate_kg: null }, avgCalories: 2250,
    });
    expect(screen.getByText(/今季の測定は直近14日で1日/)).toBeVisible();
    expect(screen.queryByText(/大会目標の範囲内/)).toBeNull();
  });

  it("減量の7日平均が70.143kgで目標70kgなら到達済みと週次の停滞を併記しない", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [{
      ...season, phase: "Cut", targetDate: "2026-09-06", targetWeight: 70,
    }] });
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok",
      data: makeLogs("2026-08-17").map(log => ({ ...log, weight: 70.143 })),
    });
    render(await DashboardPage());
    expect(jest.mocked(KpiCards).mock.calls[0]![0].goalReachResult.status).toBe("achieved");
    expect(screen.getByText(/大会目標の範囲内/)).toBeVisible();
    expect(screen.queryByText(/停滞疑い|停滞中/)).toBeNull();
  });

  it.each([["2026-08-30", 70], ["2026-08-31", 66]] as const)(
    "日本時間 %s までの体重だけを現在値・月の比較・最小値に使う", async (today, weight) => {
      jest.setSystemTime(new Date(today + "T01:00:00+09:00"));
      const data = makeLogs();
      data.push({ ...data.at(-1)!, log_date: "2026-08-31", weight: 66, season_id: season.id });
      jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data });
      render(await DashboardPage());
      expect(jest.mocked(KpiCards).mock.calls[0]![0].currentWeight).toBe(weight);
      const nav = jest.mocked(GoalNavigator).mock.calls[0]![0];
      expect(jest.mocked(KpiCards).mock.calls[0]![0].measuredOn).toBe(today);
      expect(nav.comparisonDate).toBe(today);
      expect(nav.currentMonthMinWeight).toBe(weight);
      expect(nav.monthlyGoalProgress?.comparisonWeight).toBe(weight);
    },
  );

  it.each([
    ["2026-08-23", false], ["2026-08-24", true], ["2026-08-31", false],
  ] as const)("直近7日の境界と予定のみ %s", async (log_date, active) => {
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: [
      { ...makeLogs()[0]!, log_date, nutrition_status: "draft" },
    ] });
    render(await DashboardPage());
    expect(KpiCards).toHaveBeenCalledTimes(active ? 1 : 0);
    expect(screen.getByRole("tab", { name: "カレンダー" })).toBeInTheDocument();
    if (!active) expect(screen.queryByText(/データ品質/)).toBeNull();
  });

  it("未ログイン時は予測を含むダッシュボードのデータ取得を開始しない", async () => {
    jest.mocked(getCurrentUser).mockResolvedValueOnce(null);

    const page = await DashboardPage();

    expect(fetchDashboardPredictions).not.toHaveBeenCalled();
    expect(fetchDashboardDailyLogs).not.toHaveBeenCalled();
    expect(fetchSettings).not.toHaveBeenCalled();
    expect(fetchCareerLogsForDashboard).not.toHaveBeenCalled();
    expect(fetchSeasons).not.toHaveBeenCalled();
    expect(getGoogleHealthStatusForUser).not.toHaveBeenCalled();
    expect(page).toBeNull();
  });

  it("ログイン時は予測を1回取得してグラフに渡し、確認済みの利用者で接続状態を取得する", async () => {
    const predictions = [
      { id: 1, ds: "2026-08-31", yhat: 70.1, model_version: "test", created_at: "2026-08-30T00:00:00Z" },
    ];
    jest.mocked(fetchDashboardPredictions).mockResolvedValueOnce({ kind: "ok", data: predictions });

    render(await DashboardPage());

    expect(getCurrentUser).toHaveBeenCalledTimes(1);
    expect(getGoogleHealthStatusForUser).toHaveBeenCalledWith("test-user");
    expect(fetchDashboardPredictions).toHaveBeenCalledTimes(1);
    expect(ForecastChart).not.toHaveBeenCalled();
    const toggle = screen.getByRole("button", { name: "体重予測を見る" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(jest.mocked(ForecastChart).mock.calls[0]![0].predictions).toEqual(predictions);
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(fetchDashboardPredictions).toHaveBeenCalledTimes(1);
  });

  it("予測なしでも直近の実測と記録の入口を残す", async () => {
    render(await DashboardPage());

    expect(fetchDashboardPredictions).toHaveBeenCalledTimes(1);
    expect(ForecastChart).not.toHaveBeenCalled();
    expect(screen.getByText("現在表示できる体重予測はありません。")).toBeVisible();
    expect(KpiCards).toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: "直近ログ" })).toBeVisible();
  });

  it("取得エラー時は内部エラーを出さず再読み込みを案内する", async () => {
    jest.mocked(fetchDashboardPredictions).mockResolvedValueOnce({ kind: "error", message: "DB error" });
    render(await DashboardPage());
    expect(screen.getByText(/体重予測を取得できません.*再読み込み/)).toBeVisible();
    expect(screen.queryByText(/DB error|predict\.py/)).toBeNull();
    expect(KpiCards).toHaveBeenCalled();
    expect(ForecastChart).not.toHaveBeenCalled();
  });

  it("Bulk開始2日目はシーズン前を未入力・減点にせず、増量ペースは判定待ちのまま", async () => {
    render(await DashboardPage());

    expect(screen.queryByText(/が未入力/)).not.toBeInTheDocument();
    expect(screen.getByText("品質 100/100（今シーズン2日分）")).toBeInTheDocument();
    expect(screen.getByText("判定待ち")).toBeInTheDocument();
    expect(screen.getByText(/最短で2026-09-11から判定できます/)).toBeInTheDocument();
    expect(screen.getByText("100 / 100")).toBeInTheDocument();
    const kpi = jest.mocked(KpiCards).mock.calls[0]![0];
    const nav = jest.mocked(GoalNavigator).mock.calls[0]![0];
    expect(kpi.bulkPlanPace).toBe(nav.bulkPlanPace);
    expect(nav.bulkPlanPace).toMatchObject({ state: "data_insufficient", dataInsufficientReason: "season_start", currentWeightDays: 2, previousWeightDays: 0 });
    expect(kpi.logs.map((log) => log.log_date)).toEqual(["2026-08-29", "2026-08-30"]);
  });

  it("増量計画開始日前のシーズンログをBulk週次評価から除外する", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({
      kind: "ok",
      data: [{
        ...season,
        monthlyPlanStartDate: "2026-08-30",
        monthlyPlanStartMonth: "2026-08",
      }],
    });
    render(await DashboardPage());

    expect(screen.getByText("品質 100/100（今シーズン1日分）")).toBeInTheDocument();
    expect(jest.mocked(GoalNavigator).mock.calls[0]![0].bulkPlanPace).toMatchObject({
      currentWeightDays: 1,
      previousWeightDays: 0,
      earliestEvaluationDate: "2026-09-12",
    });
  });

  it("Bulkの現在体重とナビ基準体重にも旧シーズンの記録を混ぜない", async () => {
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: makeLogs()
      .filter((log) => log.log_date < season.startDate)
      .map((log) => ({ ...log, weight: 90 })) });
    render(await DashboardPage());
    expect(jest.mocked(KpiCards).mock.calls[0]![0].currentWeight).toBeNull();
    expect(jest.mocked(KpiCards).mock.calls[0]![0].measuredOn).toBeNull();
    expect(jest.mocked(GoalNavigator).mock.calls[0]![0].comparisonDate).toBeNull();
    expect(jest.mocked(GoalNavigator).mock.calls[0]![0].metrics).toMatchObject({
      current_weight: null, weight_7d_avg: null, weekly_rate_kg: null,
    });
  });

  it("Bulk週次品質だけを限定し、上部のデータ品質は直近7日のまま", async () => {
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: makeLogs("2026-08-29") });
    render(await DashboardPage());

    expect(screen.queryByText(/が未入力/)).not.toBeInTheDocument();
    expect(screen.getByText("品質 100/100（今シーズン2日分）")).toBeInTheDocument();
    expect(screen.getByText("0 / 100")).toBeInTheDocument();
  });

  it("開始日以降に2日未記録なら実際の欠損・減点を表示する", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({
      kind: "ok",
      data: [{ ...season, startDate: "2026-08-28", monthlyPlanStartDate: "2026-08-28" }],
    });
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: makeLogs("2026-08-30") });
    render(await DashboardPage());

    expect(screen.getByText("体重 2 日 / カロリー 2 日 が未入力")).toBeInTheDocument();
    expect(screen.getByText("品質 58/100（今シーズン3日分）")).toBeInTheDocument();
  });

  it.each([
    ["weight", 1, "体重 1 日 が未入力", 90],
    ["calories", 1, null, 95],
    ["calories", 2, "カロリー 2 日 が未入力", 90],
  ] as const)("Bulkでも%sの%d日欠損に対する既存の警告閾値を維持する", async (field, missingDays, warning, score) => {
    const logs = makeLogs("2026-08-29").map((log, index) => index < missingDays ? { ...log, [field]: null } : log);
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: logs });
    render(await DashboardPage());

    if (warning) {
      expect(screen.getByText(warning)).toBeInTheDocument();
    } else {
      expect(screen.queryByText(/が未入力/)).not.toBeInTheDocument();
    }
    expect(screen.getByText(`品質 ${score}/100（今シーズン2日分）`)).toBeInTheDocument();
  });

  it("Bulkの評価対象日が0日なら未評価を表示する", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({
      kind: "ok",
      data: [{ ...season, startDate: "2026-08-31", monthlyPlanStartDate: "2026-08-31" }],
    });
    render(await DashboardPage());

    expect(screen.getByText("品質 未評価（今シーズン0日分）")).toBeInTheDocument();
    expect(screen.queryByText(/品質 100/)).not.toBeInTheDocument();
    expect(screen.queryByText(/が未入力/)).not.toBeInTheDocument();
  });

  it("入力中は低カロリー判定から除外し、確定した異常値と重複の日付を区別する", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [] });
    const logs = makeLogs();
    const today = logs.at(-1)!;
    const draft = { ...today, calories: 420, nutrition_status: "draft" as const };
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: [
      ...logs.slice(0, -2), { ...logs.at(-2)!, calories: 380, nutrition_status: "confirmed", weight: 75 }, draft, draft,
    ] });
    render(await DashboardPage());
    fireEvent.click(screen.getByText("食事入力中 1日"));
    expect(screen.getByText(/入力中の食事は減点せず/)).toHaveTextContent("2026-08-30（420 kcal）");
    expect(screen.getByText(/摂取カロリーが低め/)).toHaveTextContent("2026-08-29");
    expect(screen.getByText(/記録の重複/)).toHaveTextContent("2026-08-30");
    expect(screen.getAllByText(/体重の急変/).length).toBeGreaterThan(0);
  });

  it("Cutは同一期間の点数を一度だけ表示し、開くと項目別の日数が分かる", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [{ ...season, phase: "Cut", targetWeight: 69 }] });
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: makeLogs("2026-08-29") });
    render(await DashboardPage());

    expect(screen.queryByText("品質 0/100")).toBeNull();
    const check = screen.getByText("未入力の5項目を確認");
    expect(screen.getByText("体重の未入力 5日")).not.toBeVisible();
    fireEvent.click(check);
    expect(screen.getByText("体重の未入力 5日")).toBeVisible();
    expect(screen.getByText("カロリーの未入力 5日")).toBeVisible();
    expect(screen.queryByText(/今シーズン.*日分/)).not.toBeInTheDocument();
    expect(screen.getByText("0 / 100")).toBeInTheDocument();
  });
});

describe("DashboardPageの月別シーズン表示", () => {
  const completed: Season = {
    ...season, id: 6, name: "2026_KantoClassBy", phase: "Cut",
    startDate: "2026-03-01", endDate: "2026-08-23", status: "completed",
  };
  const active = { ...season, name: "2027_offSeason" };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-08-30T03:00:00Z"));
    jest.mocked(fetchSettings).mockResolvedValue({ kind: "ok", data: mapToAppSettings([]) });
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [completed, active] });
    jest.mocked(fetchCareerLogsForDashboard).mockResolvedValue([]);
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({
      kind: "ok",
      data: makeLogs("2026-06-01").map((log) => ({
        ...log,
        season_id: log.log_date <= "2026-08-23" ? completed.id : log.log_date >= "2026-08-29" ? active.id : null,
      })),
    });
  });

  afterEach(() => { jest.useRealTimers(); });

  it("共通の日別詳細で同日履歴の有無によらず日次ログの所属を優先する", async () => {
    const logs = makeLogs("2026-08-27");
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: logs.map((log, i) => ({
      ...log, season_id: [null, 100, completed.id, active.id][i]!,
    })) });
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [
      { ...completed, endDate: "2026-08-29" }, { ...active, startDate: "2026-08-30" },
    ] });
    jest.mocked(fetchCareerLogsForDashboard).mockResolvedValue([
      { log_date: "2026-08-30", season: "変更前の名称", target_date: "2026-09-30" },
    ]);
    render(await DashboardPage());
    const panel = within(screen.getByRole("tabpanel"));
    fireEvent.click(panel.getByRole("button", { name: "全4件を表示" }));
    for (const [i, name] of ["未所属", "所属不明", completed.name, active.name].entries()) {
      const date = panel.getByText(logs[i]!.log_date);
      fireEvent.click(date.closest("details")!.querySelector("summary")!);
      expect(date).toBeVisible();
      expect(date.parentElement).toHaveTextContent(name);
    }
    expect(panel.queryByText("変更前の名称")).toBeNull();
    expect(fetchCareerLogsForDashboard).not.toHaveBeenCalled();
  });

  it("シーズンを取得できないときは所属名を推測しない", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "error", message: "DB error" });
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: [
      { ...makeLogs().at(-1)!, season_id: active.id },
    ] });
    render(await DashboardPage());
    expect(within(screen.getByRole("tabpanel")).getByText("所属取得失敗")).toBeInTheDocument();
  });

  async function renderMonthly() {
    render(await DashboardPage());
    fireEvent.click(screen.getByRole("tab", { name: "月別" }));
    return within(screen.getByRole("tabpanel")).getAllByRole("table")[0]!;
  }

  it("今月と翌月の予定があっても行動実績は今日までの3カ月を集計し、カレンダーには予定が残る", async () => {
    jest.setSystemTime(new Date("2027-01-30T03:00:00Z"));
    const sample = makeLogs()[0]!;
    const actual = ["2026-11-01", "2026-12-01", "2027-01-30"].map(log_date => ({ ...sample, log_date }));
    const future = ["2027-01-31", "2027-02-01"].map(log_date => ({
      ...sample, log_date, is_travel_day: true,
    }));
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: [...actual, ...future] });
    await renderMonthly();
    const behavior = within(screen.getByRole("columnheader", { name: "トレーニング" }).closest("table")!);
    expect(behavior.getByText("2026-11")).toBeInTheDocument();
    expect(behavior.getByText("2026-12")).toBeInTheDocument();
    expect(behavior.getByText("2027-01").closest("tr")).toHaveTextContent("胸1");
    expect(behavior.queryByText("2027-02")).toBeNull();
    expect(behavior.queryByText("旅行")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "カレンダー" }));
    fireEvent.click(screen.getByRole("button", { name: "2027年1月31日" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("2,000 kcal ・ 予定");
  });

  it("6月と7月は終了済みシーズンを表示し、月全体の数値と1か月1行を維持する", async () => {
    const table = await renderMonthly();
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(fetchSeasons).toHaveBeenCalledTimes(1);
    for (const [month, days] of [["2026-06", "30"], ["2026-07", "31"]] as const) {
      const row = within(table).getByText(month).closest("tr")!;
      expect(within(row).getByText(completed.name)).toBeInTheDocument();
      expect(within(row).queryByText(active.name)).not.toBeInTheDocument();
      expect(within(row).getAllByRole("cell").slice(2).map((cell) => cell.textContent)).toEqual([days, "70.0", "70.0", "0.0", `2,000集計${days}日`]);
    }
  });

  it.each([
    ["draft", 300, "1,800集計1日"], ["confirmed", 300, "1,050集計2日"],
    [null, 300, "1,050集計2日"], [null, null, "1,800集計1日"],
  ] as const)("月別平均は食事状態%s・%s kcalで採用日数を更新する", async (state, calories, expected) => {
    const logs = makeLogs("2026-08-29");
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({ kind: "ok", data: [
      { ...logs[0]!, calories: 1800, nutrition_status: "confirmed" },
      { ...logs[1]!, calories, nutrition_status: state },
    ] });
    const row = within(await renderMonthly()).getByText("2026-08").closest("tr")!;
    const cells = within(row).getAllByRole("cell");
    expect(cells[2]).toHaveTextContent("2");
    expect(cells.at(-1)).toHaveTextContent(expected);
  });

  it("8月は複数シーズンと未所属5日を表示する", async () => {
    const table = await renderMonthly();
    const row = within(table).getByText("2026-08").closest("tr")!;
    expect(within(row).getByText(completed.name)).toBeInTheDocument();
    expect(within(row).getByText(active.name)).toBeInTheDocument();
    expect(within(row).getByText("未所属（5日）")).toBeInTheDocument();
    expect(within(row).getAllByRole("cell")[1]).toHaveTextContent(`${completed.name}${active.name}未所属（5日）`);
  });

  it("現在シーズンが変わり旧career_logsの名称が残っていても過去月は保存済み所属を使う", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [completed, { ...active, id: 20, name: "new season" }] });
    jest.mocked(fetchCareerLogsForDashboard).mockResolvedValue([
      { log_date: "2026-06-01", season: "legacy name", target_date: "2026-08-23" },
    ]);
    const table = await renderMonthly();
    const row = within(table).getByText("2026-06").closest("tr")!;
    expect(within(row).getByText(completed.name)).toBeInTheDocument();
    expect(within(row).queryByText(/new season|legacy name/)).not.toBeInTheDocument();
  });

  it("全記録が未所属の月もシーズン欄を表示し、未入力日を数えない", async () => {
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({
      kind: "ok", data: [{ ...makeLogs()[0]!, log_date: "2026-06-15", season_id: null }],
    });
    const table = await renderMonthly();
    expect(within(table).getByRole("columnheader", { name: "シーズン" })).toBeInTheDocument();
    expect(within(table).getByText("未所属")).toBeInTheDocument();
    expect(within(table).queryByText(active.name)).not.toBeInTheDocument();
    expect(within(within(table).getAllByRole("row")[1]!).getAllByRole("cell")[2]).toHaveTextContent(/^1$/);
  });

  it("参照先不明と未所属を区別する", async () => {
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({
      kind: "ok", data: makeLogs("2026-08-29").map((log, index) => ({ ...log, season_id: index === 0 ? 999 : null })),
    });
    const table = await renderMonthly();
    expect(within(table).getByText("所属不明（1日）")).toBeInTheDocument();
    expect(within(table).getByText("未所属（1日）")).toBeInTheDocument();
    expect(within(table).queryByText(active.name)).not.toBeInTheDocument();
  });

  it("シーズン取得失敗を未所属にせずエラー表示し、月別数値を維持する", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "error", message: "DB error" });
    const table = await renderMonthly();
    expect(screen.getByText(/月別のシーズン名と月次計画は表示できません/)).toBeInTheDocument();
    expect(within(table).getAllByText("取得失敗")).toHaveLength(3);
    expect(within(table).queryByText(/未所属|所属不明/)).not.toBeInTheDocument();
    const row = within(table).getByText("2026-06").closest("tr")!;
    expect(within(row).getAllByRole("cell").slice(2).map((cell) => cell.textContent)).toEqual(["30", "70.0", "70.0", "0.0", "2,000集計30日"]);
  });

  it("進行中シーズンがなくても終了済み所属を表示する", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [completed] });
    const table = await renderMonthly();
    const row = within(table).getByText("2026-07").closest("tr")!;
    expect(within(row).getByText(completed.name)).toBeInTheDocument();
    expect(screen.queryByText(/シーズン情報の取得中にエラー/)).not.toBeInTheDocument();
  });

  it("進行中シーズンの複数件エラーを維持し、月別の確定した所属は表示する", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [completed, active, { ...active, id: 20 }] });
    const table = await renderMonthly();
    expect(screen.getByText("シーズン情報の取得中にエラーが発生しました。月次計画は表示されません。")).toBeInTheDocument();
    expect(within(table).getByText("2026-07").closest("tr")).toHaveTextContent(completed.name);
  });

  it("同名の別シーズンをIDで区別し、開始日を補足する", async () => {
    jest.mocked(fetchSeasons).mockResolvedValue({ kind: "ok", data: [completed, { ...active, name: completed.name }] });
    const table = await renderMonthly();
    const row = within(table).getByText("2026-08").closest("tr")!;
    expect(within(row).getByText(`${completed.name} (${completed.startDate})`)).toBeInTheDocument();
    expect(within(row).getByText(`${completed.name} (${active.startDate})`)).toBeInTheDocument();
  });

  it("所属情報を変えても直近3か月・古い月からの表示順を維持する", async () => {
    jest.mocked(fetchDashboardDailyLogs).mockResolvedValue({
      kind: "ok", data: makeLogs("2026-05-01").map((log) => ({ ...log, season_id: completed.id })),
    });
    const table = await renderMonthly();
    expect(within(table).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[0]?.textContent)).toEqual(["2026-06", "2026-07", "2026-08"]);
  });
});
