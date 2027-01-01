/** @jest-environment jest-environment-jsdom */

import React from "react";
import { render, screen, within } from "@testing-library/react";
import { KpiCards } from "./KpiCards";
import { homeProgress } from "./homeProgress";
import { GoalNavigator } from "./GoalNavigator";
import { WeeklyReviewCard } from "./WeeklyReviewCard";
import { formatBulkChange } from "./bulkPacePresentation";
import { calcBulkWeeklyPlanPace, type BulkWeeklyPlanPace } from "@/lib/utils/bulkWeeklyPlanPace";
import { calcReadiness } from "@/lib/utils/calcReadiness";
import { calcWeeklyReview } from "@/lib/utils/calcWeeklyReview";
import { calcDataQuality } from "@/lib/utils/calcDataQuality";
import { mapToAppSettings } from "@/lib/domain/settings";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import { addDaysStr } from "@/lib/utils/date";
import { calcMonthlyGoalProgress, type MonthlyGoalProgress } from "@/lib/utils/calcMonthlyGoalProgress";

const today = "2026-04-14";
const input = {
  startDate: "2026-04-01",
  startWeight: 75,
  targetDate: "2026-04-30",
  entries: [{ month: "2026-04", targetWeight: 76, requiredDeltaKg: 1, source: "auto_redistributed" as const, actualWeight: null }],
};
const unavailable: MonthlyGoalProgress = {
  hasData: false, monthlyTargetWeight: null, comparisonWeight: null, deltaKg: null,
  daysToMonthEnd: null, weeksToMonthEnd: null, requiredPaceKgPerWeek: null,
  state: "unavailable", hasWarnings: false, dashboardWarningLabel: null,
};

function makeLogs(weeklyGain: number): DashboardDailyLog[] {
  return Array.from({ length: 14 }, (_, i) => ({
    id: `log-${i}`, log_date: `2026-04-${String(i + 1).padStart(2, "0")}`,
    weight: 75 + i * weeklyGain / 7, calories: 2300, protein: 140, fat: 60, carbs: 280,
    had_bowel_movement: true, work_mode: "office", training_type: "chest",
    is_cheat_day: false, is_refeed_day: false, is_eating_out: false, is_travel_day: false,
    is_tanning_day: false, is_posing_day: false, created_at: null, updated_at: `${today}T00:00:00Z`,
  }));
}

function renderPanels({
  logs = makeLogs(0.5),
  pace = calcBulkWeeklyPlanPace({ ...input, logs, today }),
  monthly = unavailable,
  phase = "Bulk",
  deadline = input.targetDate as string | null,
  goal = 76 as number | null,
}: {
  logs?: DashboardDailyLog[];
  pace?: BulkWeeklyPlanPace | null;
  monthly?: MonthlyGoalProgress;
  phase?: string;
  deadline?: string | null;
  goal?: number | null;
} = {}) {
  const settings = { ...mapToAppSettings([]), currentPhase: phase, contestDate: deadline, targetWeight: goal };
  const metrics = calcReadiness(logs, { contest_date: deadline, goal_weight: goal }, today);
  const weekly = calcWeeklyReview(logs, metrics, calcDataQuality(logs, today), { phase, bulkPlanPace: pace });
  render(<>
    <section data-testid="kpi"><KpiCards logs={logs} settings={settings} currentWeight={metrics.current_weight} average={weekly.weight.avg} change={weekly.weight.change}
      goalReachResult={{ status: "projected", date: "2026-04-20", label: "2026-04-20" }} bufferDays={146} bulkPlanPace={pace} /></section>
    <section data-testid="navigator"><GoalNavigator metrics={metrics} phase={phase} goalWeight={goal} contestDate={deadline}
      avgCalories={2300} monthlyGoalProgress={monthly} bulkPlanPace={pace} /></section>
    <section data-testid="weekly"><WeeklyReviewCard data={weekly} phase={phase} /></section>
  </>);
  return { pace, nav: within(screen.getByTestId("navigator")), kpi: within(screen.getByTestId("kpi")) };
}

function metricValue(label: string): Element {
  return within(screen.getByTestId("navigator")).getByText(label).parentElement!.lastElementChild!;
}

