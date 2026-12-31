import { StatusNotice } from "@/components/ui/StatusNotice";
import { MacroKpiCards } from "@/components/macro/MacroKpiCards";
import { MacroStackedChart } from "@/components/macro/MacroStackedChart";
import { MacroDailyTable } from "@/components/macro/MacroDailyTable";
import { MacroPfcSummary } from "@/components/macro/MacroPfcSummary";
import { PageShell } from "@/components/ui/PageShell";
import { TableScroll } from "@/components/ui/TableScroll";
import {
  calcMacroKpi,
  calcDailyMacro,
  calcMacroDiff,
} from "@/lib/utils/calcMacro";
import { toJstDateStr } from "@/lib/utils/date";
import { fetchMacroDailyLogs } from "@/lib/queries/dailyLogs";
import { fetchMacroTargets } from "@/lib/queries/settings";
import { fetchActiveSeason } from "@/lib/queries/seasons";

export const revalidate = 3600;

export default async function MacroPage() {
  const today = toJstDateStr();
  const [logsResult, targets, seasonResult] = await Promise.all([
    fetchMacroDailyLogs(60, today),
    fetchMacroTargets(),
    fetchActiveSeason(),
  ]);

  // 集計・グラフ・表のすべてに、当日までの同じ実績を渡す。
  const logs = logsResult.kind === "ok" ? logsResult.data : [];

  const kpi = seasonResult.kind === "ok" ? calcMacroKpi(logs, today, seasonResult.data) : null;
  const dailyData = calcDailyMacro(logs, 60, today, seasonResult.kind === "ok" ? seasonResult.data : null);

  return (
    <PageShell title="栄養分析">

      {logsResult.kind === "error" ? (
        <StatusNotice status="error" className="mb-5">
          ログデータの取得中にエラーが発生しました。ページを再読み込みしてください。
        </StatusNotice>
      ) : logs.length === 0 ? (
        <div className="rounded-xl border border-amber-100 bg-amber-50 p-4 text-sm text-amber-700">
          今日までの実績はまだありません。食事を記録するとグラフが表示されます。
        </div>
      ) : (
        <div className="space-y-6">
          {targets.kind === "error" && (
            <StatusNotice status="caution">目標を取得できませんでした。実績は引き続き確認できます。</StatusNotice>
          )}
          {targets.calorieSource === "legacy" && (
            <p className="text-sm text-slate-600 dark:text-slate-300">カロリーは旧設定の目標を使用しています。</p>
          )}
          {kpi && seasonResult.kind === "ok" ? (
            <>
              <MacroKpiCards
                kpi={kpi}
                targets={targets}
                diff={calcMacroDiff(kpi.weekly, targets)}
                phase={seasonResult.data?.phase}
              />
              <MacroPfcSummary ratio={kpi.weekly.pfcRatio} />
            </>
          ) : (
            <StatusNotice status="error">
              進行中のシーズンを確認できないため、週次集計を表示できません。ページを再読み込みしてください。
            </StatusNotice>
          )}

          {/* 既存: PFC 構成比推移（直近60日） */}
          {dailyData.some(row => row.draft) && (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              日次グラフと表には入力中の食事も表示します。確定するまで週平均・前週比には含みません。
            </p>
          )}
          <MacroStackedChart data={dailyData} />

          {/* 既存: 日次栄養内訳テーブル（モバイルでエッジブリード） */}
          <TableScroll>
            <MacroDailyTable data={dailyData} calTarget={targets.calories} />
          </TableScroll>
        </div>
      )}

    </PageShell>
  );
}
