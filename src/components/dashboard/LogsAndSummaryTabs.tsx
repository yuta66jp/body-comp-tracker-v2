"use client";

import { useContext, useEffect, useImperativeHandle, useRef, useState } from "react";
import { CalendarLauncher } from "./DashboardControls";
import { RecentLogsTable } from "./RecentLogsTable";
import { RecentLogsCards } from "./RecentLogsCards";
import { MonthlyCalendar } from "./MonthlyCalendar";
import { MonthlyGoalTable } from "./MonthlyGoalTable";
import { MonthlyBehaviorSummary } from "./MonthlyBehaviorSummary";
import { SeasonSummary } from "@/components/history/SeasonSummary";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import type { GoogleHealthDailyMetricForDisplay } from "@/lib/googleHealth/displayMetrics";
import type { MonthStats } from "@/components/history/SeasonSummary";
import type { MonthlyGoalComparisonRow } from "@/lib/utils/monthlyGoalVisualization";
import type { MonthlyBehaviorStats } from "@/lib/utils/calcMonthlyBehaviorStats";

interface LogsAndSummaryTabsProps {
  logs: DashboardDailyLog[];
  today: string;
  failed?: boolean;
  healthFailed?: boolean;
  googleHealthMetrics?: GoogleHealthDailyMetricForDisplay[];
  monthStats: MonthStats[];
  seasonMap?: Map<string, string>;
  /** 月次計画 vs 実績の比較行 (buildMonthlyGoalComparisonRows の結果) */
  monthlyGoalSummaryRows?: MonthlyGoalComparisonRow[];
  /** 月別行動・生活集計 (calcMonthlyBehaviorStats の結果) */
  monthlyBehaviorStats?: MonthlyBehaviorStats[];
}

type Tab = "logs" | "calendar" | "monthly";

const TAB_LABELS: Record<Tab, string> = {
  logs:     "直近ログ",
  calendar: "カレンダー",
  monthly:  "月別",
};

export function LogsAndSummaryTabs({ logs, today, failed, healthFailed, googleHealthMetrics = [], monthStats, seasonMap, monthlyGoalSummaryRows, monthlyBehaviorStats }: LogsAndSummaryTabsProps) {
  const launcher = useContext(CalendarLauncher);
  const [tab, setTab] = useState<Tab>("logs");
  const [request, setRequest] = useState(0);
  const origin = useRef<HTMLButtonElement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const calendarTab = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useImperativeHandle(launcher, () => ({
    openFrom(trigger) {
      origin.current = trigger;
      setTab("calendar");
      setRequest(n => n + 1);
    },
  }), []);

  useEffect(() => {
    if (!request) return;
    close.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView?.({ block: "start" });
  }, [request]);

  function closeCalendar() {
    setTab("logs");
    (origin.current ?? calendarTab.current)?.focus();
    origin.current = null;
  }

  if (!logs.length && tab !== "calendar") return null;

  return (
    <div ref={root} className="scroll-mt-16 rounded-2xl border border-slate-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none"
      onKeyDown={event => {
        if (tab === "calendar" && event.key === "Escape" && !event.defaultPrevented) closeCalendar();
      }}>
      <div role="tablist" className="flex border-b border-slate-100 dark:border-slate-700">
        {(["logs", "calendar", "monthly"] as Tab[]).map((t) => (
          <button
            key={t}
            id={`tab-${t}`}
            role="tab"
            aria-selected={tab === t}
            aria-controls={`panel-${t}`}
            ref={t === "calendar" ? calendarTab : undefined}
            onClick={() => {
              origin.current = null;
              setTab(t);
            }}
            className={`flex-1 px-3 py-3.5 text-sm font-semibold transition-colors ${
              tab === t
                ? "border-b-2 border-blue-600 text-blue-600 dark:text-blue-400"
                : "text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
            }`}
          >
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-5">
        {tab === "logs" && (
          <div role="tabpanel" id="panel-logs" aria-labelledby="tab-logs">
            {/* モバイル: カードリスト。sm+ ではテーブル表示に切り替え */}
            <div className="sm:hidden">
              <RecentLogsCards logs={logs} today={today} googleHealthMetrics={googleHealthMetrics} seasonMap={seasonMap} />
            </div>
            <div className="hidden sm:block">
              <RecentLogsTable logs={logs} today={today} googleHealthMetrics={googleHealthMetrics} embedded seasonMap={seasonMap} />
            </div>
          </div>
        )}
        {tab === "calendar" && (
          <div role="tabpanel" id="panel-calendar" aria-labelledby="tab-calendar">
            <div className="mb-2 flex justify-end">
              <button ref={close} type="button" onClick={closeCalendar}
                className="min-h-11 rounded-lg px-2 text-sm font-medium text-blue-700 dark:text-blue-300">
                カレンダーを閉じる
              </button>
            </div>
            {failed ? <p role="alert">記録の取得に失敗しました。再読み込みしてください。</p> : (
              <MonthlyCalendar key={request} today={today} logs={logs} googleHealthMetrics={googleHealthMetrics} healthFailed={healthFailed} />
            )}
          </div>
        )}
        {tab === "monthly" && (
          <div role="tabpanel" id="panel-monthly" aria-labelledby="tab-monthly">
            {/* 過去の実績（昇順: 古い月から新しい月へ）*/}
            {monthStats.length > 0
              ? <SeasonSummary stats={[...monthStats].reverse()} />
              : !monthlyGoalSummaryRows?.length && (
                  <p className="py-8 text-center text-sm text-slate-400 dark:text-slate-500">データがありません</p>
                )
            }
            {/* 月次計画 vs 実績 */}
            {monthlyGoalSummaryRows && monthlyGoalSummaryRows.length > 0 && (
              <div className="mt-5">
                <MonthlyGoalTable rows={monthlyGoalSummaryRows} />
              </div>
            )}
            {/* 月別行動・生活サマリー（昇順: 古い月から新しい月へ）*/}
            {monthlyBehaviorStats && monthlyBehaviorStats.length > 0 && (
              <MonthlyBehaviorSummary stats={[...monthlyBehaviorStats].reverse()} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
