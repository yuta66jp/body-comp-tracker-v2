import { ChevronDown } from "lucide-react";
import { WeightHistory, weightHistory } from "./WeightHistory";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import type { AppSettings } from "@/lib/domain/settings";
import type { GoalReachResult } from "@/lib/utils/calcReadiness";
import type { BulkWeeklyPlanPace } from "@/lib/utils/bulkWeeklyPlanPace";
import { bulkPaceRecordNote, formatBulkChange, getBulkPacePresentation } from "./bulkPacePresentation";
import { calcWeightTrend } from "@/lib/utils/calcTrend";
import { toJstDateStr, calcDaysLeft, calcMonthsLeft } from "@/lib/utils/date";

interface KpiCardsProps {
  logs: DashboardDailyLog[];
  settings: AppSettings;
  average: number | null;
  change: number | null;
  currentWeight: number | null;
  measuredOn?: string | null;
  today?: string;
  currentSeason?: string | null;
  /** 目標到達予定日の計算結果 (page.tsx で算出した共通値) */
  goalReachResult: GoalReachResult;
  /**
   * 到達予測バッファ (日数)。page.tsx で「大会までの日数 − 到達までの日数」から算出。
   * 正=余裕あり / 負=期限超過見込み / null=到達日が算出不能 (停滞中・データ不足・達成済み)
   */
  bufferDays: number | null;
  bulkPlanPace?: BulkWeeklyPlanPace | null;
}

