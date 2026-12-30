/**
 * calcMonthlyGoalProgress.ts
 *
 * Dashboard / GoalNavigator の「今月目標進捗」表示用 selector。
 *
 * #101 の buildMonthlyGoalPlan を使って今月のエントリーを取得し、
 * 現在値との差・月末までの残必要ペース・状態判定を計算する純粋関数群。
 *
 * UI 側で月次ロジックを再実装しないための canonical interface として設計する。
 */

import {
  buildMonthlyGoalPlan,
  MAX_SAFE_MONTHLY_DELTA_KG,
} from "@/lib/utils/monthlyGoalPlan";
import type { MonthlyGoalOverride, MonthlyGoalWarning } from "@/lib/utils/monthlyGoalPlan";
import { calcDaysLeft } from "@/lib/utils/date";
import { resolveMonthlyPlanHistoryAnchor } from "@/lib/utils/monthlyPlanHistory";

// ─── 閾値定数 ─────────────────────────────────────────────────────────────────

/**
 * 月末残必要ペース (kg/週) の "on_track" 判定閾値。
 * 絶対値がこれ以下なら計画内と判定する。
 * 0.5 kg/週 ≈ 月間 2 kg 上限の週次換算の半分。
 */
export const MONTHLY_ON_TRACK_PACE_KG_WEEK = 0.5;
export const GOAL_TOLERANCE = 0.2;

/**
 * 月末残必要ペース (kg/週) の "replan_recommended" 閾値。
 * 絶対値がこれを超えると再計画推奨と判定する。
 * MAX_SAFE_MONTHLY_DELTA_KG / 2 = 1.0 kg/週 (月間 2 kg / 2 週換算)。
 */
export const MONTHLY_REPLAN_PACE_KG_WEEK: number = MAX_SAFE_MONTHLY_DELTA_KG / 2;

// ─── 型定義 ──────────────────────────────────────────────────────────────────

/**
 * 今月目標に対する進捗状態。
 *
 * - achieved          : 現在値が今月目標を達成済み (±0.2 kg 許容)
 * - ahead             : Bulk で目標より 0.2 kg 超〜0.5 kg 先行
 * - over_pace         : Bulk で目標を 0.5 kg 超過
 * - on_track          : 計画内 (残ペース絶対値 ≤ 0.5 kg/週)
 * - slightly_behind   : やや遅れ (残ペース絶対値 0.5〜1.0 kg/週)
 * - replan_recommended: 再計画推奨 (残ペース絶対値 > 1.0 kg/週 or 残り時間なし)
 * - unavailable       : データ不足でプランを構築できない
 */
export type MonthlyProgressState =
  | "achieved"
  | "ahead"
  | "over_pace"
  | "on_track"
  | "slightly_behind"
  | "replan_recommended"
  | "unavailable";

/** 今月目標進捗の計算結果 */
export interface MonthlyGoalProgress {
  /** true = プランを構築でき、各フィールドが有効 */
  hasData: boolean;
  /** 今月末の目標体重 (kg) */
  monthlyTargetWeight: number | null;
  /**
   * 比較値 (kg)。7日平均 優先、なければ最新体重。
   * GoalNavigator の refWeight と同一の値を渡すこと。
   */
  comparisonWeight: number | null;
  /**
   * 差分 (kg) = comparisonWeight − monthlyTargetWeight。
   * Cut: 正 = 遅れ (目標より重い)、負 = 先行 (目標を下回っている)
   * Bulk: 負 = 遅れ (目標より軽い)、正 = 先行 (目標を上回っている)
   */
  deltaKg: number | null;
  /** 今日から月末までの残り日数 (今日が月末なら 0) */
  daysToMonthEnd: number | null;
  /** 月末までの残り週数 (小数)。0 以下の場合は null */
  weeksToMonthEnd: number | null;
  /**
   * 月末までに必要な週あたりペース (kg/週)。
   * Cut: 負値が目標方向、Bulk: 正値が目標方向。
   * null = 残り時間 0 または計算不能。
   */
  requiredPaceKgPerWeek: number | null;
  /** 状態判定 */
  state: MonthlyProgressState;
  /** Dashboard に表示すべき月次計画 warning があるか */
  hasWarnings: boolean;
  /** Dashboard に表示する月次計画 warning 文言。表示対象がなければ null */
  dashboardWarningLabel: string | null;
}

// ─── プライベートヘルパー ─────────────────────────────────────────────────────

