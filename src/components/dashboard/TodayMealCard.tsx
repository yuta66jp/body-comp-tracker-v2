import Link from "next/link";
import { ChevronRight, CircleCheck, Pencil, Plus, Scale, Utensils } from "lucide-react";
import type { MouseEvent } from "react";
import { mealBalance, type MealGoals } from "@/lib/utils/mealBalance";
import { getNutritionState, nutritionStateLabels } from "@/lib/utils/nutritionRecord";
import type { DailyLog } from "@/lib/supabase/types";

export type TodayMeal = {
  date: string;
  log: Pick<DailyLog, "log_date" | "calories" | "protein" | "fat" | "carbs" | "nutrition_status"> | null;
  failed: boolean;
  canAppend: boolean;
  welcome?: { returning: boolean; previous: { date: string; weight: number } | null };
  suggestSeason?: boolean;
};

type Props = {
  today: TodayMeal;
  goals: MealGoals | null;
  onOpen: (event: MouseEvent<HTMLButtonElement>, food: boolean) => void;
};

const macros = [
  ["protein", "タンパク質", "bg-indigo-500"],
  ["fat", "脂質", "bg-orange-400"],
  ["carbs", "炭水化物", "bg-teal-500"],
] as const;

function SeasonLink() {
  return <Link className="block py-3 text-sm font-medium text-blue-700 dark:text-blue-300" href="/settings">シーズンと目標を設定</Link>;
}

