// TDEE は enrich.py (batch) を canonical source とする。
// このページは canonical 値の表示・fallback・整形のみを担う。
// TDEE の再計算・再集約・再平滑化はここでは行わない。
//
// 平滑化仕様: enrich.py の tdee_estimated は 実測日の体重移動平均差を日割りし、7暦日中3日以上の候補から中央値を採用
// 係数: KCAL_PER_KG_FAT = 7200 kcal/kg (Hall et al., 2012)
// 14日平均 TDEE: enrichedRows の avg_tdee_14d (enrich.py で事前計算済み、傾向判断用の基準線)
// 7日平均 TDEE:  enrichedRows の avg_tdee_7d  (enrich.py で事前計算済み、短期変化確認用)
// 摂取7日平均はホーム・栄養と同じ記録状態・所属で集計する。
import { StatusNotice } from "@/components/ui/StatusNotice";
import { TdeeKpiCard } from "@/components/tdee/TdeeKpiCard";
import { TdeeExplorer } from "@/components/tdee/TdeeExplorer";
import { tdeePageState } from "@/lib/utils/tdeeStatus";
import { TdeeRefreshButton } from "@/components/tdee/TdeeRefreshButton";
import {
  tdeeAsOf,
  calcTheoreticalTdee,
  calcTheoreticalWeightChangePerWeek,
  buildTdeeInterpretation,
} from "@/lib/utils/calcTdee";
import { fetchTdeeDailyLogs, fetchLatestUpdatedAt } from "@/lib/queries/dailyLogs";
import { fetchSeasons, selectActiveSeason } from "@/lib/queries/seasons";
import { summaryAmounts, tdeeEvidence } from "@/lib/utils/tdeeSummary";
import { fetchSettings } from "@/lib/queries/settings";
import { fetchEnrichedLogs } from "@/lib/queries/analytics";
import { mapToAppSettings } from "@/lib/domain/settings";
import type { CurrentPhase } from "@/lib/utils/energyBalance";
import { PageShell } from "@/components/ui/PageShell";
import { toJstDateStr, addDaysStr, dateRangeStr } from "@/lib/utils/date";

export const revalidate = 3600;