/** year, month (1-indexed) の月の日数を返す */
function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * today (YYYY-MM-DD) の月末日を "YYYY-MM-DD" で返す。
 * today の形式が不正な場合は null を返す。
 */
export function getMonthEndDate(today: string): string | null {
  const matched = today.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!matched) return null;
  const year = parseInt(matched[1]!, 10);
  const month = parseInt(matched[2]!, 10);
  if (month < 1 || month > 12) return null;
  const lastDay = daysInMonth(year, month);
  return `${matched[1]}-${matched[2]}-${String(lastDay).padStart(2, "0")}`;
}

/**
 * today から月末までの残り日数を返す。
 * 今日が月末の場合は 0。不正な日付なら null。
 */
export function calcDaysToMonthEnd(today: string): number | null {
  const monthEnd = getMonthEndDate(today);
  if (!monthEnd) return null;
  return calcDaysLeft(today, monthEnd);
}

/**
 * 今月目標に対する状態を判定する。
 *
 * @param deltaKg - comparisonWeight − monthlyTargetWeight
 * @param requiredPaceKgPerWeek - 残必要ペース。null = 残り時間なし
 * @param isCut - Cut フェーズかどうか
 */
function calcMonthlyProgressState(
  deltaKg: number,
  requiredPaceKgPerWeek: number | null,
  isCut: boolean
): MonthlyProgressState {
  // Cut は目標以下を達成済みとする。Bulk は上振れを無制限に達成扱いせず、
  // 計画値からの乖離量に応じて先行・増量ペース超過を分ける。
  if (isCut && deltaKg <= GOAL_TOLERANCE) return "achieved";
  if (!isCut) {
    if (deltaKg > 0.5) return "over_pace";
    if (deltaKg > GOAL_TOLERANCE) return "ahead";
    if (deltaKg >= -GOAL_TOLERANCE) return "achieved";
  }

  // 残り時間なし (月末当日など)
  if (requiredPaceKgPerWeek === null) return "replan_recommended";

  const absPace = Math.abs(requiredPaceKgPerWeek);
  if (absPace <= MONTHLY_ON_TRACK_PACE_KG_WEEK) return "on_track";
  if (absPace <= MONTHLY_REPLAN_PACE_KG_WEEK) return "slightly_behind";
  return "replan_recommended";
}

/**
 * Dashboard の「今月目標進捗」に出す warning 文言を返す。
 *
 * 設定画面は詳細確認用として全 warning を表示するが、Dashboard では
 * 当月以降の再計画・確認につながるものだけを 1 件に絞って表示する。
 */
export function getDashboardMonthlyGoalWarningLabel(
  warnings: MonthlyGoalWarning[],
  today: string
): string | null {
  const todayMonth = today.slice(0, 7);
  const appliesToCurrentOrFutureMonth = (w: MonthlyGoalWarning): boolean =>
    typeof w.month === "string" && w.month >= todayMonth;

  if (
    warnings.some(
      (w) => w.code === "WRONG_DIRECTION" && appliesToCurrentOrFutureMonth(w)
    )
  ) {
    return "⚠ 月次目標の方向を確認";
  }

  if (
    warnings.some(
      (w) => w.code === "HIGH_MONTHLY_DELTA" && appliesToCurrentOrFutureMonth(w)
    )
  ) {
    return "⚠ 月間目標変化量が大きい";
  }

  if (warnings.some((w) => w.code === "DEADLINE_TOO_CLOSE")) {
    return "⚠ 期限まで残り1ヶ月以下";
  }

  return null;
}

// ─── メイン計算関数 ──────────────────────────────────────────────────────────

/**
 * 今月目標に対する進捗を計算する。
 *
 * - #101 の buildMonthlyGoalPlan を使って月次プランを構築し、今月エントリーを取得する
 * - comparisonWeight には呼び出し側で選んだ比較体重を渡す
 *   （Dashboard では最新体重優先で、単日ノイズ込みの実測進捗を見る）
 * - 計画が構築できない場合は hasData: false の fallback を返す (クラッシュしない)
 *
 * @param input.contestDate        - 大会・目標期限 (settings.contestDate)
 * @param input.targetWeight       - 最終目標体重 (settings.targetWeight)
 * @param input.monthlyPlanOverrides - 月次 override リスト (settings.monthlyPlanOverrides)
 * @param input.comparisonWeight   - 今月目標との比較値
 * @param input.today              - 今日の JST 日付 (toJstDateStr() の値)
 * @param input.phase              - "Cut" | "Bulk"
 */
