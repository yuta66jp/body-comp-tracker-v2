"use client";

import { useId } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useIsDark } from "@/lib/hooks/useIsDark";
import type { TdeeDay } from "@/lib/utils/tdeeTimeline";
import { amount } from "./format";

export type ChartMode = "both" | "tdee";
interface Props {
  data: TdeeDay[];
  mode: ChartMode;
  daily: boolean;
  profile: boolean;
}

interface Series {
  key: "tdee14d" | "tdee7d" | "intake" | "tdee" | "theoretical";
  label: string;
  color: string;
  dash?: string;
}

function visibleLines(data: TdeeDay[], mode: ChartMode, daily: boolean, profile: boolean, dark: boolean) {
  const lines: Series[] = [
    { key: "tdee14d", label: "推定TDEE 14日平均", color: dark ? "#ffad56" : "#e57720" },
    mode === "both" ? { key: "intake", label: "摂取 7日平均", color: dark ? "#77a6ff" : "#3675e5" }
      : { key: "tdee7d", label: "推定TDEE 7日平均", color: dark ? "#bf94ff" : "#8855cf", dash: "6 4" },
  ];
  if (daily) lines.push({ key: "tdee", label: "日別の推定TDEE", color: dark ? "#adc6dc" : "#637b93", dash: "2 4" });
  if (profile) lines.push({ key: "theoretical", label: "設定値からの推定", color: dark ? "#5ed9b8" : "#09785f", dash: "9 5" });
  return lines.filter(line => data.some(row => row[line.key] !== null));
}

export function TdeeDetailChart({ data, mode, daily, profile }: Props) {
  const id = useId();
  const dark = useIsDark();
  const lines = visibleLines(data, mode, daily, profile, dark);
  const tick = { fontSize: 11, fill: dark ? "#aabdd7" : "#5d708a" };
  if (!lines.length) return <p className="py-12 text-center text-sm">この期間に表示できるデータはありません。</p>;

  return (
    <>
      <div className="relative mt-3 h-[164px] min-w-0 sm:h-[230px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 14, bottom: 0, left: 0 }}>
            <defs>
              {lines.map(line => <linearGradient key={line.key} id={id + line.key} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={line.color} stopOpacity={0.14} />
                <stop offset="100%" stopColor={line.color} stopOpacity={0.01} />
              </linearGradient>)}
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 4" stroke={dark ? "#314259" : "#dce5f0"} />
            <XAxis dataKey="date" tick={tick} tickLine={false} axisLine={false} tickMargin={8}
              tickFormatter={(v: string) => v.slice(5).replace("-", "/")} interval="preserveStartEnd" minTickGap={23} />
            <YAxis width={46} tick={tick} tickLine={false} axisLine={false} allowDecimals={false}
              domain={[(v: number) => Math.floor((v - 30) / 50) * 50, (v: number) => Math.ceil((v + 30) / 50) * 50]}
              tickFormatter={(v: number) => amount(v)} />
            <Tooltip formatter={value => amount(Number(value), false, " kcal")} />
            {lines.map(({ key, label, color, dash }) => {
              const common = { dataKey: key, name: label, stroke: color, connectNulls: false, isAnimationActive: false,
                dot: ({ cx, cy, index }: { cx?: number; cy?: number; index: number }) =>
                  cx != null && cy != null && data[index]?.[key] != null &&
                  data[index - 1]?.[key] == null && data[index + 1]?.[key] == null
                    ? <circle key={index} cx={cx} cy={cy} r={3} fill={color} /> : <g key={index} /> };
              return dash
                ? <Line key={key} {...common} type="linear" strokeWidth={key === "tdee7d" ? 2.1 : 1.5} strokeDasharray={dash} />
                : <Area key={key} {...common} type="monotone" strokeWidth={2.5} fill={"url(#" + id + key + ")"} />;
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
        {lines.map(({ key, label, color, dash }) => <span key={key} className="inline-flex items-center gap-1.5">
          <svg width="21" height="8" aria-hidden><path d="M0 4H21" stroke={color} strokeWidth={2.5} strokeDasharray={dash} /></svg>
          {label}
        </span>)}
      </div>
    </>
  );
}