describe("月途中の大会日と月末目標", () => {
  it.each([
    ["2026-12-10", 5, "大会日直前", 21, -0.33, "計画内"],
    ["2026-12-14", 1, "大会日直前", 17, -0.41, "計画内"],
    ["2026-12-15", 0, "本日が大会日", 16, -0.44, "計画内"],
    ["2026-12-16", -1, "終了済", 15, -0.47, "計画内"],
    ["2026-12-31", -16, "終了済", 0, null, "再計画推奨"],
  ] as const)("%s は大会日と月末の残日数・ペース・判定を分ける", (date, days, status, monthDays, pace, label) => {
    const contestDate = "2026-12-15";
    const logs = makeLogs(0).map((log, i) => ({ ...log, weight: 71, log_date: addDaysStr(date, i - 13)! }));
    const metrics = calcReadiness(logs, { contest_date: contestDate, goal_weight: 70 }, date);
    const monthly = calcMonthlyGoalProgress({
      contestDate, targetWeight: 70, monthlyPlanStartMonth: "2026-11", monthlyPlanStartWeight: 72,
      monthlyPlanOverrides: [], comparisonWeight: 71, today: date, phase: "Cut",
    });
    expect(metrics.days_to_contest).toBe(days);
    expect(monthly).toMatchObject({ daysToMonthEnd: monthDays, requiredPaceKgPerWeek: pace });
    render(<GoalNavigator metrics={metrics} phase="Cut" goalWeight={70} contestDate={contestDate}
      avgCalories={2300} monthlyGoalProgress={monthly} />);

    expect(screen.getByText(status)).toBeVisible();
    expect(screen.getByText("月末目標の進捗（最新体重）")).toBeVisible();
    expect(screen.getByText(label)).toBeVisible();
    expect(screen.queryByText(/期限まで残り1ヶ月以下/) !== null).toBe(days > 0);
    if (days >= 0 && pace !== null) {
      expect(screen.getByText(/月末までの必要ペース/)).toHaveTextContent(`${pace.toFixed(1)} kg/週`);
      expect(screen.getByText(`(月末まで残り${monthDays}日)`)).toBeVisible();
    } else {
      expect(screen.queryByText(/月末までの必要ペース/)).toBeNull();
    }
  });
});

describe("週次のペースと所見", () => {
  it.each([[0.7, "増加傾向"], [-1.4, "速すぎ"]] as const)("毎週%s kgの方向と速度をそろえる", (gain, label) => {
    renderPanels({ logs: makeLogs(gain), phase: "Cut", goal: 68 });
    const weekly = screen.getByTestId("weekly");
    expect(weekly).toHaveTextContent(label);
    expect(weekly).not.toHaveTextContent(/順調に減量中|横ばい傾向/);
    expect(weekly).toHaveTextContent("直近14日で体重測定14日");
    const metrics = calcReadiness(makeLogs(gain), { contest_date: "2026-09-01", goal_weight: 68 }, today);
    expect(homeProgress(metrics, "Cut", 68)).not.toContain("順調");
    if (gain < 0) expect(homeProgress(metrics, "Cut", 68)).toContain("速すぎ");
  });
  it("シーズンを取得できないときは実測と判定待ちを示す", () => {
    const logs = makeLogs(0.7);
    const data = calcWeeklyReview(logs, calcReadiness(logs, {}, today), calcDataQuality(logs, today),
      { today, phase: null, avgTdee14d: 2700 });
    const { container } = render(<WeeklyReviewCard data={data} phase={null} />);
    expect(container).toHaveTextContent("ペースの判定を保留");
    expect(container).not.toHaveTextContent(/減量方向|増量方向|増加傾向|大会まで|増量ペース/);
  });
});

describe("ホームの期間別の判定", () => {
  const metrics = calcReadiness(makeLogs(0), { contest_date: "2026-05-26", goal_weight: 74.7 }, today);
  it("横ばいと必要ペースへの遅れを区別し、月末の許容幅を示す", () => {
    expect(homeProgress(metrics, "Cut", 74.7)).toContain("横ばい。大会に向けた減量は遅れ気味");
    render(<GoalNavigator phase="Cut" metrics={metrics} goalWeight={74.7} contestDate="2026-05-26"
      avgCalories={2200} monthlyGoalProgress={{ ...unavailable, hasData: true, state: "achieved",
        monthlyTargetWeight: 70.4, comparisonWeight: 70.5, deltaKg: 0.1 }} />);
    expect(screen.getByText("-0.1 kg/2週")).toBeVisible();
    expect(screen.getByText("+0.1 kg")).toBeVisible();
    expect(screen.getByText(/許容幅 \+0.2 kg 以内/)).toBeVisible();
    expect(screen.queryByText("今月達成済")).toBeNull();
  });

  it("未設定、達成、期限、比較に必要な記録不足を分ける", () => {
    expect(homeProgress(metrics, null, null)).toBe("7日平均は横ばい");
    expect(homeProgress(metrics, "Cut", 75)).toContain("大会目標の範囲内");
    expect(homeProgress({ ...metrics, days_to_contest: 0 }, "Cut", 73)).toContain("本日が大会日");
    expect(homeProgress({ ...metrics, days_to_contest: -1 }, "Bulk", 77)).toContain("目標日を過ぎ");
    expect(homeProgress({ ...metrics, weight_change_7d: null, weekly_rate_kg_per_2weeks: null }, "Cut", 73))
      .toMatch(/未算出.*判定待ち/);
    const plan = calcBulkWeeklyPlanPace({ ...input, logs: makeLogs(0), today });
    expect(homeProgress(metrics, "Bulk", 76, plan)).toContain("増量ペースが緩め");
  });
});