export default async function TdeePage() {
  const today = toJstDateStr();
  const [rawLogsResult, settingsResult, latestUpdatedAt, seasonsResult] = await Promise.all([
    fetchTdeeDailyLogs(180 + 13, today),
    fetchSettings(),
    fetchLatestUpdatedAt(today),
    fetchSeasons(),
  ]);
  const seasonResult = seasonsResult.kind === "ok" ? selectActiveSeason(seasonsResult.data) : seasonsResult;
  const seasons = seasonsResult.kind === "ok" && seasonResult.kind === "ok"
    ? seasonsResult.data.map(({ id, phase, status, startDate, endDate, monthlyPlanStartDate }) =>
        ({ id, phase, status, startDate, endDate, monthlyPlanStartDate }))
    : [];

  // QueryResult を展開。エラー時はフォールバック値で graceful degradation を維持する。
  const rawLogs = rawLogsResult.kind === "ok" ? rawLogsResult.data : [];
  const settings = settingsResult.kind === "ok" ? settingsResult.data : mapToAppSettings([]);

  // fetchTdeeDailyLogs は昇順ソート済みで返すため、ここで再ソートは不要。
  const sortedRaw = rawLogs;

  // 暦日ウィンドウ定数（「直近7日」= 今日を含む7暦日）
  const d7Start   = addDaysStr(today, -6) ?? today;   // 今日 - 6日 〜 今日 (7暦日)
  const d14Start  = addDaysStr(today, -13) ?? today;  // 今日 - 13日 〜 今日 - 7日 (前7暦日)
  const d7End     = addDaysStr(today, -7) ?? today;   // prev7 の末尾（今日 -7日）
  const d7Dates   = new Set(dateRangeStr(d7Start, today));
  const prev7Dates = new Set(dateRangeStr(d14Start, d7End));

  const enrichedResult = await fetchEnrichedLogs(latestUpdatedAt);
  const estimate = tdeeAsOf(enrichedResult.rows, today);
  const enrichedRows = estimate.rows;
  const enrichedAvailability = enrichedResult.availability;

  // current_phase — "Cut" / "Bulk" のみ有効（それ以外は null に落とす）
  const season = seasonResult.kind === "ok" ? seasonResult.data : undefined;
  const rawPhase = season?.phase ?? settings.currentPhase;
  const currentPhase: CurrentPhase | null =
    rawPhase === "Cut" || rawPhase === "Bulk" ? rawPhase : null;

  // 理論 TDEE（settings から）
  const heightCm = settings.height;
  const ageYears = settings.age;
  const activityFactor = settings.activityFactor ?? 1.55;
  const latestWeight = rawLogs.filter((d) => d.weight !== null).at(-1)?.weight ?? null;

  const isMale: boolean | null =
    settings.gender === "male" ? true : settings.gender === "female" ? false : null;

  const theoreticalTdee =
    heightCm !== null && ageYears !== null && latestWeight !== null && isMale !== null
      ? calcTheoreticalTdee({
          weightKg: latestWeight,
          heightCm,
          ageYears,
          isMale,
          activityFactor,
        })
      : null;

  const amounts = summaryAmounts(sortedRaw, today, season, estimate, enrichedAvailability.status === "fresh");
  const avgCalories7 = amounts.intake;
  const hasEnrichedData = enrichedAvailability.status === "fresh" || enrichedAvailability.status === "stale" || enrichedAvailability.status === "unknown";
  const avgTdee = estimate.avg7;
  const avgTdee14d = estimate.avg14;

  // ── frontend-computed metrics ─────────────────────────────────────────────
  // 以下は enrich.py の出力に含まれない。信頼度・ノイズ評価・実測変化量は rawLogs から算出する。

  // 実測変化: 直近7暦日 vs 前7暦日 の平均体重差
  // batch canonical には存在しないため、フロント側で rawLogs から算出する。
  const last7 = sortedRaw.filter((d) => d7Dates.has(d.log_date));
  const prev7 = sortedRaw.filter((d) => prev7Dates.has(d.log_date));
  const weights7 = last7.filter((d) => d.weight !== null).map((d) => d.weight!);
  const weightsPrev7 = prev7.filter((d) => d.weight !== null).map((d) => d.weight!);
  const avgW7 = weights7.length > 0 ? weights7.reduce((a, b) => a + b, 0) / weights7.length : null;
  const avgWPrev7 = weightsPrev7.length > 0 ? weightsPrev7.reduce((a, b) => a + b, 0) / weightsPrev7.length : null;
  const measuredWeightChange = avgW7 !== null && avgWPrev7 !== null
    ? Math.round((avgW7 - avgWPrev7) * 100) / 100
    : null;

  // 収支・理論変化・解釈
  // 参照 TDEE は 14日平均（基準線）に揃える。7日平均は短期変化確認の補助指標であり、
  // 判断用 KPI（収支差分・理論変化・収支の解釈）は日次ノイズに強い 14日平均を基準にする。
  const balance = amounts.balance;
  const theoreticalWeightChange = calcTheoreticalWeightChangePerWeek(balance);
  const evidence = tdeeEvidence(amounts.week, enrichedRows, estimate.date, avgTdee14d !== null,
    enrichedAvailability.status === "fresh" && estimate.date === today && season !== undefined && rawLogsResult.kind === "ok");
  const interpretation = buildTdeeInterpretation(balance, theoreticalWeightChange, measuredWeightChange);

  const status = tdeePageState({
    today, date: estimate.date, status: enrichedAvailability.status, previous: amounts.previous,
    recorded: rawLogs.length > 0 || !!latestUpdatedAt, estimatedDays: evidence.estimatedDays,
    hasEstimate: avgTdee14d !== null, rawError: rawLogsResult.kind === "error",
    seasonError: seasonResult.kind === "error", settingsError: settingsResult.kind === "error",
  });
  return (
    <PageShell
      titleSlot={
        <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 md:mb-4">
          <h1 className="text-xl font-bold text-slate-800 dark:text-slate-300">TDEE分析</h1>
          {currentPhase && <span className="rounded-full bg-blue-50 px-2 py-1 text-xs font-medium text-blue-800 dark:bg-blue-950 dark:text-blue-200">{currentPhase === "Cut" ? "減量期" : "増量期"}</span>}
          <span className="ml-auto text-xs text-slate-600 dark:text-slate-300">{status.label}</span>
          <TdeeRefreshButton resultText={status.result} />
        </div>
      }
    >

      {status.message && (
        <StatusNotice status={status.error ? "error" : "caution"} className="mb-3">
          {status.message}
        </StatusNotice>
      )}
      {status.showData && <div className="space-y-3 md:space-y-4">
        <TdeeKpiCard
          phase={currentPhase}
          avgTdee={avgTdee}
          avgTdee14d={avgTdee14d}
          theoreticalTdee={theoreticalTdee}
          avgCalories={avgCalories7}
          balance={balance}
          theoreticalWeightChange={theoreticalWeightChange}
          measuredWeightChange={measuredWeightChange}
          today={today}
          evidence={evidence}
          errors={{ raw: rawLogsResult.kind === "error", estimate: !hasEnrichedData,
            season: season === undefined, settings: settingsResult.kind === "error" }}
          interpretation={interpretation}
        />
        <TdeeExplorer key={[today, latestUpdatedAt, estimate.date, enrichedAvailability.status, JSON.stringify(seasons)].join(":")} source={{
          today, seasons, logs: rawLogs, estimates: enrichedRows, theoretical: theoreticalTdee,
          season: season && { id: season.id, phase: season.phase, startDate: season.startDate, monthlyPlanStartDate: season.monthlyPlanStartDate },
          fresh: enrichedAvailability.status === "fresh", phase: currentPhase,
        }} />
      </div>}
    </PageShell>
  );
}
