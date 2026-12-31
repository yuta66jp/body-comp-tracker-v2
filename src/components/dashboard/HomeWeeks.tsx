"use client";

import Link from "next/link";
import { useState } from "react";
import type { Week } from "@/lib/queries/weeklyForecasts";
import type { QueryResult } from "@/lib/queries/queryResult";
import { forecastPlan } from "@/lib/utils/forecastPlan";
import { horizonNames, isHorizon, type Horizon } from "@/lib/utils/weeklyForecast";
import { kg, weekStatus } from "@/lib/utils/weekMetrics";
import { modelName, recipe, reasonText, optionClass, panel, muted } from "@/app/forecast-accuracy/presentation";

export function HomeWeeks({ result, today }: { result: QueryResult<Week[]>; today: string }) {
  const [h, setH] = useState<Horizon>(() => {
    const previous = typeof window !== "undefined" && history.state?.forecastReturn?.h;
    return isHorizon(previous) ? previous : 7;
  });
  if (result.kind === "error") return <p role="alert">週平均予測を取得できませんでした。再読み込みしてください。</p>;
  const week = result.data.find(w => w.horizon === h);
  const plan = week && forecastPlan(week);
  const changed = ["jump", "gap"].includes(week?.primary.config.branch ?? "");
  return <section aria-label="週平均の予測" className={panel + " mb-4 space-y-3"}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">週平均の予測</h2>
      <div className="grid w-full grid-cols-3 rounded-xl bg-slate-100 p-1 dark:bg-slate-800 sm:w-auto">
        {([7, 14, 30] as const).map(x => <button type="button" key={x} aria-pressed={x === h}
          onClick={() => setH(x)} className={optionClass}>{horizonNames[x]}</button>)}
      </div>
    </div>
    {!week ? <p className={muted}>週平均の予測はまだありません。</p> : <>
      <p className={muted}>{week.week_start} 〜 {week.week_end}{h === 30 && "（参考）"}</p>
      {week.mode !== "served" ? <p>{weekStatus(week)}　{reasonText(week)}。最終測定　{week.observed_until ?? "なし"}</p>
        : week.week_end < today ? <p>対象週が終了しました。新しい予測を待っています。</p> : <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <strong className="text-3xl tabular-nums text-blue-700 dark:text-blue-300">{kg(week.primary.value ?? null)} kg</strong>
            {plan != null && <p>計画差　<strong>{kg(week.primary.value! - plan, true)} kg</strong></p>}
          </div>
          {plan != null && <p className={muted}>予測平均 − 当時の計画平均（{kg(plan)} kg）。プラスは計画より高めです。</p>}
        </>}
      <details className={muted}>
        <summary className="cursor-pointer py-3">予測時の条件</summary>
        <p>{week.origin}　{modelName(changed ? "k_mean" : week.primaryId)}（{week.primary.version}）</p>
        <p>{recipe(week.primary.config.weights)}{changed && "（測定間隔または急変による切替）"}</p>
        <p>最終測定日　{week.observed_until ?? "なし"}　{week.context.season?.name ?? "シーズン未確認"}</p>
      </details>
      <Link id="forecast-accuracy-link" href={{ pathname: "/forecast-accuracy", query: { forecast: week.id } }}
        prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-blue-700 dark:text-blue-300"
        onNavigate={() => history.replaceState({ ...history.state, forecastReturn: { h, y: window.scrollY } }, "")}>
        この予測の精度を見る
      </Link>
    </>}
  </section>;
}