describe("Cutの目標達成ナビの摂取量", () => {
  it.each([75.2, 74])("2日だけの測定で75 kgから%s kgになっても提案しない", weight => {
    const logs = makeLogs(0).slice(-2);
    logs[1]!.weight = weight;
    const { nav } = renderPanels({ logs, phase: "Cut", goal: 72, deadline: "2026-06-13" });
    expect(nav.getByText(/測定2日.*保留/)).toBeVisible();
    expect(screen.getByTestId("weekly")).not.toHaveTextContent(/増加傾向|速すぎ|順調に減量/);
    expect(nav.queryByText("必要ペース以上")).toBeNull();
    expect(nav.queryByText(/推奨調整|調整後の試算|kcal.*推奨/)).toBeNull();
  });

  function renderCut(days: number, goalWeight: number, avgCalories: number | null) {
    const contestDate = `2026-04-${14 + days}`;
    const logs = makeLogs(0).map(log => ({ ...log, weight: 70, calories: avgCalories }));
    const metrics = calcReadiness(logs, { contest_date: contestDate, goal_weight: goalWeight }, today);
    render(<GoalNavigator metrics={metrics} phase="Cut" goalWeight={goalWeight} contestDate={contestDate}
      avgCalories={avgCalories} monthlyGoalProgress={unavailable} />);
  }

  it.each([[null, "未設定"], [undefined, "取得失敗"]] as const)("設定 %s は試算で補わない", (goalCalories, label) => {
    const metrics = calcReadiness(makeLogs(0), {}, today);
    render(<GoalNavigator metrics={{ ...metrics, weight_7d_avg: 70, days_to_contest: 14, weekly_rate_kg: -0.2 }}
      phase="Cut" goalWeight={69.5} contestDate="2026-04-28"
      avgCalories={2100} goalCalories={goalCalories} monthlyGoalProgress={unavailable} />);
    expect(screen.getByText("設定中の目標").parentElement).toHaveTextContent(label);
    expect(screen.getByText("調整後の試算").parentElement).toHaveTextContent("2,050");
  });

  it.each([[2100, 6, "2,050"], [2100, 7, "2,050"], [1860, 7, "1,810"]] as const)(
    "平均 %i・確定 %i 日の試算を設定2,200 kcalと区別する", (avgCalories, days, estimate) => {
      const metrics = calcReadiness(makeLogs(0), {}, today);
      render(<GoalNavigator metrics={{ ...metrics, weight_7d_avg: 70, days_to_contest: 14,
        weekly_rate_kg: -0.2, weekly_rate_kg_per_2weeks: -0.4 }} phase="Cut" goalWeight={69.5} contestDate="2026-04-28"
        avgCalories={avgCalories} goalCalories={2200} monthlyGoalProgress={unavailable}
        intakePeriod={{ label: "2026-04-08〜2026-04-14", days, mealDays: { confirmed: days, legacy: 0, draft: 7 - days } }} />);
      expect(screen.getByText("設定中の目標").parentElement).toHaveTextContent("2,200 kcal/日");
      expect(screen.getByText("調整後の試算").parentElement).toHaveTextContent(estimate);
      expect(screen.getByText(/補正 -50 kcal/)).toBeVisible();
      expect(screen.getByText(new RegExp(`確定${days}日`))).toBeVisible();
      expect(screen.getByText(/自動反映されません/)).toBeVisible();
    }
  );

  it.each([[7, 2200], [7, 3100], [8, 2200]])(
    "残り%d日・平均%d kcalで目標が0以下なら理由文も含めて数値を勧めない", (days, calories) => {
      renderCut(days, 67, calories);
      expect(screen.getByText(/大会日と目標体重を見直してください/)).toBeInTheDocument();
      expect(screen.queryByText("推奨調整")).not.toBeInTheDocument();
      expect(screen.queryByText("調整後の試算")).not.toBeInTheDocument();
      expect(screen.queryByText(/kcal\/日/)).not.toBeInTheDocument();
    }
  );

  it.each([0, 7])("達成範囲内で残り%d日は追加減量を提案しない", (days) => {
    renderCut(days, 69.857, 2200);
    expect(screen.getByText("現状維持")).toBeVisible();
    expect(screen.queryByText(/減量必要|推奨調整|調整後の試算|遅いため|停滞/)).toBeNull();
  });

  it("減量目標より1 kg低い状態を遅れ・停滞や追加の調整として扱わない", () => {
    const logs = makeLogs(0).map(log => ({ ...log, weight: 78 }));
    const metrics = calcReadiness(logs, { contest_date: input.targetDate, goal_weight: 79 }, today);
    expect(homeProgress(metrics, "Cut", 79)).toContain("目標を1.0 kg下回っています");
    const { nav } = renderPanels({ logs, phase: "Cut", goal: 79 });
    expect(nav.getByText(/目標を1.0 kg下回っています/)).toBeVisible();
    expect(metricValue("目標との差")).toHaveTextContent("-1.0 kg");
    expect(nav.queryByText("残り")).toBeNull();
    expect(nav.queryByText(/遅れ気味|推奨調整|停滞中|調整後の試算/)).toBeNull();
  });

  it("期限後に調整を提案しない", () => {
    renderCut(-1, 69.857, 2200);
    expect(screen.getByText("終了済")).toBeVisible();
    expect(screen.queryByText(/減量必要|推奨調整|調整後の試算|データ不足のため/)).toBeNull();
  });

  it("残り6日は従来どおりペース算出を見送る", () => {
    renderCut(6, 67, 2200);
    expect(screen.getByText(/ペース算出なし/)).toBeInTheDocument();
    expect(screen.queryByText(/見直してください|kcal\/日/)).not.toBeInTheDocument();
  });

  it("摂取記録がなければ調整量だけを勧めず、記録を案内する", () => {
    renderCut(7, 67, null);
    expect(screen.getByText(/摂取カロリーを記録/)).toBeInTheDocument();
    expect(screen.queryByText(/見直してください|kcal\/日/)).not.toBeInTheDocument();
  });

  it.each([[69.5, "-450 kcal/日", "1,750 kcal/日"], [70, "現状維持", "2,200 kcal/日"]] as const)(
    "通常の目標%s kgでは調整量と試算を表示する", (goal, adjustment, intake) => {
      renderCut(8, goal, 2200);
      expect(screen.getByText(adjustment)).toBeInTheDocument();
      expect(screen.getByText(intake)).toBeInTheDocument();
    }
  );
});

