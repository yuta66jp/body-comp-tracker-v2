"use client";

import { useRef, type PointerEvent } from "react";
import { SeriesMark, seriesColor, seriesPattern, type SeasonSeries } from "./SeasonLegend";
import type { SeasonPhase } from "@/lib/domain/season";

interface TimelinePoint {
  position: number;
  label: string;
  values: (number | null)[];
}

interface DaysOutChartProps {
  phase: SeasonPhase;
  emptyMessage?: string;
  series: SeasonSeries[];
  points: TimelinePoint[];
  position: number;
  todayPosition: number | null;
  onPosition: (position: number) => void;
}

function tickLabel(phase: SeasonPhase, position: number) {
  if (phase === "Bulk") return `${position}週`;
  if (position === 0) return "当日";
  return `${Math.abs(position)}日${position < 0 ? "前" : "後"}`;
}

function weightScale(points: TimelinePoint[]) {
  let min = Infinity;
  let max = -Infinity;
  for (const { values } of points) {
    for (const value of values) {
      if (value === null) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  if (min === Infinity) return null;
  const rough = Math.max(0.1, (max - min) / 5);
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5].find((n) => n * unit >= rough) ?? 10) * unit;
  const low = Math.floor(min / step) - (max === min ? 1 : 0);
  const high = Math.ceil(max / step) + (max === min ? 1 : 0);
  return {
    ticks: Array.from({ length: high - low + 1 }, (_, i) => Number(((low + i) * step).toFixed(1))),
    y: (value: number) => ((high - value / step) / (high - low)) * 100,
  };
}

// SVGの線だけを伸縮し、ラベルと選択点の大きさは表示幅に左右されないようにする。
function linePath(points: TimelinePoint[], index: number, x: (pos: number) => number, y: (v: number) => number) {
  let path = "";
  let connected = false;
  for (const point of points) {
    const value = point.values[index];
    if (value == null) {
      connected = false;
      continue;
    }
    // 単独の記録も丸い線端で表示する。
    path += `${connected ? "L" : "M"}${x(point.position).toFixed(3)} ${y(value).toFixed(3)}${connected ? "" : "h0"}`;
    connected = true;
  }
  return path;
}