export function KpiCards({ logs, average, change, measuredOn, today, settings, currentWeight, currentSeason, goalReachResult, bufferDays, bulkPlanPace }: KpiCardsProps) {
  const isCut = settings.currentPhase !== "Bulk";
  const deadlineLabel = isCut ? "大会日" : "目標日";

  // --- 基準日 (todayStr) ---
  // 以降の全暦日計算で共通して使う。JST 固定で UTC サーバー上でもズレない。
  const todayStr = today ?? toJstDateStr();
  const measuredDate = measuredOn?.slice(measuredOn.slice(0, 4) === todayStr.slice(0, 4) ? 5 : 0).replaceAll("-", "/");
  const weightLabel = !measuredDate ? "体重" : measuredOn === todayStr
    ? `今日の体重（${measuredDate}）` : `前回の測定 ${measuredDate}`;

  // --- 残り日数 + 残り週数 + 残り月数 ---
  // calcDaysLeft を使い GoalNavigator / calcReadiness と定義を統一する。
  // 月数は「カレンダー上の実月差ベース」（calcMonthsLeft）。30日換算/4週換算は使わない。
  const contestDate = settings.contestDate;
  const daysLeft = contestDate ? calcDaysLeft(todayStr, contestDate) : null;
  const weeksLeft =
    daysLeft !== null && daysLeft > 0 ? (daysLeft / 7).toFixed(1) : null;
  const monthsLeftNum =
    contestDate && daysLeft !== null && daysLeft > 0
      ? calcMonthsLeft(todayStr, contestDate)
      : null;
  const monthsLeft = monthsLeftNum !== null ? monthsLeftNum.toFixed(1) : null;

  // --- 現在体重カードの週次トレンド表示 (14暦日回帰) ---
  // 目標到達予定日の計算 (7日平均 + 30日回帰) は page.tsx で一元計算した goalReachResult を使う
  const goalWeight = settings.targetWeight;

  const days = weightHistory(logs, todayStr);
  const trend14Data = days.filter((p): p is { date: string; weight: number } => p.weight !== null);
  const slopePerDay14 = trend14Data.length >= 2 ? calcWeightTrend(trend14Data).slope : null;

  // 週あたり変化率: 14暦日回帰 slope × 7 — 現在体重カードの直近変化表示（感度優先）
  const slopePerWeek = slopePerDay14 !== null ? slopePerDay14 * 7 : null;
  const trendLabel = slopePerWeek === null || Math.abs(slopePerWeek) < 0.05
    ? "横ばい"
    : `${slopePerWeek > 0 ? "+" : ""}${slopePerWeek.toFixed(1)} kg/週`;

  const goalReachDate = goalReachResult.date;
  const goalReachLabel = goalReachResult.status === "stalled" ? "到達日未算出"
    : goalReachResult.status === "no_data" ? (goalWeight === null ? "目標未設定" : "記録待ち") : goalReachResult.label;
  const bulkStatus = getBulkPacePresentation(bulkPlanPace);
  const bulkRecordNote = bulkPaceRecordNote(bulkPlanPace);

  const deadline = daysLeft === null ? `${deadlineLabel}未設定`
    : daysLeft === 0 ? `本日が${deadlineLabel}`
    : daysLeft < 0 ? `${deadlineLabel}を経過` : `${isCut ? "大会" : "目標日"}まで ${daysLeft}日`;
  const difference = change === null ? "比較待ち" : Math.abs(change) < 0.05 ? "±0.0 kg"
    : `${change > 0 ? "+" : ""}${change.toFixed(1)} kg`;

  return (
    <section aria-label="体重と目標" className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white px-4 pt-3 shadow-sm sm:px-5 sm:pt-4 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div>
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{weightLabel}</h2>
          {currentWeight === null ? <p className="font-semibold">未測定</p> : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              <strong className="text-3xl font-bold sm:text-[2rem] tracking-tight tabular-nums text-slate-900 dark:text-white">{currentWeight.toFixed(1)}</strong> kg
            </p>
          )}
        </div>
        {settings.currentPhase && (
          <div className="text-right text-xs text-slate-600 dark:text-slate-300">
            <p className="mb-1 text-sm font-semibold sm:text-base text-slate-900 dark:text-white">{deadline}</p>
            {goalWeight !== null ? `目標 ${goalWeight.toFixed(1)} kg` : "目標体重未設定"}
          </div>
        )}
      </div>
      <WeightHistory days={days} />
      <details className="group/weight mt-1 border-t border-slate-100 dark:border-slate-700">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-1 rounded-lg text-xs text-slate-600 sm:text-sm focus-visible:outline-2 focus-visible:outline-blue-500 [&::-webkit-details-marker]:hidden dark:text-slate-300">
          <span>{settings.currentPhase === "Cut" && "今季の"}7日平均 <b className="text-slate-900 dark:text-white">{average === null ? "未測定" : average.toFixed(1) + " kg"}</b></span>
          <span>前週比 <b className="text-slate-900 dark:text-white">{difference}</b></span>
          <span className="sr-only">体重の詳細</span>
          <ChevronDown aria-hidden size={16} className="group-open/weight:rotate-180" />
        </summary>
        <div className="space-y-1 pb-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <p>{settings.currentPhase === "Cut" && "全期間の記録から"}直近14日 {slopePerWeek === null ? "傾きは未算出" : trendLabel}</p>
          <p>前週比は直近7日とその前の7日の平均値の差です。未測定日は集計に含めません。</p>
          {currentSeason && <p className="break-all">{currentSeason.replaceAll("_", " ")}</p>}
          {contestDate && <p>{deadlineLabel} {contestDate}{weeksLeft && monthsLeft && `（残り${monthsLeft}か月 / ${weeksLeft}週）`}</p>}
          {settings.currentPhase && (!isCut ? (
            <>
              <p>増量ペース</p>
              <p className={bulkStatus.color}>{bulkStatus.label}</p>
              <p>計画 {formatBulkChange(bulkPlanPace?.plannedChangeKg)}</p>
              <p>実績 {formatBulkChange(bulkPlanPace?.actualChangeKg)}</p>
              <p>{bulkRecordNote ?? (bulkPlanPace && bulkPlanPace.state !== "plan_check"
                ? "今シーズンの実績と同じ記録日の月次計画を比較" : bulkStatus.guidance)}</p>
            </>
          ) : (
            <>
              <p>目標到達予定</p>
              <p>{goalReachLabel}</p>
              {goalReachDate && goalWeight !== null && <p>{goalWeight.toFixed(1)} kg 到達の推定日（7日平均 + 30日トレンド）</p>}
              {goalReachDate && bufferDays !== null && (
                <p className={bufferDays >= 14 ? "text-emerald-600 dark:text-emerald-400" : bufferDays >= 0
                  ? "text-amber-700 dark:text-amber-300" : "text-rose-700 dark:text-rose-300"}>
                  バッファ {bufferDays >= 0 ? `+${bufferDays} 日` : `▲${Math.abs(bufferDays)} 日不足`}
                </p>
              )}
            </>
          ))}
        </div>
      </details>
    </section>
  );
}
