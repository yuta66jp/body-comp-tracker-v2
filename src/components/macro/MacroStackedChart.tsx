"use client";

import { formatNutrient } from "@/lib/utils/nutritionPrecision";
import { useId } from "react";
import { BarChart, Bar, ResponsiveContainer, YAxis, type BarShapeProps } from "recharts";
import { pfcEnergyShare, type MacroDay, type MacroTargets } from "@/lib/utils/calcMacro";
import { nutritionStateLabels } from "@/lib/utils/nutritionRecord";
import { dayLabel } from "./MacroDayDetail";
import { intakeColors, macroMetrics, pfcSeries, type TrendMetric } from "./macroMetrics";

interface MacroPoint {
  date: string;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
}

interface MacroStackedChartProps {
  data: MacroDay[];
  metric: TrendMetric;
  targets: MacroTargets;
  bulkStart: string | null;
  selected: string | null;
  onSelect: (date: string) => void;
  onClose: () => void;
}

export function normalizeMacroPoint(d: MacroPoint) {
  const ratio = pfcEnergyShare(d.protein, d.fat, d.carbs);
  return {
    date: d.date,
    タンパク質: ratio?.proteinPct ?? null,
    脂質: ratio?.fatPct ?? null,
    炭水化物: ratio?.carbsPct ?? null,
  };
}

export function macroPlot(data: MacroDay[], metric: TrendMetric, targets: MacroTargets) {
  const target = metric === "ratio" ? null : targets[metric];
  const unit = metric === "ratio" ? "%" : metric === "calories" ? "kcal" : "g";
  const points = data.map(day => {
    const ratio = normalizeMacroPoint(day);
    const value = metric === "ratio" ? (ratio.タンパク質 === null ? null : 100) : day[metric];
    const state = day.calories === null ? "未記録" : value === null ? "内訳なし" : value === 0 ? "ゼロ" : "実績";
    return { ...ratio, value, state, day };
  });
  const max = Math.max(target ?? 0, ...points.map(p => p.value ?? 0));
  const step = max >= 1000 ? 500 : max >= 100 ? 50 : max >= 20 ? 10 : 2;
  const top = metric === "ratio" ? 100 : Math.max(step, Math.ceil(max * 1.08 / step) * step);
  return { points, target, unit, top };
}

const hatch = "bg-[repeating-linear-gradient(135deg,#3b82f6_0px,#3b82f6_2px,#dbeafe_2px,#dbeafe_4px)]";