export function TodayMealCard({ today, goals, onOpen }: Props) {
  if (today.welcome && !today.failed) {
    const { returning, previous } = today.welcome;
    return (
      <section aria-label="今日の記録" className="rounded-2xl border border-slate-200 bg-white px-4 py-8 text-center dark:border-slate-700 dark:bg-slate-900">
        <Scale size={26} className="mx-auto mb-3 text-blue-600 dark:text-blue-300" />
        <h2 className="font-bold text-slate-900 dark:text-white">
          {returning ? "今日の記録を再開しましょう" : "最初の体重を記録しましょう"}
        </h2>
        {previous && <p className="mt-2 text-sm">前回の測定は{previous.date.replaceAll("-", "/")}、{previous.weight.toFixed(1)} kgでした。</p>}
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">体重と食事は同じ画面で入力できます。</p>
        <button type="button" onClick={event => onOpen(event, false)}
          className="mx-auto mt-5 flex min-h-12 w-full max-w-xs items-center justify-center gap-1 rounded-xl bg-blue-600 font-semibold text-white hover:bg-blue-700">
          <Plus size={18} />今日の体重を記録
        </button>
        {!goals ? <p className="mt-3 text-sm text-rose-700 dark:text-rose-300">設定目標を取得できませんでした。</p> :
          Object.values(goals).some(value => value == null) && (
            <Link className="inline-block py-3 text-sm font-medium text-blue-700 dark:text-blue-300" href="/settings#settings-heading-macro">設定で目標マクロを入力</Link>
          )}
        {today.suggestSeason && <SeasonLink />}
      </section>
    );
  }

  const log = today.log?.log_date === today.date ? today.log : null;
  const state = getNutritionState(log, today.date);
  const balance = mealBalance(goals, log);
  const energy = balance.calories;
  const over = energy.remaining !== null && energy.remaining < 0;
  const done = state === "confirmed";
  const canAdd = today.canAppend && state !== "missing";
  const Icon = done ? CircleCheck : Pencil;
  return (
    <section aria-label="今日の食事" className="grid min-w-0 gap-y-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5 lg:grid-cols-[1fr_auto] lg:px-6 dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300"><Utensils size={17} /></span>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">今日の食事</h2>
        {!today.failed && (
          <button type="button" onClick={event => onOpen(event, false)} aria-label={`${nutritionStateLabels[state]}の食事を確認`}
            className={`inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-xs font-semibold ${done
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-200"
              : "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200"}`}>
            <Icon size={13} />{nutritionStateLabels[state]}<ChevronRight size={13} />
          </button>
        )}
      </div>
      <div className="min-w-0 border-t border-slate-100 pt-4 lg:col-span-2 lg:row-start-2 dark:border-slate-700">
        {today.failed ? <p className="text-sm text-rose-700 dark:text-rose-300">今日の記録を取得できませんでした。記録画面で再確認してください。</p> : (
          <>
            <div className="grid items-center gap-4 md:grid-cols-[minmax(256px,0.85fr)_1fr] md:gap-6">
              <div className="flex items-center justify-center gap-4 sm:gap-6">
                <div className="relative grid size-28 shrink-0 place-items-center sm:size-36">
                  <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 128 128" aria-hidden="true">
                    <circle cx="64" cy="64" r="58" strokeWidth="9" fill="none" stroke="currentColor" className="text-slate-100 dark:text-slate-700" />
                    {!!energy.ratio && <circle cx="64" cy="64" r="58" fill="none" pathLength="100" strokeWidth="9"
                      strokeDasharray={`${energy.ratio * 100} 100`} strokeLinecap="round" stroke="currentColor"
                      className={over ? "text-amber-500" : "text-blue-600 dark:text-blue-400"} />}
                  </svg>
                  <div className="text-center text-xs text-slate-500 dark:text-slate-300">
                    {energy.remaining === null ? (
                      <strong className="text-sm">{!goals ? "取得失敗" : state === "missing" ? "未入力" : "目標未設定"}</strong>
                    ) : (
                      <>
                        <span>{over ? "超過" : "残り"}</span>
                        <strong className={`block text-2xl font-bold tracking-tight tabular-nums sm:text-3xl ${over ? "text-amber-700 dark:text-amber-300" : "text-slate-900 dark:text-white"}`}>{Math.abs(energy.remaining).toLocaleString("ja-JP")}</strong>
                        <span>kcal</span>
                      </>
                    )}
                  </div>
                </div>
                <dl className="min-w-0 space-y-3 text-xs text-slate-500 dark:text-slate-400">
                  {[["摂取済み", energy.total], ["設定目標", energy.target]].map(([label, value]) => (
                    <div key={label}><dt>{label}</dt><dd className="text-base font-bold tabular-nums text-slate-800 sm:text-lg dark:text-white">{value}</dd></div>
                  ))}
                </dl>
              </div>
              <div className="space-y-3 md:border-l md:border-slate-100 md:pl-6 md:dark:border-slate-700">
                {macros.map(([key, name, color]) => {
                  const m = balance[key];
                  return (
                    <div key={key}>
                      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-1 text-xs tabular-nums text-slate-700 sm:text-sm dark:text-slate-200">
                        <span className="font-medium">{name}</span>
                        <span className="text-slate-500 dark:text-slate-400">{m.remaining === null ? m.total : m.total.replace(" g", "")} / {m.target}</span>
                        {m.remaining !== null && (
                          <span className={`font-semibold ${m.remaining < 0 ? "text-amber-700 dark:text-amber-300" : ""}`}>{m.text}</span>
                        )}
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                        <div className={`h-full rounded-full ${color}`} style={{ width: `${(m.ratio ?? 0) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            {!goals ? <p className="mt-3 text-xs text-rose-700 dark:text-rose-300">設定目標を取得できませんでした。</p> :
              Object.values(goals).some(value => value == null) && (
                <Link href="/settings#settings-heading-macro" className="mt-3 inline-block py-1 text-sm font-medium text-blue-700 underline dark:text-blue-300">設定で目標マクロを入力</Link>
              )}
            {today.suggestSeason && <SeasonLink />}
          </>
        )}
      </div>
      <div className="grid grid-cols-[1fr_1.12fr] gap-2 sm:flex lg:col-start-2 lg:row-start-1">
        <button type="button" onClick={event => onOpen(event, false)}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:px-4 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800">
          <Scale size={16} />体重・体調
        </button>
        <button type="button" onClick={event => onOpen(event, true)}
          className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-blue-600 px-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 sm:px-5">
          <Plus size={17} />{canAdd ? "食事を追記" : "食事を記録"}
        </button>
      </div>
    </section>
  );
}
