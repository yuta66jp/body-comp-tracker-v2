import { calcBwRateStatus } from "@/lib/utils/weeklyInsights";
import { calcGoalStatus, inGoalBand, isCutGoalAchieved, PACE_CALC_MIN_DAYS, type ReadinessMetrics } from "@/lib/utils/calcReadiness";
import type { BulkWeeklyPlanPace } from "@/lib/utils/bulkWeeklyPlanPace";
import { getBulkPacePresentation } from "./bulkPacePresentation";

// 必要量は最新の単日値ではなく到達予定と同じ7日平均から求める。
export function goalPace(metrics: ReadinessMetrics, goal: number | null, isCut: boolean) {
  const refWeight = metrics.weight_7d_avg ?? (isCut ? null : metrics.current_weight);
  const remainingKg = refWeight !== null && goal !== null ? refWeight - goal : null;
  const insufficient = isCut && metrics.trendEvidence && metrics.trendEvidence.days < 2;
  const reached = isCut && !insufficient && isCutGoalAchieved(remainingKg);
  const days = metrics.days_to_contest;
  const requiredRateKg2W = !insufficient && !reached && remainingKg !== null && days !== null && days >= PACE_CALC_MIN_DAYS
    ? (-remainingKg / days) * 14
    : null;
  const status = calcGoalStatus(isCut && metrics.trendEvidence?.continuous === false ? null : metrics.weekly_rate_kg_per_2weeks, requiredRateKg2W, insufficient ? null : remainingKg, days);
  const below = reached && remainingKg !== null && !inGoalBand(remainingKg)
    ? `7日平均は目標を${Math.abs(remainingKg).toFixed(1)} kg下回っています` : null;
  return { refWeight, remainingKg, reached, below, requiredRateKg2W, status };
}

export function homeProgress(metrics: ReadinessMetrics, phase: string | null, goal: number | null, bulk?: BulkWeeklyPlanPace | null) {
  const change = metrics.weight_change_7d;
  const trend = change === null ? "7日平均の前週比は未算出"
    : Math.abs(change) < 0.05 ? "7日平均は横ばい"
    : `7日平均は前週比 ${change > 0 ? "+" : ""}${change.toFixed(1)} kg`;
  if (!phase) return trend;
  const days = metrics.days_to_contest;
  const deadline = phase === "Bulk" ? "目標日" : "大会日";
  if (days === null) return trend + "。" + deadline + "未設定";
  if (days < 0) return trend + "。" + deadline + "を過ぎています";
  if (days === 0) return trend + "。本日が" + deadline + "です";
  if (goal === null) return trend + "。目標体重は未設定です";
  if (phase === "Bulk") return trend + "。月次計画との比較は「" + getBulkPacePresentation(bulk).label + "」です";
  if (metrics.trendEvidence && metrics.trendEvidence.days < 2) {
    return `今季の測定は直近14日で${metrics.trendEvidence.days}日。大会へのペースは判定待ちです`;
  }
  const { status, below } = goalPace(metrics, goal, true);
  if (below) return trend + "。" + below;
  if (status === "on_track" && metrics.weight_7d_avg && metrics.weekly_rate_kg !== null) {
    const rate = calcBwRateStatus(-metrics.weekly_rate_kg / metrics.weight_7d_avg * 100);
    if (rate === "too_fast") return trend + "。14日間の減量ペースが速すぎます";
    if (rate === "slightly_fast") return trend + "。14日間の減量ペースがやや速めです";
  }
  const pace = status === "achieved" ? "大会目標の範囲内です"
    : status === "contest_imminent" ? "大会直前のためペースは未算出です"
    : status === "on_track" ? "大会までの必要ペースを満たしています"
    : status === "adjust" ? "大会に向けた減量はやや遅めです"
    : status === "behind" ? "大会に向けた減量は遅れ気味です"
    : "大会へのペースは判定待ちです";
  return trend + "。" + pace;
}
