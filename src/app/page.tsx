// 毎リクエストで DB フェッチを実行し、当日の未入力をデータ品質判定に反映する。
// 設定ページ (settings/page.tsx) と同じ revalidate = 0 とすることで判定一致を保証する。
export const revalidate = 0;

import { averageNutrition } from "@/lib/utils/nutritionPrecision";
import Link from "next/link";
import { tdeeAsOf, invalidTdeeNotice } from "@/lib/utils/calcTdee";
import { homeBalanceNote } from "@/lib/utils/tdeeStatus";
import { StatusNotice } from "@/components/ui/StatusNotice";
import { WeeklySummary } from "@/components/dashboard/WeeklySummary";
import { homeProgress } from "@/components/dashboard/homeProgress";
import { KpiCards } from "@/components/dashboard/KpiCards";
import { HomeWeeks } from "@/components/dashboard/HomeWeeks";
import { fetchHomeWeeks } from "@/lib/queries/weeklyForecasts";
import { ForecastDetails } from "@/components/dashboard/ForecastDetails";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { LogsAndSummaryTabs } from "@/components/dashboard/LogsAndSummaryTabs";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { DataQualityBadge } from "@/components/dashboard/DataQualityBadge";
import { GoalNavigator } from "@/components/dashboard/GoalNavigator";
import { WeeklyReviewCard } from "@/components/dashboard/WeeklyReviewCard";
import { calcDataQuality } from "@/lib/utils/calcDataQuality";
import { calcReadiness, calcGoalReachDate } from "@/lib/utils/calcReadiness";
import { calcWeeklyReview } from "@/lib/utils/calcWeeklyReview";
import { calcBulkWeeklyPlanPace } from "@/lib/utils/bulkWeeklyPlanPace";
import { calcMonthlyGoalProgress } from "@/lib/utils/calcMonthlyGoalProgress";
import { toJstDateStr, addDaysStr, dateRangeStr, calcDaysLeft } from "@/lib/utils/date";
import { calcWeightTrend } from "@/lib/utils/calcTrend";
import { buildMonthlyGoalPlan } from "@/lib/utils/monthlyGoalPlan";
import { buildMonthlyGoalSummaryRows, buildMonthlyGoalComparisonRows } from "@/lib/utils/monthlyGoalVisualization";
import { calcMonthlyBehaviorStats } from "@/lib/utils/calcMonthlyBehaviorStats";
import { isRecordedCalories, weeklyNutrition } from "@/lib/utils/nutritionRecord";
import { buildMonthlySeasonSummary, buildSeasonMap } from "@/lib/utils/monthlySeasonSummary";
import { fetchDashboardDailyLogs, fetchDashboardPredictions } from "@/lib/queries/dailyLogs";
import { fetchSeasons, selectActiveSeason } from "@/lib/queries/seasons";
import { fetchGoogleHealthDailyMetricsForRange } from "@/lib/queries/googleHealthDailyMetrics";
import { fetchSettings } from "@/lib/queries/settings";
import { fetchEnrichedLogs } from "@/lib/queries/analytics";
import { mealGoals } from "@/lib/utils/mealBalance";
import { mapToAppSettings } from "@/lib/domain/settings";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import type { MonthStats } from "@/components/history/SeasonSummary";
import {
  buildGoogleHealthStatusError,
  getGoogleHealthStatusForUser,
} from "@/lib/googleHealth/status";
import { getCurrentUser } from "@/lib/supabase/server";

