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
    <section aria-label="今日の食事" className="contents">
      <div className="grid min-w-0 content-center gap-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm min-[375px]:p-4 sm:gap-y-3 sm:p-5 dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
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
        <div className="min-w-0">
          {today.failed ? <p className="text-sm text-rose-700 dark:text-rose-300">今日の記録を取得できませんでした。記録画面で再確認してください。</p> : (
            <>
              <div className="grid grid-cols-[minmax(0,40%)_minmax(0,1fr)] items-center gap-3 sm:gap-6">
                <div className="flex min-w-0 flex-col items-center gap-1">
                  <div className="relative grid aspect-square w-full max-w-[118px] place-items-center sm:max-w-[136px]">
                    <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 128 128" aria-hidden="true">
                      <circle cx="64" cy="64" r="58" strokeWidth="9" fill="none" stroke="currentColor" className="text-slate-100 dark:text-slate-700" />
                      {!!energy.ratio && <circle cx="64" cy="64" r="58" fill="none" pathLength="100" strokeWidth="9"
                        strokeDasharray={`${energy.ratio * 100} 100`} strokeLinecap="round" stroke="currentColor"
                        className={over ? "text-amber-500" : "text-blue-600 dark:text-blue-400"} />}
                    </svg>
                    <div className="min-w-0 max-w-full text-center text-xs text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">
                      {energy.remaining === null ? (
                        <strong className="text-sm">{!goals ? "取得失敗" : state === "missing" ? "未入力" : "目標未設定"}</strong>
                      ) : (
                        <>
                          <span>{over ? "超過" : energy.remaining === 0 ? "達成" : "残り"}</span>
                          <strong className={`block text-[clamp(1.125rem,6.3vw,1.75rem)] font-bold tracking-tight tabular-nums ${over ? "text-amber-700 dark:text-amber-300" : "text-slate-900 dark:text-white"}`}>{Math.abs(energy.remaining).toLocaleString("ja-JP")}</strong>
                          <span>kcal</span>
                        </>
                      )}
                    </div>
                  </div>
                  <p className="text-center text-[11px] tabular-nums text-slate-600 sm:text-xs dark:text-slate-300">
                    <span className="sr-only">摂取済み </span>{energy.total.replace(" kcal", "")}
                    {" / "}<span className="sr-only">設定目標 </span>{energy.target.endsWith(" kcal") ? energy.target : energy.target + "（kcal）"}
                  </p>
                </div>
                <div className="min-w-0 space-y-2 sm:space-y-3">
                  {macros.map(([key, name, color]) => {
                    const m = balance[key];
                    return (
                      <div key={key}>
                        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-1 text-xs tabular-nums text-slate-700 sm:text-sm dark:text-slate-200">
                          <span>{name}</span>
                          <strong className={m.remaining !== null && m.remaining < 0 ? "text-amber-700 dark:text-amber-300" : ""}>
                            {m.remaining === 0 ? "達成" : m.text}
                          </strong>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                          <div className={`h-full rounded-full ${color}`} style={{ width: `${(m.ratio ?? 0) * 100}%` }} />
                        </div>
                      </div>
                    );
                  })}
                  <details className="group/macros">
                    <summary className="flex min-h-8 cursor-pointer list-none items-center justify-end gap-1 rounded-lg text-xs font-medium text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-blue-300 [&::-webkit-details-marker]:hidden">
                      PFC内訳 <ChevronRight aria-hidden size={14} className="group-open/macros:rotate-90" />
                    </summary>
                    <dl className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <div><dt>摂取済み / 設定目標</dt><dd className="sr-only">単位 g</dd></div>
                      {macros.map(([key, name]) => (
                        <div key={key} className="flex flex-wrap justify-between gap-x-1 tabular-nums">
                          <dt>{name}</dt><dd>{balance[key].total} / {balance[key].target}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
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
      </div>
      <div className="grid grid-cols-[1fr_1.12fr] gap-2 sm:flex sm:justify-end lg:col-start-2 lg:row-start-1">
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
