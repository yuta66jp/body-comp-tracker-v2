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
};

export function DashboardQuickActions({ googleHealthStatus, legacyNutrition, goals, todayMeal }: DashboardQuickActionsProps) {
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
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {date && (
          <time dateTime={date} className="text-lg font-bold text-slate-800 sm:text-xl dark:text-slate-100">
            {new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short" })
              .format(new Date(date + "T00:00:00+09:00"))}
          </time>
        )}
        <GoogleHealthSyncButton initialStatus={googleHealthStatus} />
      </div>
      <MobileMealLoggerSheet todayMeal={todayMeal} goals={goals} legacyNutrition={legacyNutrition} onStale={() => router.refresh()} />
    </div>
  );
}
