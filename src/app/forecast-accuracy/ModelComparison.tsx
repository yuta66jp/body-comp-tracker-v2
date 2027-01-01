import { ChevronDown, Scale } from "lucide-react";
import type { Week } from "@/lib/queries/weeklyForecasts";
import { weeklyDefinition, type Horizon } from "@/lib/utils/weeklyForecast";
import { kg, type Stage } from "@/lib/utils/weekMetrics";
import { comparisonFor, reviewAgainst } from "@/lib/utils/weekComparison";
import { exceptionReason, modelName, muted, optionClass, panel, range, recipe } from "./presentation";

const columns = "grid-cols-[minmax(0,1fr)_auto_1rem] md:grid-cols-[2.4fr_1fr_1fr_1fr_1fr_1rem]";
const value = (v: number | null, sign = false) => v == null ? "—" : kg(v, sign) + " kg";
type Report = ReturnType<typeof comparisonFor>;

export function ModelComparison({ rows, h, season, stage, setStage, report, seasonError }: {
  rows: Week[]; h: Horizon; season: number | null; stage: Stage; setStage: (s: Stage) => void; report: Report;
  seasonError?: boolean;
}) {
  const { items, common, minimum } = report;
  const active = weeklyDefinition.primary[h];
  const used = items.find(i => i.id === active && i.model.version === weeklyDefinition.version);
  const baseline = items.find(i => i.model.role === "baseline");
  const spaced = h === 30 ? comparisonFor(rows, h, season, stage, true) : null;
  if (seasonError && (stage !== "all" || season != null)) {
    return <p className={muted}>再読み込みしてから比較してください。
      {stage !== "all" && <button type="button" className={optionClass} onClick={() => setStage("all")}>すべての時期に戻す</button>}
    </p>;
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="grid w-full grid-cols-3 rounded-xl bg-slate-100 p-1 dark:bg-slate-800 sm:w-auto" role="group" aria-label="比較する時期">
        {(["all", "normal", "transition"] as const).map((s, i) => <button key={s} className={optionClass}
          type="button" disabled={seasonError && s !== "all"} aria-pressed={stage === s} onClick={() => setStage(s)}>{["すべて", "通常期", "移行期"][i]}</button>)}
      </div>
      <p className={muted}>共通の評価週　<strong>{common.length}週</strong>{common[0] && "　直近 " + range(common[0])}</p>
    </div>
    {report.unresolved > 0 && <p className={muted}>全代表週のうち所属・時期が未確定の週が{report.unresolved}週あります。未確定の条件で絞り込むと対象外になります。</p>}
    <section className={panel}>
      <h2 className="mb-3 flex items-center gap-2 font-bold"><Scale size={20} className="text-blue-600" />同じ週での比較</h2>
      {!used && <p className="mb-2 font-semibold text-blue-700 dark:text-blue-400">使用中　{modelName(active)}</p>}
      {!common.length ? <p className={"mb-3 " + muted}>比較できる共通の週はまだありません。</p> :
        <p className={"mb-3 " + muted}>{common.at(-1)!.week_start} 〜 {common[0]!.week_end}　平均のずれが小さいほど実測に近い予測です。</p>}
      <div className={"mb-2 hidden text-right text-xs text-slate-500 md:grid dark:text-slate-400 " + columns}>
        <span className="text-left">モデル</span><span>平均のずれ</span><span>P90</span><span>偏り</span><span>提供率</span>
      </div>
      {items.map(row => {
        const current = row === used;
        const label = current ? "使用中" : row.model.role === "baseline" ? "基準" : row.model.role === "primary" ? "以前の使用" : "比較中";
        const best = minimum != null && row.common.mae != null && Math.abs(minimum - row.common.mae) < 1e-12;
        const coverage = row.coverage == null ? "適用外" : Math.round(row.coverage * 100) + "%";
        const review = reviewAgainst(row, used, baseline);
        return <details key={row.key} className="group border-t border-slate-200 dark:border-slate-700">
          <summary className={"grid min-h-16 cursor-pointer list-none items-center gap-1 py-3 text-right text-sm tabular-nums " + columns}>
            <span className="flex flex-wrap items-center gap-1.5 text-left">
              <span className="font-semibold [overflow-wrap:anywhere]">{modelName(row.id)}</span>
              <span className={"rounded-md px-1.5 py-0.5 text-[11px] font-semibold " + (current ?
                "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-700")}>{label}</span>
            </span>
            <span className="font-bold">{value(row.common.mae)}
              {best && <span className="ml-1 inline-block rounded-md bg-teal-100 px-1.5 py-0.5 text-[11px] text-teal-900">最小</span>}</span>
            <span className="hidden md:block">{value(row.common.p90)}</span>
            <span className="hidden md:block">{value(row.common.bias, true)}</span>
            <span className="hidden md:block">{coverage}</span>
            <ChevronDown className="group-open:rotate-180" size={16} />
          </summary>
          <div className={"mb-2 space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800 " + muted}>
            <p>標準配合　{recipe(row.standard) || "未確認"}（{row.model.version}）</p>
            {row.exceptions.map((item, i) => <p key={i}>
              例外配合（{exceptionReason.get(item.branch)}）　{recipe(item.weights) || "未確認"}
              {"　"}提供{item.served}週・未提供{item.withheld}週
            </p>)}
            <p>P90　{value(row.common.p90)}　偏り　{value(row.common.bias, true)}</p>
            <p>提供率　{coverage}（{row.offered}/{row.opportunities}回）</p>
            <p>個別の平均のずれ　{value(row.individual.mae)}（{row.individual.count}週）</p>
            {!row.common.count && row.opportunities > 0 && <p>対象週または版がそろわないため、共通の比較には含めていません。</p>}
            {review && !current && row !== baseline && <p>使用中からの改善幅　{value(review.improvement, true)}　基準からの改善幅　{value(review.againstMean, true)}</p>}
          </div>
        </details>;
      })}
    </section>
    <details className={panel}>
      <summary className="cursor-pointer font-semibold">比較の条件と見直しの目安</summary>
      <div className={"mt-3 space-y-2 " + muted}>
        <p>同じ日曜の同じ入力で予測し、実測が7日そろった共通の週で比べます。移行期はシーズンをまたぐ場合と切替後14日間にかかる週です。</p>
        <p>P90はずれの絶対値を小さい順に並べ、件数の90%を切り上げた位置の値です。偏りはプラスが高め、マイナスが低めです。</p>
        <p>提供率は適用対象の予測機会に対し値を出せた割合です。算出失敗や実測不足も分母に残し、適用外は除きます。</p>
        <p>初回の目安は12週です。使用中より平均のずれが10%以上かつ0.05 kg以上小さく、直近7日平均よりも小さいことに加え、P90・偏りの大きさ・提供率が悪化していないかを確認します。自動では切り替えません。</p>
        {spaced && <div><strong>30日間隔での確認（別集計）　{spaced.common.length}回</strong>
          {spaced.items.map(r => <p key={r.key}>{modelName(r.id)}　{value(r.common.mae)}</p>)}</div>}
      </div>
    </details>
  </div>;
}
