"use client";

import { useState } from "react";
import { buildRecentLogArrays } from "@/lib/utils/recentLogsUtils";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import type { GoogleHealthDailyMetricForDisplay } from "@/lib/googleHealth/displayMetrics";
import { RecentLogsCards } from "./RecentLogsCards";

interface RecentLogsTableProps {
  logs: DashboardDailyLog[];
  today: string;
  googleHealthMetrics?: GoogleHealthDailyMetricForDisplay[];
  healthFailed?: boolean;
  seasonMap?: Map<string, string>;
}

export function RecentLogsTable({ logs, ...props }: RecentLogsTableProps) {
  const [expanded, setExpanded] = useState(false);
  const { sorted, ascending } = buildRecentLogArrays(logs);
  if (!sorted.length) return <p className="py-5 text-center text-sm text-slate-600 dark:text-slate-300">体重の記録はありません</p>;

  return (
    <>
      <div aria-hidden className="hidden grid-cols-[1fr_1fr_1fr_1fr_1rem] gap-3 pb-1 text-xs text-slate-600 sm:grid dark:text-slate-300">
        <span>日付</span><span>体重</span><span>食事合計</span><span>食事の状態</span>
      </div>
      <RecentLogsCards {...props} rows={expanded ? sorted : sorted.slice(0, 3)} ascending={ascending} />
      {sorted.length > 3 && (
        <button type="button" aria-expanded={expanded} aria-controls="recent-logs"
          className="mt-1 min-h-11 w-full rounded-xl text-sm font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-blue-300 dark:hover:bg-slate-800"
          onClick={() => setExpanded(value => !value)}>
          {expanded ? "3件に戻す" : `全${sorted.length}件を表示`}
        </button>
      )}
    </>
  );
}
