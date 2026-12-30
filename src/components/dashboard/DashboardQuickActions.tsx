"use client";

import type { MealGoals } from "@/lib/utils/mealBalance";

import type { GoogleHealthStatusSnapshot } from "@/lib/googleHealth/status";
import { GoogleHealthSyncButton } from "@/components/googleHealth/GoogleHealthSyncButton";
import { MobileMealLoggerSheet } from "./MobileMealLoggerSheet";

type DashboardQuickActionsProps = {
  googleHealthStatus: GoogleHealthStatusSnapshot;
  legacyNutrition?: boolean;
  goals?: MealGoals | null;
};

export function DashboardQuickActions({ googleHealthStatus, legacyNutrition, goals }: DashboardQuickActionsProps) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <MobileMealLoggerSheet goals={goals} legacyNutrition={legacyNutrition} />
      <GoogleHealthSyncButton initialStatus={googleHealthStatus} />
    </div>
  );
}
