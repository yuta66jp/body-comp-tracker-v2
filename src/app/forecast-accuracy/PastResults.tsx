"use client";

import { formatRunTime } from "@/lib/utils/backtestComparison";
import { ForecastAccuracyRefreshButton } from "@/components/charts/ForecastAccuracyRefreshButton";
import { useEffect, useState } from "react";
import { ChevronDown, ChartNoAxesColumn } from "lucide-react";
import { MODEL_DESCRIPTIONS } from "@/components/charts/ModelInfoTooltip";
import type { PastData } from "@/lib/queries/backtest";
import { backtestLabel, measured, rankMetrics } from "@/lib/utils/backtestRanking";
import { kg } from "@/lib/utils/weekMetrics";

const segment = "min-h-11 rounded-lg px-3 text-sm font-medium text-slate-600 aria-pressed:bg-blue-600 aria-pressed:text-white dark:text-slate-300";
const panel = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900 md:p-6";
const muted = "text-sm text-slate-600 dark:text-slate-400";

export function PastResults({ data, onDate }: { data: PastData; onDate?: (date: string | null) => void }) {
  const [series, setSeries] = useState<"daily" | "sma7">("sma7");
  const [policy, setPolicy] = useState("all_days");
  const [selected, setSelected] = useState(7);
  const active = data[series] ? series : series === "sma7" ? "daily" : "sma7";
  const current = data[active];
  const horizons = [...new Set(current?.metrics.map(m => m.horizon_days))].sort((a, b) => a - b);
  const h = horizons.includes(selected) ? selected : horizons[0];
  const metrics = current?.metrics.filter(m => m.horizon_days === h) ?? [];
  const policies = [...new Set(metrics.map(m => m.eval_policy))];
  const condition = policies.includes(policy) ? policy : policies[0] ?? "all_days";
  const { rows, reason, minimum, tied } = rankMetrics(metrics.filter(m => m.eval_policy === condition), current?.dates ?? {});
  const dates = rows.flatMap(m => current?.dates[m.id] ?? []).sort();
  const cfg = current?.run.config;
  const config = cfg && typeof cfg === "object" && !Array.isArray(cfg) ? cfg : {};
  const value = (key: string) => typeof config[key] === "number" ? String(config[key]) : "不明";
  const names = new Map([["all_days", "全日"], ["exclude_flagged_plus_recovery", "通常日"], ["exclude_long_event_blocks", "長期除外後"]]);
  const end = rows.filter(measured).every(m => current?.dates[m.id]?.length) ? dates.at(-1) ?? null : null;
  useEffect(() => { onDate?.(end); }, [end, onDate]);
  const failed = data.failures.length > 0;
  return <div className="space-y-4">
    <p className={muted}>過去の記録を使った再計算です。当時の予測実績とは別に集計しています。</p>
    {failed && <p role="alert">{data.failures.join("・")}の検証結果を取得できませんでした。</p>}
    {!current ? !failed && <p className={panel}>保存された検証結果はまだありません。</p> : <>
      <div className="flex flex-wrap justify-between gap-2">
        <div role="group" aria-label="実測値の集計方法" className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {(["sma7", "daily"] as const).map(key => <button key={key} type="button" className={segment + " disabled:opacity-50"}
            aria-pressed={active === key} disabled={!data[key]} onClick={() => setSeries(key)}>
            {key === "sma7" ? "7日平均" : "単日"}</button>)}
        </div>
        <div role="group" aria-label="検証する日数" className="flex flex-wrap rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {horizons.map(value => <button key={value} type="button" className={segment}
            aria-pressed={h === value} onClick={() => setSelected(value)}>{value}日先</button>)}
        </div>
      </div>
      <p className={muted}>対象日1日の予測値と、{active === "daily" ? "同日の実測値" :
        `対象日までの7日間の実測平均（${current.minimumDays ? current.minimumDays + "日以上" : "必要日数は不明"}）`}を比較します。</p>
      <section className={panel} key={current.run.id + "/" + h}>
        <h2 className="flex items-center gap-2 font-bold"><ChartNoAxesColumn size={19} className="text-blue-600" />{h ? h + "日先の検証" : "検証結果"}</h2>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className={muted}>{reason || "平均のずれが小さい順"}</p>
          <select className="min-h-11 max-w-full rounded-lg border border-slate-300 bg-transparent px-3 text-sm dark:bg-slate-900"
            aria-label="検証条件" value={condition} onChange={e => setPolicy(e.target.value)}>
            {policies.map(p => <option key={p} value={p}>{names.get(p) ?? p}</option>)}
          </select>
        </div>
        {current.targetError && <p role="alert">対象日の取得に失敗しました。</p>}
        <div className="mt-4 hidden grid-cols-[2fr_1fr_1fr_1fr_1fr_1.5rem] text-right text-xs text-slate-500 md:grid">
          <span className="text-left">モデル</span><span>平均のずれ</span><span>偏り</span><span>RMSE</span><span>評価件数</span>
        </div>
        {rows.map(m => {
          const valid = measured(m);
          const best = valid && m.mae === minimum;
          const dates = current.dates[m.id];
          const label = backtestLabel(m.model_name);
          return <details className="group mt-2 border-t border-slate-200 dark:border-slate-700" key={m.id}>
            <summary className="grid min-h-14 cursor-pointer list-none grid-cols-[1fr_auto_1.5rem] items-center gap-y-1 py-2 text-right text-sm tabular-nums md:grid-cols-[2fr_1fr_1fr_1fr_1fr_1.5rem]">
              <span className="text-left font-semibold [overflow-wrap:anywhere]">{label}
                {best && <span className="ml-1 inline-block rounded bg-teal-100 px-1.5 py-1 text-xs text-teal-900">{tied && "同率"}最小</span>}</span>
              <strong>{valid ? kg(m.mae) + " kg" : "未算出"}</strong>
              <span className="hidden md:block">{valid ? kg(m.bias, true) : "—"} kg</span>
              <span className="hidden md:block">{valid ? kg(m.rmse) : "—"} kg</span>
              <span className="hidden md:block">{m.n_predictions}件</span>
              <ChevronDown className="justify-self-end group-open:rotate-180" size={16} />
            </summary>
            <div className={"space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800 " + muted}>
              <p>{Object.hasOwn(MODEL_DESCRIPTIONS, m.model_name) ? MODEL_DESCRIPTIONS[m.model_name] : "保存されたモデルです。説明は登録されていません。"}</p>
              <p>評価 {m.n_predictions}件　除外 {m.n_excluded}件</p>
              {valid && <p>偏り {kg(m.bias, true)} kg　RMSE {kg(m.rmse)} kg　MAPE {kg(m.mape)} %</p>}
              <p>対象日　{dates?.length ? dates[0] + " 〜 " + dates.at(-1) : "確認できません"}</p>
            </div>
          </details>;
        })}
      </section>
      <details className={panel}>
        <summary className="cursor-pointer font-semibold">条件別の比較</summary>
        <div className="mt-3 space-y-3">
          {rows.map(m => <div key={m.id}><h3 className="font-semibold">{backtestLabel(m.model_name)}</h3>
            <div className="mt-1 grid gap-2 sm:grid-cols-3">
              {policies.map(p => {
                const item = metrics.find(x => x.model_name === m.model_name && x.eval_policy === p);
                return <div key={p} className={muted}>{names.get(p) ?? p}　{item && measured(item) ? kg(item.mae) + " kg" : "未算出"}
                  {item && <p>評価 {item.n_predictions}件・除外 {item.n_excluded}件</p>}</div>;
              })}
            </div>
          </div>)}
        </div>
      </details>
      <details className={panel}>
        <summary className="cursor-pointer font-semibold">除外日と長期イベント</summary>
        {current.tagError ? <div role="alert">イベントを取得できませんでした<ForecastAccuracyRefreshButton /></div> :
          <div className={"mt-3 space-y-2 " + muted}>
            <p>保存した計算条件と現在の記録から再構成した日付です。当時と異なる場合があります。</p>
            <p>通常日はイベント後{value("recovery_days")}日間も除外します。長期は{value("long_event_threshold")}日以上の連続で、回復期間は{value("long_event_recovery_days")}日間です。</p>
            {policies.filter(p => p !== "all_days").map(p => {
              const omitted = current.exclusions[p];
              return <p key={p}>{names.get(p) ?? p}　{!omitted ? "計算条件を確認できません" :
                omitted.length ? [...new Set(omitted)].sort().join("、") : "該当なし"}</p>;
            })}
            {current.blocks.map(b => <p key={b.start}>長期イベント　{b.start} 〜 {b.end}（{b.days}日間）</p>)}
          </div>}
      </details>
      <details className={panel}>
        <summary className="cursor-pointer font-semibold">計算条件と指標の見方</summary>
        <div className={"mt-3 space-y-2 " + muted}>
          <p>実行　{formatRunTime(current.run.created_at)}</p>
          <p>対象日　{dates.length && rows.filter(measured).every(m => current.dates[m.id]?.length)
            ? dates[0] + " 〜 " + dates.at(-1) : "確認できません"}</p>
          <p>予測の間隔　{value("origin_step_days")}日　学習の反復　{value("np_epochs")}回</p>
          <p>学習の最低件数　NeuralProphet {value("min_train_rows_np")}件、その他 {value("min_train_rows_baseline")}件</p>
          <p>平均のずれ（MAE）は予測と実測の差の絶対値の平均です。偏りがプラスなら平均すると高め、マイナスなら低めです。</p>
          <p>RMSEは大きなずれを重く見る指標、MAPEは実測に対するずれの割合の平均です。件数は評価できた予測の数です。</p>
        </div>
      </details>
    </>}
  </div>;
}
