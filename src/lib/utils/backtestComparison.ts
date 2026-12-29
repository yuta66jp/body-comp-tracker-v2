import type { ForecastBacktestRun } from "@/lib/supabase/types";
import { parseRunConfig } from "./backtestExclusion";

export function formatRunTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "日時不明";
  return date.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }) + " JST";
}

function exclusionSettings(run: ForecastBacktestRun) {
  const config = parseRunConfig(run.config);
  return JSON.stringify([
    config.evalPolicies.sort(), config.recoveryDays, config.longEventThreshold, config.longEventRecoveryDays,
    config.manualEventPeriods.map(({ start, end }) => [start, end]).sort(),
  ]);
}

/** 系列間の比較に限定する。系列内の前回比は従来どおり別に判定する。 */
export function comparisonBlockReason(daily: ForecastBacktestRun | null, sma7: ForecastBacktestRun | null): string | null {
  if (!daily || !sma7) return "片方の評価結果がありません。";
  const a = daily.config;
  const b = sma7.config;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) || Array.isArray(b)) {
    return "実行条件を確認できません。";
  }
  // 実行IDを持たない旧記録とローカル実行には日付をまたぐ連続実行を許容する。
  const elapsed = Math.abs(Date.parse(daily.created_at) - Date.parse(sma7.created_at));
  if (a.workflow_execution !== b.workflow_execution || !Number.isFinite(elapsed) || elapsed >= 86_400_000) {
    return "実行時点が異なるか、同じ回の実行と確認できません。";
  }
  if (!daily.train_min_date || !daily.train_max_date || daily.train_min_date !== sma7.train_min_date ||
      daily.train_max_date !== sma7.train_max_date || daily.n_source_rows !== sma7.n_source_rows) {
    return "評価期間または観測件数が一致しません。";
  }
  if (!daily.horizons.length || [...daily.horizons].sort().join() !== [...sma7.horizons].sort().join()) {
    return "予測日数が一致しません。";
  }
  // series_type / target_type / sma7_min_periods は評価方式自体の違い。
  const common = ["feature_set", "origin_step_days", "max_origins", "np_epochs",
    "min_train_rows_np", "min_train_rows_baseline"];
  if (daily.model_name !== sma7.model_name || daily.model_version !== sma7.model_version ||
      common.some(key => a[key] == null || a[key] !== b[key])) {
    return "モデルまたは学習・評価の条件が一致しません。";
  }
  if (![a, b].every(c => Array.isArray(c.eval_policies) && Array.isArray(c.manual_event_periods) &&
      typeof c.recovery_days === "number" && typeof c.long_event_threshold === "number" &&
      typeof c.long_event_recovery_days === "number") || exclusionSettings(daily) !== exclusionSettings(sma7)) {
    return "イベントの除外条件が一致しないか、確認できません。";
  }
  return null;
}
