"use client";

import type { GoogleHealthStatusSnapshot } from "@/lib/googleHealth/status";
import { GoogleHealthSyncButton } from "@/components/googleHealth/GoogleHealthSyncButton";
import { MobileMealLoggerSheet } from "./MobileMealLoggerSheet";

type DashboardQuickActionsProps = {
  googleHealthStatus: GoogleHealthStatusSnapshot;
  legacyNutrition?: boolean;
};

export function DashboardQuickActions({ googleHealthStatus, legacyNutrition }: DashboardQuickActionsProps) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <MobileMealLoggerSheet legacyNutrition={legacyNutrition} />
      <GoogleHealthSyncButton initialStatus={googleHealthStatus} />
    </div>
  );
}