function buildMonthStats(logs: DashboardDailyLog[], today: string, months = 3): Omit<MonthStats, "seasonSummary">[] {
  const map = new Map<string, DashboardDailyLog[]>();
  for (const log of logs) {
    const month = log.log_date.slice(0, 7);
    if (!map.has(month)) map.set(month, []);
    map.get(month)!.push(log);
  }
  const avg = (vals: (number | null)[]) => {
    const v = vals.filter((x): x is number => x !== null);
    return v.length > 0 ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  return Array.from(map.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, months)
    .map(([month, entries]) => {
      const withWeight = entries.filter((d) => d.weight !== null);
      const { nutritionLogs: withNutrition } = weeklyNutrition(entries, today);
      return {
        month,
        avgWeight: avg(entries.map((d) => d.weight)),
        nutritionDays: withNutrition.length,
        avgCalories: averageNutrition(withNutrition.map((d) => d.calories)),
        avgProtein: avg(withNutrition.map((d) => d.protein)),
        startWeight: withWeight[0]?.weight ?? null,
        endWeight: withWeight[withWeight.length - 1]?.weight ?? null,
        days: entries.length,
      };
    });
}

async function fetchGoogleHealthStatusForDashboard(userId: string) {
  try {
    return await getGoogleHealthStatusForUser(userId);
  } catch {
    return buildGoogleHealthStatusError("google_health_connection_status_lookup_failed");
  }
}

export default async function DashboardPage() {
  // レイアウトとページは並行して実行されるため、データ取得前にページ側でも認証を確認する。
  const user = await getCurrentUser();
  if (!user) return null;

  // 基準日を最初に確定し、以降の全計算・クエリ範囲で共有する。
  // revalidate = 0 によりキャッシュなしでレンダリングされるため、
  // toJstDateStr() は常に JST 当日を返す。
  const today = toJstDateStr();

  const [logsResult, forecast, weeklyForecast, settingsResult, seasonsResult, googleHealthStatus] = await Promise.all([
    fetchDashboardDailyLogs(),
    fetchDashboardPredictions(),
    fetchHomeWeeks(),
    fetchSettings(),
    fetchSeasons(),
    fetchGoogleHealthStatusForDashboard(user.id),
  ]);

  // QueryResult を展開。エラー時はフォールバック値で graceful degradation を維持する。
  const logs = logsResult.kind === "ok" ? logsResult.data : [];
  const settings = settingsResult.kind === "ok" ? settingsResult.data : mapToAppSettings([]);
  const activeSeasonResult = seasonsResult.kind === "ok"
    ? selectActiveSeason(seasonsResult.data)
    : seasonsResult;
  const activeSeason = activeSeasonResult.kind === "ok" ? activeSeasonResult.data : null;

  // 予定入力は履歴に残し、実績集計だけを日本時間の今日までに限定する。
  const todayLog = logs.find(log => log.log_date === today);
  const actualLogs = logs.filter((log) => log.log_date <= today);
  const weekStart = addDaysStr(today, -6) ?? today;
  const lastEntry = actualLogs.findLast(row => row.weight != null || isRecordedCalories(row.calories));
  const welcome = logsResult.kind === "ok" && (!lastEntry || lastEntry.log_date < weekStart);
  const lastMeasurement = welcome ? actualLogs.findLast(row => row.weight != null) : null;
  const firstLogDate = actualLogs.at(0)?.log_date ?? null;
  const googleHealthMetricsResult = firstLogDate
    ? await fetchGoogleHealthDailyMetricsForRange(firstLogDate, today)
    : { kind: "ok" as const, data: [] };
  const googleHealthMetrics =
    googleHealthMetricsResult.kind === "ok" ? googleHealthMetricsResult.data : [];

  // MAX(updated_at) を使って stale 判定する。
  // MAX(log_date) ではなく MAX(updated_at) を使うことで、過去日の行修正でも stale を正しく検知できる。
  //
  // logsResult.kind === "error" のとき undefined を渡すことで、analytics の鮮度判定を
  // キャッシュがあれば "unknown" にする。null（ログが0件の正常初期状態）と区別するため undefined を使う。
  const latestRawLogUpdatedAt: string | null | undefined =
    logsResult.kind === "error"
      ? undefined
      : actualLogs.reduce<string | null>((max, l) => {
          if (!l.updated_at) return max;
          return max === null || l.updated_at > max ? l.updated_at : max;
        }, null);
  const enrichedResult = await fetchEnrichedLogs(latestRawLogUpdatedAt);

  const estimate = tdeeAsOf(enrichedResult.rows, today);
  const enrichedRows = estimate.rows;
  const enrichedAvailability = enrichedResult.availability;

  const sma7 = enrichedRows
    .filter((r) => r.weight_sma7 !== null)
    .map((r) => ({ date: r.log_date, value: r.weight_sma7! }));

  const goalWeight = activeSeason?.targetWeight ?? undefined;
  const contestDate = activeSeason?.targetDate;
  const currentSeason = activeSeason?.name ?? null;
  const dashboardSettings = {
    ...settings,
    contestDate: contestDate ?? null,
    currentSeason,
    currentPhase: activeSeason?.phase ?? null,
    targetWeight: goalWeight ?? null,
  };

  // シーズン関連データ
  const seasonMap = buildSeasonMap(logs, seasonsResult.kind === "ok" ? seasonsResult.data : null);

  const monthStats = buildMonthStats(actualLogs, today, 3).map((s) => ({
    ...s,
    seasonSummary: buildMonthlySeasonSummary(
      actualLogs.filter((log) => log.log_date.startsWith(s.month)),
      seasonsResult.kind === "ok" ? seasonsResult.data : null
    ),
  }));

  const phase = activeSeason?.phase ?? "Cut";
  const activeSeasonLogs = activeSeason
    ? actualLogs.filter((log) => log.log_date >= activeSeason.startDate &&
        (log.season_id === undefined || log.season_id === activeSeason.id))
    : [];

  // 減量目標は当季の実測で評価する。全期間の推移と栄養の週集計は従来の範囲を保つ。
  const cut = activeSeason?.phase === "Cut";
  const goalLogs = cut ? activeSeasonLogs : actualLogs;
  const readinessMetrics = calcReadiness(goalLogs, {
    contest_date: contestDate ?? null,
    goal_weight: goalWeight ?? null,
  }, today);

  // Cutの到達予測 (7日平均 + 30日線形トレンド) — KpiCardsで表示。
  // BulkのKPI・ナビは下記bulkPlanPaceを使い、早期到達を評価しない。
  const d30Start = addDaysStr(today, -29) ?? today;
  const logByDate30 = new Map(goalLogs.map((l) => [l.log_date, l]));
  const trend30Data = dateRangeStr(d30Start, today)
    .map((d) => ({ date: d, weight: logByDate30.get(d)?.weight ?? null }))
    .filter((p): p is { date: string; weight: number } => p.weight !== null);
  const slopePerDay30 = trend30Data.length >= 2 && (!cut || readinessMetrics.trendEvidence?.continuous) ? calcWeightTrend(trend30Data).slope : null;
  const goalReachResult = calcGoalReachDate(
    (readinessMetrics.days_to_contest !== null && readinessMetrics.days_to_contest < 0) ||
      (cut && (readinessMetrics.trendEvidence?.days ?? 0) < 2) ? null : readinessMetrics.weight_7d_avg,
    slopePerDay30,
    goalWeight ?? null,
    today,
    phase,
  );
  const daysNeeded =
    goalReachResult.status === "projected" && goalReachResult.date !== null
      ? calcDaysLeft(today, goalReachResult.date)
      : null;
  const bufferDays: number | null =
    daysNeeded !== null && readinessMetrics.days_to_contest !== null
      ? readinessMetrics.days_to_contest - daysNeeded
      : null;

  const avgTdee14d = enrichedAvailability.status === "fresh" && estimate.date === today && !estimate.invalid
    ? estimate.avg14 : null;

  // 今月目標進捗の比較値: 最新体重優先 (単日ノイズ込みの実測値で進捗を把握する)
  // GoalNavigator のペース分析 (refWeight) は引き続き 7日平均優先のままとする
  const comparisonLog = [...activeSeasonLogs].reverse().find((log) => log.weight !== null);
  const comparisonWeight = comparisonLog?.weight ??
    (!cut && activeSeason && activeSeason.startDate <= today ? activeSeason.startWeight : null);
  // 当月最小体重: 今月の実測ログから最小値を導出
  const currentMonthPrefix = today.slice(0, 7);
  const currentMonthWeights = activeSeasonLogs
    .filter((l) => l.log_date.startsWith(currentMonthPrefix) && l.weight !== null)
    .map((l) => l.weight!);
  const currentMonthMinWeight = currentMonthWeights.length > 0
    ? Math.min(...currentMonthWeights)
    : null;
  const monthlyPlanStartDate = activeSeason?.monthlyPlanStartDate ?? activeSeason?.startDate ?? null;
  const monthlyGoalProgress = calcMonthlyGoalProgress({
    contestDate: contestDate ?? null,
    targetWeight: goalWeight ?? null,
    monthlyPlanStartMonth: activeSeason?.monthlyPlanStartMonth ?? null,
    monthlyPlanStartDate,
    monthlyPlanStartWeight: activeSeason?.monthlyPlanStartWeight ?? null,
    monthlyPlanOverrides: activeSeason?.monthlyPlanOverrides ?? [],
    comparisonWeight,
    today,
    phase,
  });

  // 進行中シーズンのsnapshot済み開始情報から月次計画を構築する。
  const monthlyGoalPlan =
    activeSeason &&
    contestDate &&
    goalWeight !== undefined &&
    activeSeason.monthlyPlanStartMonth !== null &&
    activeSeason.monthlyPlanStartWeight !== null
      ? buildMonthlyGoalPlan({
          currentWeight: activeSeason.monthlyPlanStartWeight,
          today,
          planStartMonth: activeSeason.monthlyPlanStartMonth,
          planStartDate: monthlyPlanStartDate,
          phase: activeSeason.phase,
          finalGoalWeight: goalWeight,
          goalDeadlineDate: contestDate,
          monthlyActuals: [],
          overrides: activeSeason.monthlyPlanOverrides,
        })
      : null;

  // Bulkの週次評価は進行中シーズン内のログと月次計画だけを使う。
  // Cutから切り替えた直後に過去シーズンの減量ログを混ぜない。
  const bulkEvaluationLogs = monthlyPlanStartDate
    ? activeSeasonLogs.filter((log) => log.log_date >= monthlyPlanStartDate)
    : activeSeasonLogs;
  const weeklyLogs = phase === "Bulk" ? bulkEvaluationLogs : actualLogs;
  const weeklyReadinessMetrics = phase === "Bulk"
    ? calcReadiness(
        weeklyLogs,
        {
          contest_date: contestDate ?? null,
          goal_weight: goalWeight ?? null,
        },
        today
      )
    : readinessMetrics;
  // 全体の品質スコアは従来どおり。入力中の案内のみ増量開始日で区切る。
  const qualityReport = calcDataQuality(logs, today, {
    pendingSince: phase === "Bulk" ? monthlyPlanStartDate ?? undefined : undefined,
  });
  const weeklyQualityReport = phase === "Bulk"
    ? calcDataQuality(weeklyLogs, today, { startDate: monthlyPlanStartDate ?? undefined })
    : qualityReport;
  // どちらも今日を終端とする。開始直後や、前日がシーズン外の体重急変は評価範囲が異なる。
  const separateSeasonQuality = phase === "Bulk" && (
    weeklyQualityReport.period7.totalDays !== qualityReport.period7.totalDays ||
    weeklyQualityReport.period7.anomalies.length !== qualityReport.period7.anomalies.length
  );
  const bulkPlanPace =
    phase === "Bulk" &&
    activeSeason &&
    monthlyGoalPlan?.isValid &&
    monthlyGoalPlan.entries.length > 0
      ? calcBulkWeeklyPlanPace({
          startDate: monthlyPlanStartDate!,
          startWeight: activeSeason.monthlyPlanStartWeight!,
          targetDate: activeSeason.targetDate,
          entries: monthlyGoalPlan.entries,
          logs: bulkEvaluationLogs,
          today,
        })
      : null;
  const weeklyReview = calcWeeklyReview(
    weeklyLogs,
    weeklyReadinessMetrics,
    weeklyQualityReport,
    {
      today,
      avgTdee14d,
      phase: activeSeason?.phase ?? null,
      cutGoalAchieved: phase === "Cut" && goalReachResult.status === "achieved",
      googleHealthMetrics,
      bulkPlanPace,
    }
  );

  const cutWeekStart = addDaysStr(today, -6) ?? today;
  const goalIntake = cut ? weeklyNutrition(
    activeSeasonLogs.filter(log => log.log_date >= cutWeekStart), today
  ) : null;
  const goalAvg = goalIntake ? (goalIntake.nutritionLogs.length
    ? goalIntake.nutritionLogs.reduce((sum, log) => sum + log.calories!, 0) / goalIntake.nutritionLogs.length
    : null) : weeklyReview.nutrition.avgCalories;

  const monthlyGoalSummaryRows =
    monthlyGoalPlan?.isValid && monthlyGoalPlan.entries.length > 0
      ? buildMonthlyGoalComparisonRows(
          buildMonthlyGoalSummaryRows(monthlyGoalPlan, activeSeasonLogs, today),
          phase
        )
      : [];

  // 月別行動・生活集計: buildMonthStats と同じ 3 ヶ月分を計算する
  const monthlyBehaviorStats = calcMonthlyBehaviorStats(actualLogs, 3, googleHealthMetrics);

  return (
    <DashboardLayout
      weightCard={logsResult.kind === "ok" && logs.length > 0 && !welcome ? (
        <KpiCards
          today={today}
          measuredOn={weeklyReadinessMetrics.current_weight_date}
          logs={weeklyLogs}
          settings={dashboardSettings}
          average={weeklyReview.weight.avg}
          change={weeklyReview.weight.change}
          currentWeight={weeklyReadinessMetrics.current_weight}
          currentSeason={currentSeason}
          goalReachResult={goalReachResult}
          bufferDays={bufferDays}
          bulkPlanPace={bulkPlanPace}
        />
      ) : null}
      googleHealthStatus={googleHealthStatus}
      legacyNutrition={logsResult.legacyNutrition}
      todayMeal={{
        date: today,
        welcome: welcome ? {
          returning: !!lastEntry,
          previous: lastMeasurement && lastMeasurement.weight != null
            ? { date: lastMeasurement.log_date, weight: lastMeasurement.weight } : null,
        } : undefined,
        suggestSeason: activeSeasonResult.kind === "ok" && !activeSeason,
        failed: logsResult.kind === "error",
        canAppend: !!todayLog?.nutrition_revision,
        log: todayLog ? {
          log_date: today, calories: todayLog.calories, protein: todayLog.protein, fat: todayLog.fat,
          carbs: todayLog.carbs, nutrition_status: todayLog.nutrition_status,
        } : null,
      }}
      goals={settingsResult.kind === "ok" ? mealGoals(settings) : null}
      header={
        <>
          {/* Read error banners — graceful degradation: コンテンツはブロックしない */}
          {logsResult.kind === "error" && (
            <StatusNotice status="error">
              ログデータの取得中にエラーが発生しました。ページを再読み込みしてください。
            </StatusNotice>
          )}
          {settingsResult.kind === "error" && (
            <StatusNotice status="error">
              設定データの取得中にエラーが発生しました。一部の表示がデフォルト値になります。
            </StatusNotice>
          )}
          {settings.goalCalories === null && settings.legacyGoalCalories != null && (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              旧目標の{settings.legacyGoalCalories.toLocaleString("ja-JP")} kcalは栄養ページのみで使用中です。
              <Link className="underline" href="/settings#settings-macro">摂取目標の設定で引き継ぐ</Link>
            </p>
          )}
          {activeSeasonResult.kind === "error" && (
            <StatusNotice status="error">
              {seasonsResult.kind === "error"
                ? "シーズン情報の取得中にエラーが発生しました。月別のシーズン名と月次計画は表示できません。"
                : "シーズン情報の取得中にエラーが発生しました。月次計画は表示されません。"}
            </StatusNotice>
          )}
          {googleHealthMetricsResult.kind === "error" && (
            <StatusNotice status="caution">
              Google Health データの取得中にエラーが発生しました。日次メトリクス表示は一部欠落します。
            </StatusNotice>
          )}
          {readinessMetrics.days_to_contest !== null && readinessMetrics.days_to_contest < 0 && (
            <StatusNotice status="caution">
              {phase !== "Bulk" ? "大会日" : "目標日"}を過ぎています。設定から次のフェーズに移行してください。
            </StatusNotice>
          )}
        </>
      }
    >
      {logsResult.kind === "error" ? (
        <p className="rounded-2xl border border-slate-100 bg-white p-8 text-center text-sm text-slate-400 shadow-sm">
          データを取得できませんでした。
        </p>
      ) : null}
      {logsResult.kind === "ok" && logs.length > 0 && !welcome && (
        <>
          <WeeklySummary
            data={weeklyReview}
            progress={homeProgress(weeklyReadinessMetrics, activeSeason?.phase ?? null, goalWeight ?? null, bulkPlanPace)}
            warning={[
              monthlyGoalProgress.dashboardWarningLabel,
              estimate.invalid ? invalidTdeeNotice : null,
              enrichedAvailability.status === "error" ? "推定消費量の取得に失敗しました" : null,
            ].filter(Boolean).join(" ・ ")}
          >
            {activeSeason && <GoalNavigator
              metrics={weeklyReadinessMetrics}
              phase={phase}
              goalWeight={goalWeight ?? null}
              contestDate={contestDate ?? null}
              avgCalories={goalAvg}
              goalCalories={settingsResult.kind === "ok" ? settings.goalCalories : undefined}
              intakePeriod={{
                label: goalIntake && activeSeason.startDate > cutWeekStart
                  ? `${activeSeason.startDate}〜${today}` : weeklyReview.weekLabel,
                days: goalIntake?.nutritionLogs.length ?? weeklyReview.nutrition.daysLogged,
                mealDays: goalIntake?.mealDays ?? weeklyReview.nutrition.mealDays,
              }}
              monthlyGoalProgress={monthlyGoalProgress}
              comparisonDate={comparisonLog?.log_date ?? null}
              currentMonthMinWeight={currentMonthMinWeight}
              bulkPlanPace={bulkPlanPace}
            />}
            <WeeklyReviewCard
              data={weeklyReview}
              phase={activeSeason?.phase ?? null}
              balancePhase={activeSeason?.phase ?? null}
              enrichedAvailability={enrichedAvailability}
              balanceNote={estimate.invalid ? undefined : homeBalanceNote(
                enrichedAvailability.status, estimate.date, today, avgTdee14d, weeklyReview.nutrition.avgCalories,
              )}
              qualityMode={separateSeasonQuality ? "season" : "shared"}
            />
          </WeeklySummary>
          <div className="grid min-w-0 items-center gap-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-4">
            <DataQualityBadge report={qualityReport} />
            {(forecast.kind === "ok" && forecast.data.length > 0) ||
              (weeklyForecast.kind === "ok" && weeklyForecast.data.length > 0) ? (
              <ForecastDetails>
                <HomeWeeks result={weeklyForecast} today={today} />
                {forecast.kind === "error" ? <p role="status">日別予測を取得できませんでした。</p>
                  : !forecast.data.length ? <p>日別予測はまだありません。</p> : <>
                    <h2 className="mb-2 text-sm font-semibold">日別の長期推移（参考・NeuralProphet）</h2>
                    <ForecastChart
                      logs={actualLogs}
                      predictions={forecast.data}
                      sma7={sma7}
                      goalWeight={goalWeight}
                      contestDate={contestDate}
                      phase={phase}
                      monthlyGoalEntries={
                        monthlyGoalPlan?.isValid && monthlyGoalPlan.entries.length > 0
                          ? monthlyGoalPlan.entries
                          : undefined
                      }
                    />
                  </>}
              </ForecastDetails>
            ) : forecast.kind === "error" || weeklyForecast.kind === "error" ? (
              <p role="status" className="px-3 text-sm text-amber-800 dark:text-amber-300">
                体重予測を取得できませんでした。時間をおいてページを再読み込みしてください。
              </p>
            ) : (
              <p className="px-3 text-sm text-slate-600 dark:text-slate-300">現在表示できる体重予測はありません。</p>
            )}
          </div>
        </>
      )}
      <LogsAndSummaryTabs
        today={today}
        logs={logs}
        failed={logsResult.kind === "error"}
        healthFailed={googleHealthMetricsResult.kind === "error"}
        googleHealthMetrics={googleHealthMetrics}
        monthStats={monthStats}
        seasonMap={seasonMap}
        monthlyGoalSummaryRows={monthlyGoalSummaryRows}
        monthlyBehaviorStats={monthlyBehaviorStats}
      />
    </DashboardLayout>
  );
}
