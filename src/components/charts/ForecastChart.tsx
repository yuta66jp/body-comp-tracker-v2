"use client";

import { useState } from "react";
import {
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import type { DashboardDailyLog, Prediction } from "@/lib/supabase/types";
import { makeTooltipFormatter } from "@/lib/utils/rechartsFormatter";
import { toJstDateStr, addDaysStr, dateRangeStr } from "@/lib/utils/date";
import type { MonthlyGoalEntry } from "@/lib/utils/monthlyGoalPlan";
import { buildMonthlyGoalDateMap } from "@/lib/utils/monthlyGoalVisualization";
import { buildForecastMap, dailyTrend, buildYAxisConfig, weightZoomAxis } from "@/lib/utils/forecastUtils";
import type { RangeTab } from "@/lib/utils/forecastUtils";
import { useIsDark } from "@/lib/hooks/useIsDark";
import { buildTooltipStyle } from "@/lib/utils/rechartsFormatter";

interface ForecastChartProps {
  logs: DashboardDailyLog[];
  predictions: Prediction[];
  sma7: Array<{ date: string; value: number }>;
  goalWeight?: number;
  contestDate?: string;
  /** "Cut" | "Bulk" — contestDate 参照線のラベル切り替えに使用 */
  phase?: string;
  /** #101 の plan entries。渡すと月次目標ステップラインを描画し monthlyTarget は非表示になる */
  monthlyGoalEntries?: MonthlyGoalEntry[];
}

interface ChartPoint {
  date: string;
  actual?: number;
  forecast?: number;
  sma7?: number;
  ewTrend?: number;
  monthlyGoalTarget?: number;
}

const RANGE_TABS: { key: RangeTab; label: string }[] = [
  { key: "default", label: "全体" },
  { key: "7d",      label: "7日" },
  { key: "31d",     label: "31日" },
  { key: "60d",     label: "60日" },
];

export function ForecastChart({
  logs,
  predictions,
  sma7,
  goalWeight,
  contestDate,
  phase,
  monthlyGoalEntries,
}: ForecastChartProps) {
  const [rangeTab, setRangeTab] = useState<RangeTab>("default");
  const [zoomed, setZoomed] = useState(false);
  const isDark = useIsDark();
  const chartColors = {
    axis:     isDark ? "#94a3b8" : "#64748b",
    grid:     isDark ? "#334155" : "#f1f5f9",
    tickText: isDark ? "#94a3b8" : "#64748b",
  };
  const tooltipStyle = buildTooltipStyle(isDark);

  const today = toJstDateStr();

  // 旧データに残った予定日の体重で予測の開始日を動かさない。
  const actualMap = new Map<string, number>();
  for (const { log_date, weight } of logs) {
    if (log_date <= today && weight !== null && Number.isFinite(weight) && weight > 0) {
      actualMap.set(log_date, weight);
    }
  }
  const latestLogDate = [...actualMap.keys()].sort().at(-1) ?? today;
  const sma7Map = new Map(sma7.map((d) => [d.date, d.value]));
  const forecastMap = buildForecastMap(predictions, latestLogDate);

  // EW Linear Trend: SMA7 ベース指数加重線形回帰の短期補助線 (最終実測日翌日〜30日先)
  // 体重未入力日の移動平均を追加の観測として数えない。
  const { points: ewForecastPoints, note: trendNote } = dailyTrend(actualMap, sma7Map, latestLogDate, today);
  const ewTrendMap = new Map(ewForecastPoints.map((p) => [p.date, p.value]));

  // タブごとの表示範囲
  const lastForecastDate = predictions.length > 0
    ? [...predictions].sort((a, b) => b.ds.localeCompare(a.ds))[0]!.ds
    : today;
  // EW 補助線の最終日 (latestLogDate + 30 日、点がなければ今日)
  const lastEwDate = ewForecastPoints.at(-1)?.date ?? today;

  let viewStartStr: string;
  let viewEndStr: string;

  if (rangeTab === "7d") {
    viewStartStr = addDaysStr(latestLogDate, -6) ?? today;  // 最新測定日を含む7日間
    viewEndStr = latestLogDate;
  } else if (rangeTab === "31d") {
    viewStartStr = addDaysStr(latestLogDate, -30) ?? today; // 最新測定日を含む31日間
    viewEndStr = latestLogDate;
  } else if (rangeTab === "60d") {
    // 60d: 30日前を起点に固定60日窓（start から 59日後 = inclusive で60日）
    // 「直近1ヶ月の実績 + 近未来予測」を一定スパンで確認できるビュー
    viewStartStr = addDaysStr(latestLogDate, -30) ?? today;
    viewEndStr = addDaysStr(viewStartStr, 59) ?? today;
  } else {
    // default: 45日前〜 contestDate+15 (なければ lastForecastDate / lastEwDate の最大)
    viewStartStr = addDaysStr(today, -45) ?? today;
    const preferredEnd = contestDate ? addDaysStr(contestDate, 15) ?? contestDate : null;
    viewEndStr = preferredEnd ?? [lastForecastDate, lastEwDate].reduce((a, b) => (a > b ? a : b));
  }

  const allDates = dateRangeStr(viewStartStr, viewEndStr);

  // 月次目標ステップ系列 (plan entries がある場合のみ)
  const monthlyGoalDateMap =
    monthlyGoalEntries && monthlyGoalEntries.length > 0
      ? buildMonthlyGoalDateMap(monthlyGoalEntries, allDates)
      : new Map<string, number>();

  const data: ChartPoint[] = allDates.map((date) => ({
    date,
    actual: actualMap.get(date),
    sma7: sma7Map.get(date),
    // forecast/ewTrend は 全体・60日ビューで表示（7d/31d は実測期間のみのため非表示）
    forecast: rangeTab === "default" || rangeTab === "60d" ? forecastMap.get(date) : undefined,
    ewTrend: rangeTab === "default" || rangeTab === "60d" ? ewTrendMap.get(date) : undefined,
    monthlyGoalTarget: monthlyGoalDateMap.get(date),
  }));

  // contestDate が今日より前かどうか (参照線のスタイル切り替えに使用)
  // 未来・当日: 実線 + 赤、過去: 点線 + 低コントラスト + "（終了）" ラベル
  const isContestPast = contestDate ? contestDate < today : false;

  // Y 軸範囲
  const visibleActual = allDates
    .map((d) => actualMap.get(d))
    .filter((v): v is number => v !== undefined);
  const showFutureSeries = rangeTab === "default" || rangeTab === "60d";
  const visibleForecast = showFutureSeries
    ? allDates.map((d) => forecastMap.get(d)).filter((v): v is number => v !== undefined)
    : [];
  const visibleEwTrend = showFutureSeries
    ? allDates.map((d) => ewTrendMap.get(d)).filter((v): v is number => v !== undefined)
    : [];
  // 月次目標ステップの Y 軸範囲への反映 (plan がある場合)
  const visibleMonthlyGoalTargets = [...monthlyGoalDateMap.values()];
  const rangeWeights = [
    ...visibleActual,
    ...visibleForecast,
    ...visibleEwTrend,
    ...visibleMonthlyGoalTargets,
    ...(goalWeight && showFutureSeries ? [goalWeight] : []),
  ];

  const zoom = weightZoomAxis([...rangeWeights, ...data.map(point => point.sma7)]);
  const activeZoom = zoomed ? zoom : null;

  // タブごとのパディング（7日は±1.5kg、31日は±2.5kg、全体/60日は広め）
  const yPad = rangeTab === "7d" ? 1.5 : rangeTab === "31d" ? 2.5 : 1;
  const dataMin = rangeWeights.length > 0 ? Math.min(...rangeWeights) : 55;
  const dataMax = rangeWeights.length > 0 ? Math.max(...rangeWeights) : 80;
  const yMin = showFutureSeries
    ? Math.min(55, Math.floor(dataMin - yPad))
    : Math.floor((dataMin - yPad) * 10) / 10;
  const yMax = Math.ceil((dataMax + yPad) * 10) / 10;

  // Y軸 tick 配列とラベルフォーマッタ（buildYAxisConfig に委譲）
  // step: 7d=0.5kg / 31d=1kg / 60d=2kg / default=3kg（固定間隔・全ラベル表示）
  const { ticks: yTicks, formatter: yTickFormatter } = buildYAxisConfig(rangeTab, yMin, yMax);

  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
      {/* ヘッダー + タブ */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">体重推移・予測</h2>
        <div role="group" aria-label="表示期間" className="flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-600 dark:bg-slate-800">
          {RANGE_TABS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setRangeTab(key)}
              aria-pressed={rangeTab === key}
              className={`min-h-11 rounded-md px-3 py-1 text-xs sm:min-h-9 font-medium transition-colors ${
                rangeTab === key
                  ? "bg-white text-slate-800 shadow-sm dark:bg-slate-700 dark:text-slate-100"
                  : "text-slate-600 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {predictions.length === 0 ? (
        <div className="flex flex-col py-4 items-center justify-center gap-2 text-center">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">予測データがありません</p>
          <p className="text-xs text-slate-400 dark:text-slate-500">予測が利用できるようになると、ここに推移が表示されます。</p>
        </div>
      ) : null}

      {predictions.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-1 text-xs">
          <span className="tabular-nums text-slate-600 dark:text-slate-300">
            {viewStartStr.replaceAll("-", "/")}〜{viewEndStr.replaceAll("-", "/")}
          </span>
          <button type="button" disabled={!zoom} onClick={() => setZoomed(value => !value)}
            aria-pressed={!!activeZoom}
            className="min-h-11 rounded-lg px-2 font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:text-slate-500 dark:text-blue-300 dark:hover:bg-slate-800">
            {activeZoom ? "縦軸を拡大中 ・ 元に戻す" : "縦軸を拡大"}
          </button>
        </div>
      )}
      {predictions.length > 0 && <ResponsiveContainer width="100%" height={350}>
        <ComposedChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: chartColors.tickText }}
            tickFormatter={(v: string) => v.slice(5)}
            minTickGap={rangeTab === "7d" ? 0 : rangeTab === "60d" ? 25 : 30}
            stroke={chartColors.axis}
          />
          <YAxis
            domain={activeZoom ? [activeZoom.min, activeZoom.max] : [yMin, yMax]}
            tick={{ fontSize: 11, fill: chartColors.tickText }}
            tickFormatter={yTickFormatter}
            ticks={activeZoom?.ticks ?? yTicks}
            width={52}
            stroke={chartColors.axis}
          />
          <Tooltip
            formatter={makeTooltipFormatter(
              (v) => `${v.toFixed(1)} kg`,
              {
                actual:            "実測",
                sma7:              "7日平均",
                forecast:          "AI予測",
                ewTrend:           "直近トレンド",
                monthlyGoalTarget: "月次目標",
              },
            )}
            labelFormatter={(label: unknown) => String(label)}
            {...tooltipStyle}
          />

          {/* 参照線（全体・60日ビュー） */}
          {showFutureSeries && goalWeight && (
            <ReferenceLine
              y={goalWeight}
              stroke="#ef4444"
              strokeDasharray="4 2"
              label={{ value: "Goal", fontSize: 10, fill: "#ef4444" }}
            />
          )}
          <ReferenceLine
            x={today}
            stroke={chartColors.axis}
            strokeDasharray="4 4"
            label={{ value: "今日", fontSize: 10, fill: chartColors.axis }}
          />
          {showFutureSeries && contestDate && (
            <ReferenceLine
              x={contestDate}
              stroke={isContestPast ? (isDark ? "#64748b" : "#94a3b8") : "#ef4444"}
              strokeWidth={isContestPast ? 1 : 2}
              strokeDasharray={isContestPast ? "4 4" : undefined}
              label={{
                value: `${phase === "Bulk" ? "目標日" : "大会"}${isContestPast ? "（終了）" : ""}`,
                fontSize: 10,
                fill: isContestPast ? (isDark ? "#64748b" : "#94a3b8") : "#ef4444",
                position: "top",
              }}
            />
          )}

          {/* 実測（青ドット） */}
          <Line
            type="monotone"
            dataKey="actual"
            stroke="rgba(0,191,255,0.5)"
            strokeWidth={0}
            dot={{ r: rangeTab === "7d" ? 5 : 3, fill: "rgba(0,191,255,0.6)", strokeWidth: 0 }}
            connectNulls={false}
          />
          {/* 7日平均（シアン実線） */}
          <Line
            type="monotone"
            dataKey="sma7"
            stroke="#00BFFF"
            strokeWidth={2}
            dot={false}
            connectNulls
          />
          {/* AI予測（全体・60日ビュー） */}
          {showFutureSeries && (
            <Line
              type="monotone"
              dataKey="forecast"
              stroke="rgba(255,136,0,0.9)"
              strokeWidth={3}
              dot={false}
              connectNulls
            />
          )}
          {/* EW Linear Trend 補助線（全体・60日ビュー・最終実測日翌日〜30日先）
              SMA7入力 + 指数加重線形回帰。直近変化の短期参考線。
              主線 (NeuralProphet) より細く破線で補助線として扱う。 */}
          {showFutureSeries && ewForecastPoints.length > 0 && (
            <Line
              type="monotone"
              dataKey="ewTrend"
              stroke="#10b981"
              strokeWidth={1.5}
              strokeDasharray="5 3"
              dot={false}
              connectNulls
            />
          )}
          {/* 月次目標ステップライン (plan entries がある場合のみ)
              type="stepAfter": 現在点の値を次点の x まで保持し、月境界で垂直に段差が生じる。
              月内フラット・月ごとに変わるステップ表現を実現する。 */}
          {monthlyGoalDateMap.size > 0 && (
            <Line
              type="stepAfter"
              dataKey="monthlyGoalTarget"
              stroke="#8b5cf6"
              strokeWidth={1.5}
              strokeDasharray="5 3"
              dot={false}
              connectNulls={false}
              legendType="line"
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>}
      {predictions.length > 0 && (
        <ul aria-label="グラフの凡例" className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-slate-700 dark:text-slate-200">
          <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-sky-400" />実測</li>
          <li className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-sky-400" />7日平均</li>
          {showFutureSeries && (
            <li className="flex items-center gap-1.5"><span className="w-4 border-t-[3px] border-orange-500" />AI予測
              <span className="hidden sm:inline">（NeuralProphet）</span>
            </li>
          )}
          {showFutureSeries && ewForecastPoints.length > 0 && (
            <li className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-emerald-500" />直近トレンド予測</li>
          )}
          {monthlyGoalDateMap.size > 0 && (
            <li className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-violet-500" />月次目標</li>
          )}
        </ul>
      )}
      {predictions.length > 0 && showFutureSeries && trendNote && (
        <p className="mt-2 text-center text-xs text-slate-600 dark:text-slate-300">{trendNote}</p>
      )}
      {predictions.length > 0 && showFutureSeries && (
        <details className="mt-2 text-xs text-slate-600 sm:hidden dark:text-slate-300">
          <summary className="py-3">AI予測について</summary>
          体重の予測には NeuralProphet を使用しています。
        </details>
      )}
    </div>
  );
}
