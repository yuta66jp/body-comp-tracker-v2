import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { TdeeDay } from "@/lib/utils/tdeeTimeline";
import { amount, balanceInk, balanceBar, barLabels } from "./format";
import type { ChartMode } from "./TdeeDetailChart";

interface Props {
  day: TdeeDay;
  mode: ChartMode;
  profile: boolean;
  first: boolean;
  last: boolean;
  move: (step: number) => void;
  onClose: () => void;
}

export function longDate(date: string) {
  return new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "numeric", day: "numeric",
    weekday: "short", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export const stateLabel = { confirmed: "確定", draft: "入力中", missing: "未記録", legacy: "旧記録", planned: "予定" };

export function TdeeDayDetail({ day, mode, profile, first, last, move, onClose }: Props) {
  const button = "inline-flex size-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 sm:size-9 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800";
  const tone = mode === "net" ? balanceBar(day) : null;
  const metrics = [
    { label: "推定TDEE・14日平均", value: day.tdee14d },
    ...(mode === "tdee" ? [{ label: "推定TDEE・7日平均", value: day.tdee7d }] : []),
    { label: "摂取・7日平均", value: day.intake },
    { label: "平均収支", value: day.balance },
  ];

  return (
    <section aria-label="選択日の詳細" className="mt-4 scroll-my-20 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-semibold" aria-live="polite">{longDate(day.date)}</h3>
        <div className="flex gap-1">
          <button className={button} type="button" aria-label="前日" disabled={first} onClick={() => move(-1)}><ChevronLeft size={16} /></button>
          <button className={button} type="button" aria-label="翌日" disabled={last} onClick={() => move(1)}><ChevronRight size={16} /></button>
          <button className={button} type="button" aria-label="日付の選択を解除" onClick={onClose}><X size={16} /></button>
        </div>
      </div>
      <dl className={"grid gap-2 tabular-nums " + (mode === "tdee" ? "grid-cols-2 md:grid-cols-4" : "sm:grid-cols-3")}>
        {metrics.map(({ label, value }) => <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-1 sm:block">
          <dt className="text-xs text-slate-600 dark:text-slate-300">{label}</dt>
          <dd className={"font-semibold " + (label === "平均収支" ? balanceInk(value, day.phase) : "")}>
            {amount(value, label === "平均収支")}{value !== null && <small className="ml-1 font-normal">kcal/日</small>}
          </dd>
        </div>)}
      </dl>
      {tone && <p className="mt-1 text-xs">平均収支は{barLabels[tone]}</p>}
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-200 pt-2 text-xs leading-5 dark:border-slate-600">
        <b>当日</b><span>{stateLabel[day.state]}</span>
        <span>摂取 {amount(day.calories, false, " kcal")}</span>
        <span>推定TDEE {amount(day.tdee, false, " kcal")}</span>
        <span className={balanceInk(day.dailyBalance, day.phase)}>日別収支 {amount(day.dailyBalance, true, " kcal")}</span>
        {profile && mode !== "net" && <span>現在の設定推定 {amount(day.theoretical, false, " kcal")}</span>}
      </div>
      {day.state === "draft" && <p className="mt-1 text-xs">入力中の摂取量は平均・収支の集計外です。</p>}
      {day.state === "missing" && <p className="mt-1 text-xs">未記録の日は平均の対象外です。</p>}
      {!day.eligible && (day.state === "legacy" || day.state === "confirmed") &&
        <p className="mt-1 text-xs">この食事はシーズンの集計対象に含まれていません。</p>}
    </section>
  );
}