export function MacroStackedChart({ data, metric, targets, bulkStart, selected, onSelect, onClose }: MacroStackedChartProps) {
  const { points, target, unit, top } = macroPlot(data, metric, targets);
  const pattern = useId().replaceAll(":", "");
  const ratio = metric === "ratio";
  const title = macroMetrics.find(m => m.key === metric)?.label ?? "PFC熱量比";
  const ticks = [top, top / 2, 0];
  const count = points.length;
  const longTicks = new Set([0, 1, 2, 3, 4].map(k => Math.round((count - 1) * k / 4)));
  const boundary = points.findIndex(p => p.day.fullDate === bulkStart);
  const has = (state: string) => points.some(p => p.state === state);

  const bar = ({ x, y, width, height, payload }: BarShapeProps, color: string) => {
    // Recharts は null の棒を省くため、描画順と日付のインデックスは一致しない。
    const point: (typeof points)[number] | undefined = payload;
    if (!point || height <= 0) return <g />;
    const attrs = { x, y, width, height, rx: ratio ? 0 : Math.min(4, width / 4) };
    return (
      <g>
        <rect {...attrs} className={color} />
        {point.day.draft && <rect {...attrs} fill={`url(#${pattern})`} />}
      </g>
    );
  };

  return (
    <div className="mt-3 text-xs text-slate-600 dark:text-slate-300">
      <div role="group" aria-label={`${title}（${unit}）の日別推移`} className={`relative mt-4 md:mt-5 ${top >= 10000 ? "ml-14" : "ml-10"}`}>
        <div aria-hidden className="relative h-[128px] md:h-[clamp(155px,14vw,210px)]">
          {ticks.map(t => (
            <div key={t} className="absolute inset-x-0 border-t border-slate-200 dark:border-slate-700" style={{ bottom: 100 * t / top + "%" }}>
              <span className="absolute right-full -translate-y-1/2 pr-2 text-[11px] tabular-nums">{t.toLocaleString("ja-JP")}{ratio && "%"}</span>
            </div>
          ))}
          <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 280, height: 132 }}>
            <BarChart data={points} accessibilityLayer={false} margin={{ top: 0, left: 0, right: 0, bottom: 0 }} barCategoryGap={count === 7 ? "21%" : "12%"}>
              <defs>
                <pattern id={pattern} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
                  <rect width="3" height="6" fill="white" opacity=".62" />
                </pattern>
              </defs>
              <YAxis hide type="number" domain={[0, top]} allowDataOverflow />
              {ratio ? pfcSeries.map(s => (
                <Bar key={s.key} dataKey={s.label} stackId="energy"
                  shape={props => bar(props, s.fill)} isAnimationActive={false} maxBarSize={52} />
              )) : <Bar dataKey="value" shape={props => bar(props, intakeColors[metric])} isAnimationActive={false} maxBarSize={52} />}
            </BarChart>
          </ResponsiveContainer>
          {target !== null && (
            <div className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-slate-600 dark:border-slate-300"
              style={{ bottom: 100 * target / top + "%" }} />
          )}
          {boundary >= 0 && (
            <div className="absolute inset-y-0 border-l-2 border-dotted border-violet-600 dark:border-violet-300"
              style={{ left: 100 * boundary / count + "%" }} />
          )}
        </div>
        <div className="absolute inset-0 flex">
          {points.map((point, i) => {
            const { day, state, value } = point;
            const description = value === null ? state : ratio
              ? pfcSeries.map(({ label }) => `${label} ${point[label]}%`).join("、")
              : `${title} ${formatNutrient(value, unit === "g" ? 1 : 0)} ${unit}`;
            const picked = selected === day.fullDate;
            const tick = count === 7 || longTicks.has(i);
            return (
              <div key={day.fullDate} className="relative flex min-w-0 flex-1 flex-col items-center justify-end">
                <button
                  id={`macro-bar-${day.fullDate}`}
                  type="button"
                  aria-label={`${dayLabel(day)}の内訳・${nutritionStateLabels[day.state]}`}
                  title={description}
                  aria-describedby={`${pattern}-amount-${i}`}
                  aria-pressed={picked}
                  tabIndex={picked || (!selected && i === count - 1) ? 0 : -1}
                  className="absolute inset-x-0 top-0 -bottom-6 z-10 cursor-pointer touch-pan-y rounded-sm focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:bg-blue-500/10 aria-pressed:ring-2 aria-pressed:ring-blue-600 dark:aria-pressed:ring-blue-300"
                  onClick={() => onSelect(day.fullDate)}
                  onKeyDown={event => {
                    if (event.key === "Escape") onClose();
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    const next = data[i + (event.key === "ArrowLeft" ? -1 : 1)];
                    if (next) {
                      onSelect(next.fullDate);
                      document.getElementById("macro-bar-" + next.fullDate)?.focus({ preventScroll: true });
                    }
                  }}
                />
                <span hidden id={`${pattern}-amount-${i}`}>{description}</span>
                {state !== "実績" && <span aria-hidden className="mb-1 text-[10px] font-bold">{state === "未記録" ? "―" : state === "内訳なし" ? "◇" : "○"}</span>}
                {day.excluded && <span aria-hidden className="absolute -top-3 text-[9px]">×</span>}
                {tick && <span aria-hidden className={`absolute top-full mt-1.5 whitespace-nowrap text-[11px] tabular-nums ${count > 7 && i === 0 ? "left-0" : count > 7 && i === count - 1 ? "right-0" : ""}`}>
                  {count === 7 && i !== 0 && !day.date.endsWith("-01") ? day.date.slice(3) : day.date.replace("-", "/")}
                </span>}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-x-3 md:mt-9 md:gap-x-4 gap-y-1.5">
        {ratio && pfcSeries.map(s => <span key={s.key} className="inline-flex items-center gap-1"><i aria-hidden className={`size-2 rounded-full ${s.color}`} />{s.label}</span>)}
        {target !== null && <span className="inline-flex items-center gap-1.5"><i aria-hidden className="w-5 border-t-2 border-dashed" />目標 {formatNutrient(target, unit === "g" ? 1 : 0)} {unit}</span>}
        {points.some(p => p.day.draft) && <span className="inline-flex items-center gap-1"><i aria-hidden className={`size-3 rounded-sm ${hatch}`} />入力中</span>}
        {has("未記録") && <span>― 未記録</span>}
        {has("内訳なし") && <span>◇ 内訳なし</span>}
        {has("ゼロ") && <span>○ ゼロ</span>}
        {points.some(p => p.day.excluded) && <span>× 週集計外</span>}
        {boundary >= 0 && <span>┊ 増量開始 {bulkStart?.replaceAll("-", "/")}</span>}
      </div>
    </div>
  );
}