export function calcMonthlyGoalProgress(input: {
  contestDate: string | null;
  targetWeight: number | null;
  monthlyPlanStartMonth: string | null;
  monthlyPlanStartDate?: string | null;
  monthlyPlanStartWeight: number | null;
  monthlyPlanOverrides: MonthlyGoalOverride[] | null;
  comparisonWeight: number | null;
  today: string;
  phase: string;
}): MonthlyGoalProgress {
  const {
    contestDate,
    targetWeight,
    monthlyPlanStartMonth,
    monthlyPlanStartDate,
    monthlyPlanStartWeight,
    monthlyPlanOverrides,
    comparisonWeight,
    today,
    phase,
  } = input;

  const unavailable: MonthlyGoalProgress = {
    hasData: false,
    monthlyTargetWeight: null,
    comparisonWeight,
    deltaKg: null,
    daysToMonthEnd: null,
    weeksToMonthEnd: null,
    requiredPaceKgPerWeek: null,
    state: "unavailable",
    hasWarnings: false,
    dashboardWarningLabel: null,
  };

  // 前提条件チェック (いずれか欠損 → 計算不能)
  if (!contestDate || targetWeight === null || comparisonWeight === null) {
    return unavailable;
  }

  const history = resolveMonthlyPlanHistoryAnchor({
    explicitStartMonth: monthlyPlanStartMonth,
    explicitStartWeight: monthlyPlanStartWeight,
    goalDeadlineDate: contestDate,
    overrides: monthlyPlanOverrides,
    currentWeight: comparisonWeight,
    today,
  });

  if (history.startWeight === null) {
    return unavailable;
  }

  const plan = buildMonthlyGoalPlan({
    currentWeight: history.startWeight,
    today,
    planStartMonth: history.startMonth,
    planStartDate: monthlyPlanStartDate,
    phase,
    finalGoalWeight: targetWeight,
    goalDeadlineDate: contestDate,
    monthlyActuals: [],
    overrides: monthlyPlanOverrides ?? [],
  });

  // プランが無効 (DEADLINE_IN_PAST 等) → fallback
  if (!plan.isValid || plan.entries.length === 0) {
    return unavailable;
  }

  // 今月のエントリーを取得 (プランは todayMonth から始まるため必ず entries[0])
  const todayMonth = today.slice(0, 7);
  const currentEntry = plan.entries.find((e) => e.month === todayMonth);
  if (!currentEntry) {
    return unavailable;
  }

  const monthlyTargetWeight = currentEntry.targetWeight;

  // 差分 (FP 安全化: 0.01 kg 単位で丸める)
  const deltaKg = Math.round((comparisonWeight - monthlyTargetWeight) * 100) / 100;

  // 月末までの残り日数・週数
  const daysToMonthEnd = calcDaysToMonthEnd(today);
  const weeksToMonthEnd =
    daysToMonthEnd !== null && daysToMonthEnd > 0 ? daysToMonthEnd / 7 : null;

  // 残必要ペース (kg/週)
  // Cut: deltaKg > 0 → -deltaKg/weeks < 0 (減量方向 = 正しい方向)
  // Bulk: deltaKg < 0 → -deltaKg/weeks > 0 (増量方向 = 正しい方向)
  const requiredPaceKgPerWeek =
    weeksToMonthEnd !== null
      ? Math.round((-deltaKg / weeksToMonthEnd) * 100) / 100
      : null;

  const isCut = phase !== "Bulk";
  const state = calcMonthlyProgressState(deltaKg, requiredPaceKgPerWeek, isCut);
  // 月次計画の期限警告は月単位のため、当日以降は残り期間の案内だけを外す。
  const dashboardWarnings = today >= contestDate
    ? plan.warnings.filter((w) => w.code !== "DEADLINE_TOO_CLOSE")
    : plan.warnings;
  const dashboardWarningLabel =
    state === "over_pace"
      ? `⚠ 今月末目標を${deltaKg.toFixed(1)}kg上回っています`
      : getDashboardMonthlyGoalWarningLabel(dashboardWarnings, today);

  return {
    hasData: true,
    monthlyTargetWeight,
    comparisonWeight,
    deltaKg,
    daysToMonthEnd,
    weeksToMonthEnd,
    requiredPaceKgPerWeek,
    state,
    hasWarnings: dashboardWarningLabel !== null,
    dashboardWarningLabel,
  };
}