export function DaysOutChart({
  phase, series, points, position, todayPosition, onPosition, emptyMessage,
}: DaysOutChartProps) {
  const slider = useRef<HTMLInputElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return <p className="text-sm text-slate-500">表示できる記録がありません。</p>;

  const start = first.position;
  const span = last.position - start;
  const x = (pos: number) => span ? ((pos - start) / span) * 100 : 50;
  const scale = weightScale(points);
  const current = points.find((point) => point.position === position) ?? first;
  const selectedX = x(current.position);
  const todayX = todayPosition !== null && todayPosition >= start && todayPosition <= last.position
    ? x(todayPosition) : null;
  const divisions = Math.min(4, span);
  const ticks = Array.from({ length: divisions + 1 }, (_, i) =>
    start + Math.round(i * span / (divisions || 1))
  );
  const shortcuts = phase === "Cut"
    ? [-90, -60, -30, -14, 0].filter((pos) => points.some((point) => point.position === pos))
    : [...new Set([0, 1, 2, 3, 4].map((i) => points[Math.round((points.length - 1) * i / 4)]!.position))];

  function seek(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (!width) return;
    const target = start + (event.clientX - left) / width * span;
    const next = points.reduce((a, b) => Math.abs(b.position - target) < Math.abs(a.position - target) ? b : a);
    if (next.position !== current.position) onPosition(next.position);
  }

  return (
    <div className="min-w-0">
      <div className="relative ml-11 mr-2 rounded md:ml-12 md:mr-3 focus-within:ring-2 focus-within:ring-blue-500">
        <span
          className="absolute top-0 max-w-full whitespace-nowrap rounded-lg bg-slate-800 px-2 py-1 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
          style={{ left: `${selectedX}%`, transform: `translateX(-${selectedX}%)` }}
        >
          {current.label}
        </span>
        {todayX !== null && (
          <span
            className="absolute top-7 whitespace-nowrap text-xs font-semibold text-blue-700 dark:text-blue-300"
            style={{ left: `${todayX}%`, transform: `translateX(-${todayX}%)` }}
          >
            {phase === "Cut" ? "今日" : "今週"}
          </span>
        )}
        <div className={todayX === null ? "h-9" : "h-14"} />
        <div
          className="relative h-40 touch-pan-y touch-pinch-zoom select-none cursor-crosshair md:h-60 lg:h-64"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
            slider.current?.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const start = gesture.current;
            if (!start || start.id !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            if (!start.dragging) {
              const dx = Math.abs(event.clientX - start.x);
              const dy = Math.abs(event.clientY - start.y);
              if (Math.max(dx, dy) < 6) return;
              if (dy > dx) {
                gesture.current = null;
                return;
              }
              start.dragging = true;
            }
            seek(event);
          }}
          onPointerCancel={(event) => {
            if (gesture.current?.id === event.pointerId) gesture.current = null;
          }}
          onPointerUp={(event) => {
            const start = gesture.current;
            if (!start || start.id !== event.pointerId) return;
            gesture.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId) &&
              (start.dragging || Math.abs(event.clientY - start.y) < 6)) seek(event);
          }}
        >
          <input
            ref={slider}
            type="range"
            className="sr-only"
            min={0}
            max={points.length - 1}
            value={points.indexOf(current)}
            aria-label={phase === "Cut" ? "大会日を基準に比較する日" : "増量開始から比較する週"}
            aria-valuetext={current.label}
            onChange={(event) => onPosition(points[event.target.valueAsNumber]!.position)}
          />
          {scale?.ticks.map((tick) => (
            <div key={tick} style={{ top: `${scale.y(tick)}%` }} className="absolute w-full border-t border-dashed border-slate-200 dark:border-slate-700">
              <span className="absolute right-full mr-2 -translate-y-1/2 whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-300">{tick}</span>
            </div>
          ))}
          {!scale && <p className="absolute inset-x-0 top-1/2 text-center text-sm text-slate-500">{emptyMessage ?? "この期間に記録はありません。"}</p>}
          <svg className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
            {todayX !== null && todayX !== selectedX && (
              <line x1={`${todayX}%`} x2={`${todayX}%`} y2="100%" strokeDasharray="4 4" className="stroke-blue-500" />
            )}
            <line x1={`${selectedX}%`} x2={`${selectedX}%`} y2="100%" className="stroke-slate-500 dark:stroke-slate-300" />
            {scale && series.map(({ id, name, index }, i) => {
              const value = current.values[i];
              return (
                <g key={id} className={seriesColor(index)}>
                  <title>{name}</title>
                  <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" overflow="visible">
                    <path d={linePath(points, i, x, scale.y)} stroke="currentColor" strokeWidth={i === 0 ? 3.5 : 2} strokeDasharray={seriesPattern(index, i === 0)}
                      vectorEffect="non-scaling-stroke" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {value != null && (
                    <svg x={`${selectedX}%`} y={`${scale.y(value)}%`} width="1" height="1" overflow="visible">
                      <SeriesMark index={index} base={i === 0} />
                    </svg>
                  )}
                </g>
              );
            }).reverse()}
          </svg>
        </div>
        <div className="@container relative mt-3 h-5 text-xs text-slate-600 dark:text-slate-300" aria-hidden="true">
          {ticks.map((tick, i) => {
            const offset = x(tick);
            const hide = (divisions === 4 && i % 2 !== 0) || (divisions === 3 && i !== 0 && i !== 3);
            const middle = i !== 0 && i !== divisions;
            return (
              <span key={tick} className={`absolute whitespace-nowrap ${hide ? "hidden @[22rem]:inline" : middle ? "hidden @[11rem]:inline" : ""}`}
                style={{ left: `${offset}%`, transform: `translateX(-${offset}%)` }}>
                {tickLabel(phase, tick)}
              </span>
            );
          })}
        </div>
      </div>
      {shortcuts.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1 sm:gap-2" role="group" aria-label="比較時点の選択">
          {shortcuts.map((pos) => (
            <button key={pos} type="button" aria-pressed={pos === position} onClick={() => onPosition(pos)}
              className="min-h-11 min-w-11 flex-auto whitespace-nowrap rounded-lg border border-slate-200 px-1 text-xs font-semibold text-slate-600 aria-pressed:border-blue-400 aria-pressed:bg-blue-50 aria-pressed:text-blue-700 dark:border-slate-700 dark:text-slate-300 dark:aria-pressed:border-blue-400 dark:aria-pressed:bg-blue-950 dark:aria-pressed:text-blue-300">
              {phase === "Bulk" ? `${pos}週目` : tickLabel(phase, pos)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