describe("BulkのKPI・目標達成ナビ・週次サマリーの共通判定", () => {
  beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date(`${today}T03:00:00Z`)); });
  afterEach(() => { jest.useRealTimers(); });

  it.each([
    [0.24, "on_plan", "計画内", "emerald"],
    [0.08, "slow", "増量ペースが緩め", "amber"],
    [0.3, "slightly_fast", "やや速い", "amber"],
    [0.5, "over_pace", "増量ペース超過", "rose"],
    [-0.1, "wrong_direction", "増量方向外", "rose"],
  ] as const)("実績前週比%sで3箇所の判定・色を一致させる", (gain, state, label, color) => {
    const { pace, nav, kpi } = renderPanels({ logs: makeLogs(gain) });
    expect(pace?.state).toBe(state);
    for (const panel of ["kpi", "navigator", "weekly"]) {
      expect(within(screen.getByTestId(panel)).getByText(label).className).toContain(`text-${color}-`);
    }
    expect(metricValue("実績ペース")).toHaveTextContent(formatBulkChange(gain));
    expect(metricValue("実績ペース").className).toContain("text-slate-");
    expect(metricValue("計画との差").className).toContain(`text-${color}-`);
    expect(metricValue("計画との差")).toHaveTextContent(formatBulkChange(gain - pace!.plannedChangeKg!));
    expect(kpi.queryByText("目標到達予定")).not.toBeInTheDocument();
    expect(kpi.queryByText(/バッファ/)).not.toBeInTheDocument();
    expect(kpi.queryByText("2026-04-20")).not.toBeInTheDocument();
    expect(kpi.getByText("増量ペース")).toBeInTheDocument();
    expect(nav.queryByText(/先行|遅れ|順調|調整は最小限|現状維持/)).not.toBeInTheDocument();
    expect(nav.queryByText("必要ペース")).not.toBeInTheDocument();
    expect(nav.queryByText("推奨調整")).not.toBeInTheDocument();
    expect(nav.queryByText("調整後の試算")).not.toBeInTheDocument();
  });

  it("14暦日で欠測や未来の予定は描かず、平均と前週比を数値で示す", () => {
    const logs = makeLogs(0).filter((_, i) => i % 2 === 0);
    const { kpi } = renderPanels({ logs: [...logs, { ...logs[0]!, log_date: "2026-04-15", weight: 90 }] });
    const chart = kpi.getByRole("img", { name: /直近14日の実測体重、7件/ });
    expect(chart.querySelectorAll("circle")).toHaveLength(7);
    expect(chart.querySelector("g line")).toBeNull();
    expect(chart).not.toHaveAccessibleName(/90.0kg/);
    expect(kpi.getByText("±0.0 kg")).toBeInTheDocument();
    expect(kpi.getByText("75.0 kg")).toBeInTheDocument();
  });

  it("直近の1件は点で表示し、前週不足は横ばいにしない", () => {
    const { kpi } = renderPanels({ logs: makeLogs(0).slice(-1) });
    expect(kpi.getByRole("img", { name: /直近14日の実測体重/ }).querySelectorAll("circle")).toHaveLength(1);
    expect(kpi.getByText("比較待ち")).toBeInTheDocument();
  });

  it("Bulk現在体重の増加を緑にしない", () => {
    const { kpi } = renderPanels();
    expect(kpi.getByText("直近14日 +0.5 kg/週").parentElement).toHaveClass("text-slate-600");
  });

  it("開始直後は旧シーズンの記録があっても判定待ち・実際の記録日数を表示する", () => {
    const logs = makeLogs(0.5);
    const pace = calcBulkWeeklyPlanPace({ ...input, startDate: "2026-04-13", startWeight: 75.9,
      entries: [{ ...input.entries[0]!, requiredDeltaKg: 0.1 }], logs, today });
    const { nav, kpi } = renderPanels({ logs: logs.slice(-2), pace });
    for (const panel of [nav, kpi]) {
      expect(panel.getByText("判定待ち")).toBeInTheDocument();
      expect(panel.getByText(/今週 2日 \/ 前週 0日/)).toBeInTheDocument();
      expect(panel.getByText(/最短で2026-04-26/)).toBeInTheDocument();
    }
    expect(metricValue("実績ペース")).toHaveTextContent(/^—$/);
    expect(metricValue("計画との差")).toHaveTextContent(/^—$/);
    expect(nav.queryByText(/停滞中|順調|現状維持|kcal\/日/)).not.toBeInTheDocument();
  });

  it("各7日窓が5日未満なら記録不足を表示する", () => {
    const { nav } = renderPanels({ logs: makeLogs(0.5).slice(0, 11) });
    expect(screen.getAllByText("体重記録不足")).toHaveLength(3);
    expect(nav.getByText(/今週 4日 \/ 前週 7日/)).toBeInTheDocument();
    expect(nav.queryByText(/最短で/)).not.toBeInTheDocument();
    expect(metricValue("実績ペース")).toHaveTextContent(/^—$/);
  });

  it("欠損日のある5日対5日の比較でも同じ記録日の計画値を使う", () => {
    const logs = makeLogs(0.24).filter((_, i) => ![0, 1, 12, 13].includes(i));
    const { pace } = renderPanels({ logs });
    expect(pace?.currentWeightDays).toBe(5);
    expect(pace?.previousWeightDays).toBe(5);
    expect(pace?.plannedChangeKg).toBeCloseTo(5 / 29);
    expect(metricValue("計画ペース")).toHaveTextContent("+0.17 kg（前週比）");
  });

  it.each([null, "expired", "invalid"] as const)("計画不備%sは従来の順調判定へフォールバックしない", (kind) => {
    const pace = kind === null ? null : calcBulkWeeklyPlanPace({ ...input, logs: makeLogs(0.5),
      today: kind === "expired" ? "2026-05-01" : today,
      entries: kind === "invalid" ? [{ ...input.entries[0]!, targetWeight: 78, requiredDeltaKg: 3 }] : input.entries,
    });
    const { nav } = renderPanels({ pace, deadline: kind === "expired" ? "2026-04-01" : null, goal: null });
    expect(screen.getAllByText("月次計画を確認")).toHaveLength(3);
    expect(within(screen.getByTestId("weekly")).queryByText(/順調に増量中|摂取カロリーを増やすことを検討/)).not.toBeInTheDocument();
    expect(nav.queryByText(/順調|現状維持|先行/)).not.toBeInTheDocument();
    expect(nav.getByText("目標体重が未設定です")).toBeInTheDocument();
  });

  it.each(["ahead", "over_pace"] as const)("月末目標との差%sと開始直後の判定待ちを混同しない", (state) => {
    const logs = makeLogs(0.5).slice(-2);
    const pace = calcBulkWeeklyPlanPace({ ...input, startDate: "2026-04-13", startWeight: 75.9,
      entries: [{ ...input.entries[0]!, requiredDeltaKg: 0.1 }], logs, today });
    const { nav } = renderPanels({ logs, pace, monthly: {
      ...unavailable, hasData: true, state, comparisonWeight: 76.8, monthlyTargetWeight: 76,
      deltaKg: 0.8, requiredPaceKgPerWeek: -0.4,
    } });
    expect(nav.getByText("判定待ち")).toBeInTheDocument();
    expect(nav.getByText(state === "ahead" ? "月末目標を上回る" : "月末目標を超過")).toBeInTheDocument();
    expect(nav.getByText("月末目標との差（最新体重）")).toBeInTheDocument();
    expect(nav.queryByText("増量ペース超過")).not.toBeInTheDocument();
    expect(nav.queryByText(/先行|月末までの必要ペース/)).not.toBeInTheDocument();
  });

  it("月末目標超過でも週次ペースが計画内なら別の注意を残す", () => {
    const { nav } = renderPanels({ logs: makeLogs(0.24), monthly: {
      ...unavailable, hasData: true, state: "over_pace", deltaKg: 0.8,
      comparisonWeight: 76.8, monthlyTargetWeight: 76,
    } });
    expect(nav.getByText("計画内")).toBeInTheDocument();
    expect(nav.getByText("月末目標を超過")).toBeInTheDocument();
    expect(nav.getByText(/最新体重は月末目標を上回っています/)).toBeInTheDocument();
    expect(nav.queryByText("現状維持")).not.toBeInTheDocument();
  });

  it("Cutの予測・バッファ・14日回帰と数値調整は維持する", () => {
    const { kpi, nav } = renderPanels({ logs: makeLogs(-0.5), phase: "Cut", goal: 73.5 });
    expect(kpi.getByText("目標到達予定")).toBeInTheDocument();
    expect(kpi.getByText("バッファ +146 日")).toHaveClass("text-emerald-600");
    expect(kpi.queryByText("増量ペース")).not.toBeInTheDocument();
    expect(nav.getByText("必要ペース")).toBeInTheDocument();
    expect(metricValue("実績ペース")).toHaveTextContent("-1.0 kg/2週");
    expect(metricValue("実績ペース")).toHaveClass("text-emerald-600");
    expect(nav.getByText("推奨調整")).toBeInTheDocument();
    expect(nav.getByText("調整後の試算")).toBeInTheDocument();
  });

  it("最終目標付近でもBulkのペース超過を目標達成に置き換えない", () => {
    const { nav } = renderPanels({ goal: 75.75, deadline: today });
    expect(nav.getByText("増量ペース超過")).toBeInTheDocument();
    expect(nav.getByText("本日が目標日です")).toBeInTheDocument();
    expect(nav.queryByText("目標達成")).not.toBeInTheDocument();
  });

  it.each([
    [null, "目標日を設定してください"],
    ["2026-04-13", "目標日を過ぎています。設定から目標日・月次計画を確認してください"],
  ])("Bulk目標日%sの案内をペース判定とは別に表示する", (deadline, message) => {
    const { nav } = renderPanels({ deadline, pace: null });
    expect(nav.getByText(message)).toBeInTheDocument();
    expect(nav.getByText("月次計画を確認")).toBeInTheDocument();
  });

  it.each([[null, "—"], [-0.001, "0.00 kg（前週比）"], [-0.2, "-0.20 kg（前週比）"]])(
    "差%sを符号を落とさず丸めて表示する", (value, expected) => {
      expect(formatBulkChange(value as number | null)).toBe(expected);
    }
  );
});
