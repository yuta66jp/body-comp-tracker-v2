"use client";

import { useId, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Area, Bar, ReferenceLine, type BarShapeProps, CartesianGrid, ComposedChart, Line, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { useIsDark } from "@/lib/hooks/useIsDark";
import type { TdeeDay } from "@/lib/utils/tdeeTimeline";
import { longDate } from "./TdeeDayDetail";
import { amount, balanceBar, barLabels } from "./format";

const barColors = { good: "#0b9679", neutral: "#73869e", bad: "#d86278", unknown: "#9a8fad" };

function renderBar({ x, y, width, height, payload }: BarShapeProps) {
  const row: TdeeDay = payload;
  const tone = balanceBar(row);
  if (!tone || x == null || y == null || width == null || height == null) return <g />;
  return <rect x={x} y={Math.min(y, y + height)} width={Math.max(width, 0.4)}
    height={Math.max(1, Math.abs(height))} rx={Math.min(3, width / 4)} fill={barColors[tone]} />;
}

export type ChartMode = "both" | "tdee" | "net";
interface Props {
  data: TdeeDay[];
  mode: ChartMode;
  daily: boolean;
  profile: boolean;
  selected: number | null;
  onPick: (index: number) => void;
  seekRef: RefObject<HTMLDivElement | null>;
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

function DateSelector({ data, mode, selected, onPick, seekRef }: Props) {
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const last = data.length - 1;
  const current = selected ?? last;
  const clamp = (i: number) => Math.max(0, Math.min(last, i));
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    const fraction = (e.clientX - bounds.left) / Math.max(1, bounds.width);
    return clamp(mode === "net" ? Math.floor(fraction * data.length) : Math.round(fraction * last));
  };
  const offset = (index: number) => mode === "net" || !last ? (index + 0.5) / data.length : index / last;
  const focus = selected ?? hover;
  const day = data[current]!;
  const values = mode === "net" ? "平均収支 " + amount(day.balance, true, " kcal/日")
    : "推定TDEE14日平均 " + amount(day.tdee14d, false, " kcal/日") + "、" +
      (mode === "both" ? "摂取7日平均 " + amount(day.intake, false, " kcal/日") : "推定TDEE7日平均 " + amount(day.tdee7d, false, " kcal/日"));
  return (
    <div role="slider" tabIndex={0} ref={seekRef} aria-label="グラフで日付を選択"
      aria-valuemin={0} aria-valuemax={last} aria-valuenow={current} aria-valuetext={longDate(day.date) + "、" + values}
      className="absolute top-2 right-[14px] bottom-[30px] left-[46px] scroll-my-20 cursor-crosshair touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-blue-500"
      onKeyDown={e => {
        const keys: Record<string, number> = { Home: 0, End: last, ArrowLeft: current - 1, ArrowDown: current - 1,
          ArrowRight: current + 1, ArrowUp: current + 1, Enter: current, " ": current };
        const target = keys[e.key];
        if (typeof target === "number") { e.preventDefault(); onPick(clamp(target)); }
      }}
      onPointerDown={e => {
        if (e.button !== 0 || !e.isPrimary) return;
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus({ preventScroll: true });
        if (e.pointerType === "mouse") onPick(at(e));
      }}
      onPointerMove={e => {
        if (!drag.current) {
          if (e.pointerType === "mouse" && selected === null) setHover(at(e));
        } else if (drag.current.id === e.pointerId) {
          const dx = Math.abs(e.clientX - drag.current.x);
          if (dx > 7 && dx > Math.abs(e.clientY - drag.current.y)) onPick(at(e));
        }
      }}
      onPointerUp={e => {
        const start = drag.current;
        if (!start || start.id !== e.pointerId) return;
        drag.current = null;
        const dy = Math.abs(e.clientY - start.y);
        if (dy < 10 || Math.abs(e.clientX - start.x) > dy) onPick(at(e));
      }}
      onPointerLeave={() => setHover(null)}
      onPointerCancel={() => { drag.current = null; setHover(null); }}>
      {focus !== null && <span aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-dashed border-slate-500 dark:border-slate-300" style={{ left: offset(focus) * 100 + "%" }} />}
    </div>
  );
}

export function TdeeDetailChart(props: Props) {
  const { data, mode, daily, profile } = props;
  const id = useId();
  const dark = useIsDark();
  const bars = mode === "net";
  const lines = bars ? [] : visibleLines(data, mode, daily, profile, dark);
  const tick = { fontSize: 11, fill: dark ? "#aabdd7" : "#5d708a" };
  if (bars && !data.some(row => row.balance !== null)) {
    return <p className="py-12 text-center text-sm">摂取7日平均と推定TDEE14日平均が揃うと、収支を確認できます。</p>;
  }
  if (!bars && !lines.length) return <p className="py-12 text-center text-sm">この期間に表示できるデータはありません。</p>;

  return (
    <>
      <div className="relative mt-3 h-[164px] min-w-0 sm:h-[230px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 14, bottom: 0, left: 0 }}>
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
              domain={bars ? [(v: number) => Math.min(-100, v - 50), (v: number) => Math.max(100, v + 50)] : [(v: number) => Math.floor((v - 30) / 50) * 50, (v: number) => Math.ceil((v + 30) / 50) * 50]}
              tickFormatter={(v: number) => amount(v, bars)} />
            {bars && <ReferenceLine y={0} stroke={tick.fill} strokeWidth={1.25} />}
            {bars && <Bar dataKey="balance" name="平均収支" maxBarSize={32} shape={renderBar} isAnimationActive={false} />}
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
        <DateSelector {...props} />
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
        {bars && (Object.keys(barLabels) as (keyof typeof barLabels)[]).map(tone => (
          tone !== "unknown" || data.some(row => balanceBar(row) === "unknown")
            ? <span key={tone} className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: barColors[tone] }} />{barLabels[tone]}
              </span> : null
        ))}
        {lines.map(({ key, label, color, dash }) => <span key={key} className="inline-flex items-center gap-1.5">
          <svg width="21" height="8" aria-hidden><path d="M0 4H21" stroke={color} strokeWidth={2.5} strokeDasharray={dash} /></svg>
          {label}
        </span>)}
      </div>
    </>
  );
}
