import { addDecimal, formatNutrient, signedNutrient } from "@/lib/utils/nutritionPrecision";
import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { MacroTargetResult } from "@/lib/queries/settings";
import { pfcEnergyShare, type MacroDay } from "@/lib/utils/calcMacro";
import { nutritionStateLabels } from "@/lib/utils/nutritionRecord";
import { macroMetrics, pfcSeries, type TrendMetric } from "./macroMetrics";
import { MacroLabel } from "./MacroLabel";

interface Props {
  day: MacroDay;
  targets: MacroTargetResult;
  metric: TrendMetric;
  first: boolean;
  last: boolean;
  move: (offset: number) => void;
  close: () => void;
}

const control = "grid size-11 place-items-center rounded-full text-slate-700 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-200 dark:hover:bg-slate-800";

export function dayLabel(day: MacroDay) {
  const weekday = "日月火水木金土"[new Date(day.fullDate + "T00:00:00Z").getUTCDay()];
  return `${day.fullDate.replaceAll("-", "/")}（${weekday}）`;
}

export function MacroDayDetail({ day, targets, metric, first, last, move, close }: Props) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: "nearest" });
  }, [day.fullDate, metric]);

  const main = macroMetrics.find(m => m.key === metric) ?? macroMetrics[0];
  const amount = day[main.key];
  const target = targets[main.key];
  const delta = amount !== null && target !== null ? addDecimal(amount, -target) : null;
  const ratio = pfcEnergyShare(day.protein, day.fat, day.carbs);
  return (
    <section id="macro-day-detail" ref={panel} tabIndex={-1} aria-label="選択日の栄養内訳" aria-live="polite" aria-atomic="true"
      className="col-span-full scroll-mb-20 scroll-mt-20 rounded-2xl border border-blue-200 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm md:px-5 dark:border-blue-800 dark:bg-slate-900 dark:text-slate-100"
      onKeyDown={event => {
        if (event.key === "Escape") close();
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
          <h3 className="font-semibold">{dayLabel(day)}</h3>
          <span className="text-xs text-slate-600 dark:text-slate-300">
            {nutritionStateLabels[day.state]}{day.draft ? "（週集計外）" : day.excluded ? `（${day.excluded}・週集計外）` : ""}
          </span>
        </div>
        <div className="ml-auto flex">
          <button type="button" className={control} aria-label="前日" disabled={first} onClick={() => move(-1)}><ChevronLeft size={18} aria-hidden /></button>
          <button type="button" className={control} aria-label="翌日" disabled={last} onClick={() => move(1)}><ChevronRight size={18} aria-hidden /></button>
          <button type="button" className={control} aria-label="選択日の詳細を閉じる" onClick={close}><X size={18} aria-hidden /></button>
        </div>
      </div>
      {day.calories === null ? <p>栄養の記録はありません。</p> : (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <MacroLabel metric={main} />
            <strong className="text-xl">{amount === null ? "内訳なし" : `${formatNutrient(amount, main.digits)} ${main.unit}`}</strong>
            {metric !== "ratio" && delta !== null && (
              <span>{day.draft
                ? (delta < 0 ? `途中経過・目標まで ${formatNutrient(-delta, main.digits)} ${main.unit}` : `途中経過・目標差 ${signedNutrient(delta, main.digits)} ${main.unit}`)
                : `目標 ${formatNutrient(target, main.digits)} ${main.unit}（目標差 ${signedNutrient(delta, main.digits)} ${main.unit}）`}</span>
            )}
          </div>
          <dl className="flex flex-wrap gap-4">
            {macroMetrics.filter(m => m.key !== main.key).map(m => (
              <div key={m.key}>
                <dt className="text-xs text-slate-600 dark:text-slate-300">{m.label}</dt>
                <dd>{day[m.key] === null ? "—" : `${formatNutrient(day[m.key], m.digits)} ${m.unit}`}</dd>
              </div>
            ))}
          </dl>
          {metric === "ratio" && <p>{ratio
            ? "熱量比　" + pfcSeries.map(s => s.label + " " + ratio[s.key] + "%").join("　")
            : "内訳が揃わないため熱量比を算出できません。"}</p>}
        </div>
      )}
    </section>
  );
}
