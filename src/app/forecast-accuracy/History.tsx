"use client";

import { useEffect, useState } from "react";
import { ChevronDown, History as HistoryIcon } from "lucide-react";
import type { Week } from "@/lib/queries/weeklyForecasts";
import { evaluate, kg, stageOf, targetPhaseOf, weekStatus } from "@/lib/utils/weekMetrics";
import { toJstDateStr } from "@/lib/utils/date";
import { muted, panel, range, modelName, recipe, reasonText } from "./presentation";

const filters = ["すべて", "評価済み", "結果待ち", "記録不足", "提供保留", "算出失敗"];
const exception = new Map([["gap", "測定の間隔"], ["jump", "急な変化"]]);
const columns = "grid grid-cols-[minmax(0,1fr)_auto_1.25rem] items-center gap-x-1 md:grid-cols-[1.5fr_1fr_1fr_1fr_1.25rem]";

function ScoreProgress({ score }: { score: NonNullable<Week["score"]> }) {
  // 同一入力の再実行では履歴が増えない。閲覧日ではなく、集計した時点を基準にする。
  const time = Date.parse(score.scored_at);
  const day = Number.isFinite(time) ? toJstDateStr(new Date(time)) : null;
  const past = day ? score.missing.filter(date => date < day) : [];
  const future = day ? score.missing.filter(date => date > day) : [];
  const label = score.status === "pending" ? "集計中" : score.status === "insufficient" ? "記録不足"
    : score.rescored ? "再採点あり" : "初回採点";
  return <>
    <p>実測 {score.valid_days}/7日　{label}{day && `（${day} 時点）`}</p>
    {past.length > 0 && <p>未記録　{past.join("、")}</p>}
    {day && score.missing.includes(day) && <p>当日未入力　{day}</p>}
    {future.length > 0 && <p>未到来　{future.join("、")}</p>}
  </>;
}

export function History({ weeks, choose, focusId, scoreError }: {
  weeks: Week[]; choose: (id: string) => void; focusId?: string; scoreError?: boolean;
}) {
  const [filter, setFilter] = useState("すべて");
  const [limit, setLimit] = useState(5);
  const status = (w: Week) => scoreError && w.mode === "served" ? "採点未確認" : weekStatus(w);
  const choices = scoreError ? ["すべて", "採点未確認", "提供保留", "算出失敗"] : filters;
  const active = choices.includes(filter) ? filter : "すべて";
  const selected = active === "すべて" ? weeks : weeks.filter(w => status(w) === active);
  const matches = selected.findIndex(w => w.id === focusId);
  const count = Math.max(limit, matches + 1);
  const compact = count === 5 && matches < 3;
  useEffect(() => {
    if (!focusId) return;
    const row = document.getElementById("forecast-" + focusId);
    row?.querySelector("summary")?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: "center" });
  }, [focusId]);
  if (!weeks.length) return null;
  return <section className={panel} aria-label="予測履歴">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-bold"><HistoryIcon size={19} className="text-blue-600" />予測履歴</h2>
      <select className="min-h-11 max-w-full rounded-xl border border-slate-200 bg-transparent px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
        aria-label="履歴の絞り込み" value={active} onChange={e => { setFilter(e.target.value); setLimit(5); }}>
        {choices.map(f => {
          const n = f === "すべて" ? weeks.length : weeks.filter(w => status(w) === f).length;
          return <option key={f} value={f}>{f}（{n}）</option>;
        })}
      </select>
    </div>
    <div aria-hidden className={columns + " hidden py-2 text-right text-xs text-slate-500 md:grid dark:text-slate-400"}>
      <span className="text-left">対象週</span><span>予測平均</span><span>実測平均</span><span>予測 − 実測</span>
    </div>
    {!selected.length && <p className={muted}>該当する履歴はありません。</p>}
    {selected.slice(0, count).map((w, i) => {
      const state = status(w);
      const value = evaluate(w);
      const prediction = w.mode === "served" ? kg(w.primary.value ?? null) + " kg" : "—";
      const actual = value ? kg(value.actual) + " kg" : "—";
      const why = exception.get(w.primary.config.branch ?? "");
      const score = w.score;
      const stage = stageOf(w);
      const phase = targetPhaseOf(w);
      return <details key={w.id} id={"forecast-" + w.id} open={focusId === w.id || undefined}
        onToggle={e => { if (e.currentTarget.open && value) choose(w.id); }}
        className={"group scroll-mt-24 border-t border-slate-200 dark:border-slate-700 " + (compact && i >= 3 ? "hidden md:block" : "")}>
        <summary className={columns + " min-h-14 cursor-pointer list-none text-right text-sm tabular-nums"}>
          <span className="text-left font-medium">{range(w)}</span>
          <span className="hidden md:block">{prediction}</span>
          <span className="hidden md:block">{actual}</span>
          <strong className={!value ? "text-xs font-medium text-slate-600 dark:text-slate-400" :
            value.error < 0 ? "text-teal-700 dark:text-teal-300" : "text-blue-700 dark:text-blue-300"}>
            {value ? kg(value.error, true) + " kg" : state}</strong>
          <ChevronDown className="justify-self-end group-open:rotate-180" size={16} />
        </summary>
        <div className={"mb-3 grid gap-2 break-words rounded-xl bg-slate-50 p-3 tabular-nums dark:bg-slate-800 sm:grid-cols-2 " + muted}>
          <p>予測日　{w.origin}（{w.representative ? "代表週" : "個別の予測"}）</p>
          <p>対象週　{w.week_start} 〜 {w.week_end}</p>
          <p>予測平均　{prediction}</p><p>実測平均　{actual}　{state}</p>
          <p>当時のモデル　{why ? modelName("k_mean") : modelName(w.primaryId)}（{w.primary.version}）</p>
          <p>{recipe(w.primary.config.weights)}{why && "（" + why + "のため変更）"}</p>
          <p>最終測定　{w.observed_until ?? "なし"}　学習末日　{w.trained_until ?? "なし"}</p>
          <p>予測時　{w.context.season?.name ?? "所属不明"}　対象週　{phase?.name ?? "未確認"}</p>
          <p>{stage === "transition" ? "移行期" : stage === "normal" ? "通常期" : "時期未確認"}
            {phase?.crosses && "・切替をまたぐ"}{phase?.transition && "・切替直後"}</p>
          {w.mode !== "served" && <p>{reasonText(w)}</p>}
          {score && <>
            <ScoreProgress score={score} />
            <p>イベント　{score.events.map(t => t === "cheat" ? "チート" : "旅行").join("・") || "なし"}</p>
          </>}
        </div>
      </details>;
    })}
    {(selected.length > 3 || limit > 5) && <div className="flex flex-wrap justify-center gap-3">
      {selected.length > (compact ? 3 : count) && <button type="button" className={"min-h-11 text-sm font-semibold text-blue-600 dark:text-blue-400 " +
        (selected.length <= count ? "md:hidden" : "")} onClick={() => setLimit(count + 5)}>さらに表示</button>}
      {limit > 5 && <button type="button" className="min-h-11 text-sm" onClick={() => setLimit(5)}>折りたたむ</button>}
    </div>}
  </section>;
}
