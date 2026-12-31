import { StatusNotice } from "@/components/ui/StatusNotice";
import { MacroKpiCards } from "@/components/macro/MacroKpiCards";
import { MacroStackedChart } from "@/components/macro/MacroStackedChart";
import { MacroDailyTable } from "@/components/macro/MacroDailyTable";
import { MacroPfcSummary } from "@/components/macro/MacroPfcSummary";
import { PageShell } from "@/components/ui/PageShell";
import { TableScroll } from "@/components/ui/TableScroll";
import {
  calcMacroKpi,
  pfcEnergyShare,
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

  const hasMeals = dailyData.some(row => row.calories !== null);
  const hasRatio = dailyData.some(row => pfcEnergyShare(row.protein, row.fat, row.carbs));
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
        <div className="space-y-6">
          {targets.kind === "error" && (
            <StatusNotice status="caution">目標を取得できませんでした。実績は引き続き確認できます。</StatusNotice>
          )}
          {targets.calorieSource === "legacy" && (
            <p className="text-sm text-slate-600 dark:text-slate-300">カロリーは旧設定の目標を使用しています。</p>
          )}
          {kpi && seasonResult.kind === "ok" && kpi.weekly.days > 0 && (
            <>
              <MacroKpiCards
                kpi={kpi}
                targets={targets}
                diff={calcMacroDiff(kpi.weekly, targets)}
                phase={seasonResult.data?.phase}
              />
              <MacroPfcSummary ratio={kpi.weekly.pfcRatio} />
            </>
          )}
          {kpi && kpi.weekly.days === 0 && (
            <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              {reason}
            </p>
          )}
          {!kpi && (
            <StatusNotice status="error">
              進行中のシーズンを確認できないため、週次集計を表示できません。ページを再読み込みしてください。
            </StatusNotice>
          )}

          {/* 既存: PFC 構成比推移（直近60日） */}
          {kpi && kpi.weekly.days > 0 && dailyData.some(row => row.draft) && (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              日次グラフと表には入力中の食事も表示します。確定するまで週平均・前週比には含みません。
            </p>
          )}
          {hasRatio && <MacroStackedChart data={dailyData} />}

          {/* 既存: 日次栄養内訳テーブル（モバイルでエッジブリード） */}
          {hasMeals && (
            <TableScroll>
              <MacroDailyTable data={dailyData} calTarget={targets.calories} />
            </TableScroll>
          )}
        </div>
      )}

    </PageShell>
  );
}
