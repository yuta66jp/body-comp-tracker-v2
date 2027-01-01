"use client";

import { formatNutrient } from "@/lib/utils/nutritionPrecision";
import { useContext } from "react";
import { ChevronDown } from "lucide-react";
import { LogEditorLauncher } from "./DashboardControls";
import { RecentMeal } from "./RecentMeal";
import { buildGoogleHealthDailyMetricMap, formatGoogleHealthDailyMetricLine, type GoogleHealthDailyMetricForDisplay } from "@/lib/googleHealth/displayMetrics";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import { DAY_TAGS, DAY_TAG_LABELS } from "@/lib/utils/dayTags";
import { computeWeightDelta } from "@/lib/utils/recentLogsUtils";
import { formatConditionSummary } from "@/lib/utils/trainingType";
import { getNutritionState, nutritionStateLabels } from "@/lib/utils/nutritionRecord";

interface RecentLogsCardsProps {
  rows: DashboardDailyLog[];
  ascending: DashboardDailyLog[];
  today: string;
  googleHealthMetrics?: GoogleHealthDailyMetricForDisplay[];
  healthFailed?: boolean;
  seasonMap?: Map<string, string>;
}

function grams(value: number | null) {
  return value == null ? "不明" : formatNutrient(value, 1) + " g";
}

// 一覧と日別詳細は全画面幅で同じ要素を使い、画面幅を変えても選択を保つ。
export function RecentLogsCards({ rows, ascending, today, googleHealthMetrics = [], healthFailed, seasonMap }: RecentLogsCardsProps) {
  const editor = useContext(LogEditorLauncher);
  const metrics = buildGoogleHealthDailyMetricMap(googleHealthMetrics);
  return (
    <ul id="recent-logs" className="divide-y divide-slate-100 dark:divide-slate-700">
      {rows.map((log, index) => {
        const date = log.log_date;
        const delta = computeWeightDelta(ascending, log);
        const previous = ascending[ascending.findIndex(item => item.log_date === date) - 1];
        const state = getNutritionState(log, today);
        const season = seasonMap?.get(date);
        const tags = DAY_TAGS.filter(key => log[key]).map(key => DAY_TAG_LABELS[key]);
        const condition = formatConditionSummary(log);
        const metric = metrics.get(date);

        return (
          <li key={date + "-" + index}>
            <details className="group/log">
              <summary className="grid min-h-14 cursor-pointer list-none grid-cols-[minmax(0,auto)_minmax(0,auto)_minmax(0,1fr)_1rem] [overflow-wrap:anywhere] items-center gap-x-2 gap-y-0.5 rounded-lg py-2 text-xs tabular-nums hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-500 sm:grid-cols-[1fr_1fr_1fr_1fr_1rem] sm:gap-3 sm:text-sm dark:hover:bg-slate-800 [&::-webkit-details-marker]:hidden">
                <time dateTime={date} className="row-span-2 font-semibold sm:row-auto">
                  {date.slice(date.slice(0, 4) === today.slice(0, 4) ? 5 : 0).replaceAll("-", "/")}
                </time>
                <span className="row-span-2 font-semibold sm:row-auto">{log.weight?.toFixed(1)} kg</span>
                <span className="text-right font-medium sm:text-left">
                  {state !== "missing" ? formatNutrient(log.calories, 0) + " kcal" : "—"}
                </span>
                <span className={`col-start-3 row-start-2 text-right text-xs sm:col-auto sm:row-auto sm:text-left ${state === "draft" ? "text-blue-700 dark:text-blue-300" : "text-slate-600 dark:text-slate-300"}`}>
                  {nutritionStateLabels[state]}
                </span>
                <ChevronDown size={16} aria-hidden className="col-start-4 row-span-2 row-start-1 text-slate-500 group-open/log:rotate-180 sm:col-auto sm:row-auto" />
              </summary>
              <div className="mb-2 space-y-2 rounded-xl bg-slate-50 p-3 text-sm [overflow-wrap:anywhere] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <p className="break-words font-semibold"><span>{date}</span>{season && <> ・ <span>{season}</span></>}</p>
                {previous && delta !== null && (
                  <p>体重の前回比（{previous.log_date}）{delta > 0 ? "+" : ""}{delta.toFixed(1)} kg</p>
                )}
                <RecentMeal log={log} today={today} ascending={ascending} />
                {state !== "missing" && <p>日合計　P {grams(log.protein)} / F {grams(log.fat)} / C {grams(log.carbs)}</p>}
                {tags.length > 0 && <p>{tags.join(" ・ ")}</p>}
                {condition && <p>{condition}</p>}
                {healthFailed ? <p>Google Health の記録を取得できませんでした。</p> : (
                  <p>Google Health　{formatGoogleHealthDailyMetricLine(metric)}</p>
                )}
                {editor && (
                  <button type="button" onClick={event => editor.current?.openDate(date, event.currentTarget)}
                    className="min-h-11 rounded-xl bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700">
                    この日を編集
                  </button>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
