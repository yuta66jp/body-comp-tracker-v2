import { StatusNotice } from "@/components/ui/StatusNotice";
import { MacroKpiCards } from "@/components/macro/MacroKpiCards";
import { MacroExplorer } from "@/components/macro/MacroExplorer";
import { MacroPfcSummary } from "@/components/macro/MacroPfcSummary";
import { PageShell } from "@/components/ui/PageShell";
import {
  calcMacroKpi,
  calcDailyMacro,
  calcMacroDiff,
} from "@/lib/utils/calcMacro";
import { MacroWeekNav } from "@/components/macro/MacroWeekNav";
import { isValidDateParam, toJstDateStr } from "@/lib/utils/date";
import { fetchMacroDailyLogs } from "@/lib/queries/dailyLogs";
import { fetchMacroTargets } from "@/lib/queries/settings";
import { fetchActiveSeason } from "@/lib/queries/seasons";

export const revalidate = 3600;

export default async function MacroPage({ searchParams }: {
  searchParams?: Promise<{ end?: string | string[] }>;
} = {}) {
  const today = toJstDateStr();
  const requested = (await searchParams)?.end;
  const end = typeof requested === "string" && isValidDateParam(requested) && requested < today
    ? requested : today;
  const [logsResult, targets, seasonResult] = await Promise.all([
    fetchMacroDailyLogs(60, end),
    fetchMacroTargets(),
    fetchActiveSeason(),
  ]);

  // 集計・グラフ・表のすべてに、表示末日までの同じ実績を渡す。
  const logs = logsResult.kind === "ok" ? logsResult.data : [];

  const kpi = seasonResult.kind === "ok" ? calcMacroKpi(logs, end, seasonResult.data) : null;
  const dailyData = calcDailyMacro(logs, 60, end, seasonResult.kind === "ok" ? seasonResult.data : null);

  const week = dailyData.slice(-7);
  const reason = week.some(row => row.draft)
    ? "集計0日。入力中の記録は週平均に含みません。"
    : week.some(row => row.excluded)
    ? "集計0日。増量計画の集計対象になる記録はありません。"
    : "この7日間に栄養の記録はありません。";

  return (
    <PageShell titleSlot={<MacroWeekNav today={today} end={end} />}>

      {logsResult.kind === "error" ? (
        <StatusNotice status="error" className="mb-5">
          ログデータの取得中にエラーが発生しました。ページを再読み込みしてください。
        </StatusNotice>
      ) : (
        <div className="space-y-3 text-slate-900 md:space-y-4 dark:text-slate-100 [&_button]:scroll-mb-20 [&_button]:scroll-mt-20 [&_select]:scroll-mb-20 [&_select]:scroll-mt-20 [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-blue-600 dark:[&_:focus-visible]:outline-blue-300">
          {targets.kind === "error" && (
            <StatusNotice status="caution">目標を取得できませんでした。実績は引き続き確認できます。</StatusNotice>
          )}
          {targets.calorieSource === "legacy" && (
            <p className="text-sm text-slate-600 dark:text-slate-300">旧設定の目標（{targets.calories?.toLocaleString("ja-JP")} kcal）は栄養ページのみで使用中です。</p>
          )}
          {kpi && (
            <MacroKpiCards
              kpi={kpi}
              targets={targets}
              diff={calcMacroDiff(kpi.weekly, targets)}
              days={dailyData.slice(-14)}
              emptyReason={reason}
            />
          )}
          {!kpi && (
            <StatusNotice status="error">
              進行中のシーズンを確認できないため、週次集計を表示できません。ページを再読み込みしてください。
            </StatusNotice>
          )}

          <MacroExplorer
            data={dailyData}
            weekAvailable={!!kpi}
            bulkStart={kpi?.period.bulkStart ?? null}
            targets={targets}
            balance={kpi && kpi.weekly.days > 0
              ? <MacroPfcSummary ratio={kpi.weekly.pfcRatio} days={kpi.weekly.pfcDays} /> : null}
          />
        </div>
      )}

    </PageShell>
  );
}
