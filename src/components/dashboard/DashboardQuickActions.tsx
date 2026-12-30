"use client";

import type { TodayMeal } from "./TodayMealCard";
import type { MealGoals } from "@/lib/utils/mealBalance";

import { useContext, useEffect } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { CalendarLauncher } from "./DashboardControls";
import { useRouter } from "next/navigation";
import { toJstDateStr } from "@/lib/utils/date";
import type { GoogleHealthStatusSnapshot } from "@/lib/googleHealth/status";
import { GoogleHealthSyncButton } from "@/components/googleHealth/GoogleHealthSyncButton";
import { MobileMealLoggerSheet } from "./MobileMealLoggerSheet";

type DashboardQuickActionsProps = {
  googleHealthStatus: GoogleHealthStatusSnapshot;
  legacyNutrition?: boolean;
  goals?: MealGoals | null;
  todayMeal?: TodayMeal;
  weightCard?: React.ReactNode;
};

export function DashboardQuickActions({ googleHealthStatus, legacyNutrition, goals, todayMeal, weightCard }: DashboardQuickActionsProps) {
  const router = useRouter();
  const calendar = useContext(CalendarLauncher);
  const date = todayMeal?.date;
  useEffect(() => {
    if (!date) return;
    const refreshDate = () => {
      if (date !== toJstDateStr()) router.refresh();
    };
    const nextDay = Date.parse(`${date}T00:00:00+09:00`) + 86_400_000;
    const timer = window.setTimeout(refreshDate, Math.max(0, nextDay - Date.now() + 50));
    document.addEventListener("visibilitychange", refreshDate);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refreshDate);
    };
  }, [date, router]);

  return (
    <div className={`grid min-w-0 grid-cols-1 gap-3 sm:gap-4 ${weightCard ? "lg:grid-cols-2 lg:[reading-flow:grid-rows]" : ""}`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 lg:justify-start lg:gap-x-4">
        {date && (
          <button id="home-calendar" type="button" onClick={event => calendar?.current?.openFrom(event.currentTarget)}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg text-base font-bold text-slate-800 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-500 min-[375px]:text-lg sm:text-xl dark:text-slate-100">
            <CalendarDays size={18} aria-hidden className="mr-0.5 hidden text-slate-500 min-[375px]:block dark:text-slate-300" />
            <time dateTime={date}>
              {new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short" })
                .format(new Date(date + "T00:00:00+09:00"))}
            </time>
            <ChevronDown size={16} aria-hidden />
            <span className="sr-only">のカレンダーを開く</span>
          </button>
        )}
        <GoogleHealthSyncButton initialStatus={googleHealthStatus} />
      </div>
      <MobileMealLoggerSheet todayMeal={todayMeal} goals={goals} legacyNutrition={legacyNutrition} onStale={() => router.refresh()} />
      {weightCard}
    </div>
  );
}
