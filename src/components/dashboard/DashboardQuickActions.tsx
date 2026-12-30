"use client";

import type { TodayMeal } from "./TodayMealCard";
import type { MealGoals } from "@/lib/utils/mealBalance";

import { useEffect } from "react";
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
    <div className={`grid min-w-0 grid-cols-1 gap-2.5 sm:gap-4 ${weightCard ? "lg:grid-cols-2 lg:[reading-flow:grid-rows]" : ""}`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 lg:justify-start lg:gap-x-4">
        {date && (
          <time dateTime={date} className="text-base font-bold text-slate-800 min-[375px]:text-lg sm:text-xl dark:text-slate-100">
            {new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short" })
              .format(new Date(date + "T00:00:00+09:00"))}
          </time>
        )}
        <GoogleHealthSyncButton initialStatus={googleHealthStatus} />
      </div>
      <MobileMealLoggerSheet todayMeal={todayMeal} goals={goals} legacyNutrition={legacyNutrition} onStale={() => router.refresh()} />
      {weightCard}
    </div>
  );
}
