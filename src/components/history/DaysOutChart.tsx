"use client";

import { useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
} from "recharts";
import type { TooltipValueType } from "recharts";
import { useIsDark } from "@/lib/hooks/useIsDark";
import { buildTooltipStyle } from "@/lib/utils/rechartsFormatter";

const MAX_DEFAULT_PAST = 2; // デフォルトで表示する過去シーズン数

interface DotRenderProps {
  cx?: number;
  cy?: number;
  payload: { daysOut: number };
}

interface DaysOutChartProps {
  data: Array<Record<string, number | null>>;
  seasons: string[];
  currentSeason?: string;
  /** 今日の daysOut (大会前は負値). 指定すると「今日」基準線を描画する */
  todayDaysOut?: number | null;
  deadlineLabel?: "大会日" | "目標日";
}

// 過去シーズン: 古→新 でグレー系（薄→濃）
const PAST_COLORS = ["#d1d5db", "#9ca3af", "#6b7280", "#4b5563", "#374151"];

/** シーズンの最後の非 null daysOut 値を返す */
function lastNonNullDaysOut(
  data: Array<Record<string, number | null>>,
  season: string
): number | null {
  let last: number | null = null;
  for (const row of data) {
    if (row[season] !== null && row[season] !== undefined) {
      last = row.daysOut as number;
    }
  }
  return last;
}

export function DaysOutChart({ data, seasons, currentSeason, todayDaysOut, deadlineLabel = "大会日" }: DaysOutChartProps) {
  const [showAll, setShowAll] = useState(false);
  const isDark = useIsDark();
  const gridColor = isDark ? "#334155" : "#f0f0f0";
  const tickColor = isDark ? "#94a3b8" : "#64748b";
  const tooltipStyle = buildTooltipStyle(isDark);

  // 呼び出し元のseason開始日順を維持し、選択中だけ末尾へ移動する。
  const sortedSeasons = [
    ...seasons.filter((season) => season !== currentSeason),
    ...(currentSeason && seasons.includes(currentSeason) ? [currentSeason] : []),
  ];

  const pastSeasons = sortedSeasons.filter((s) => s !== currentSeason);
  const displayedPastSeasons = showAll ? pastSeasons : pastSeasons.slice(-MAX_DEFAULT_PAST);
  const hiddenCount = pastSeasons.length - displayedPastSeasons.length;

  // 各シーズンの最終 daysOut を事前計算（レンダリング中の再計算を避ける）
  const lastDaysOutMap = new Map<string, number | null>();
  for (const season of [...displayedPastSeasons, ...(currentSeason ? [currentSeason] : [])]) {
    lastDaysOutMap.set(season, lastNonNullDaysOut(data, season));
  }

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
      <h2 className="mb-1 text-base font-semibold text-gray-700 dark:text-slate-200">シーズン比較（{deadlineLabel}基準）</h2>
      <p className="mb-4 text-xs text-gray-400 dark:text-slate-500">
        X 軸: {deadlineLabel}を 0 として遡った日数 | Y 軸: 体重 7 日移動平均 (kg)
      </p>
      <ResponsiveContainer width="100%" height={320}>
        <LineChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
          <XAxis
            dataKey="daysOut"
            type="number"
            domain={["dataMin", 0]}
            tick={{ fontSize: 11, fill: tickColor }}
            tickFormatter={(v: number) => `${v}日`}
            label={{ value: `${deadlineLabel}まで`, position: "insideBottomRight", fontSize: 10, offset: -4, fill: tickColor }}
          />
          <YAxis
            domain={["auto", "auto"]}
            tick={{ fontSize: 11, fill: tickColor }}
            width={48}
            tickFormatter={(v: number) => `${v}kg`}
          />
          <Tooltip
            {...tooltipStyle}
            formatter={(v: TooltipValueType | undefined, name: number | string | undefined) => [
              v != null ? `${Number(v).toFixed(1)} kg` : "—",
              name ?? "",
            ]}
            labelFormatter={(label: unknown) => `${deadlineLabel} ${Math.abs(Number(label))} 日前`}
          />
          <Legend />
          <ReferenceLine x={0} stroke="#ef4444" strokeDasharray="4 4" label={{ value: deadlineLabel, fontSize: 10 }} />
          {todayDaysOut != null && (
            <ReferenceLine
              x={todayDaysOut}
              stroke="#3b82f6"
              strokeDasharray="4 4"
              label={{ value: "今日", position: "top", fontSize: 10, fill: "#3b82f6" }}
            />
          )}

          {/* 過去シーズン（グレー系・末端ドット付き） */}
          {displayedPastSeasons.map((season, i) => {
            const color = PAST_COLORS[i % PAST_COLORS.length];
            const endDaysOut = lastDaysOutMap.get(season);
            return (
              <Line
                key={season}
                type="monotone"
                dataKey={season}
                stroke={color}
                strokeWidth={1.5}
                dot={(props: DotRenderProps) => {
                  const { cx, cy, payload } = props;
                  if (payload.daysOut !== endDaysOut) return <g />;
                  return (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={4}
                      fill={color}
                      stroke="#fff"
                      strokeWidth={1.5}
                    />
                  );
                }}
                connectNulls={false}
              />
            );
          })}

          {/* 現在シーズン（赤・太線・大ドット） */}
          {currentSeason && (() => {
            const endDaysOut = lastDaysOutMap.get(currentSeason);
            return (
              <Line
                key={currentSeason}
                type="monotone"
                dataKey={currentSeason}
                stroke="#ef4444"
                strokeWidth={2.5}
                dot={(props: DotRenderProps) => {
                  const { cx, cy, payload } = props;
                  if (payload.daysOut !== endDaysOut) return <g />;
                  return (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={6}
                      fill="#ef4444"
                      stroke="#fff"
                      strokeWidth={2}
                    />
                  );
                }}
                connectNulls={false}
              />
            );
          })()}
        </LineChart>
      </ResponsiveContainer>

      {/* シーズン表示切替トグル */}
      {(hiddenCount > 0 || (showAll && pastSeasons.length > MAX_DEFAULT_PAST)) && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700 dark:border-slate-600 dark:text-slate-400 dark:hover:border-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            {showAll
              ? "シーズンを折りたたむ"
              : `+ ${hiddenCount} シーズン前の比較を表示`}
          </button>
        </div>
      )}
    </div>
  );
}
