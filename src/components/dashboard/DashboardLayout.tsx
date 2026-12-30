"use client";

import { useRef } from "react";
import { CalendarLauncher, type CalendarHandle, LogEditorLauncher, type LogEditorHandle } from "./DashboardControls";
import type { TodayMeal } from "./TodayMealCard";
import type { MealGoals } from "@/lib/utils/mealBalance";

/**
 * DashboardLayout — ダッシュボード共通レイアウト
 *
 * #361: PC aside サイドバーを廃止し、MobileMealLoggerSheet（PC/モバイル共用）に統一。
 *   - 以前: lg+ では w-80 の sticky aside サイドバーで MealLogger を常時表示
 *   - 以降: 全サイズで trigger ボタン → modal / bottom sheet で入力
 *   - メインコンテンツ列が常に full-width になりダッシュボードが広く使えるようになる
 */

import type { GoogleHealthStatusSnapshot } from "@/lib/googleHealth/status";
import { DashboardQuickActions } from "./DashboardQuickActions";

interface DashboardLayoutProps {
  children: React.ReactNode;
  weightCard?: React.ReactNode;
  /** 左右カラムの上に全幅で表示するコンテンツ（シーズンバッジ・エラーバナーなど） */
  header?: React.ReactNode;
  googleHealthStatus: GoogleHealthStatusSnapshot;
  legacyNutrition?: boolean;
  goals?: MealGoals | null;
  todayMeal?: TodayMeal;
}

export function DashboardLayout({ children, header, weightCard, googleHealthStatus, legacyNutrition, goals, todayMeal }: DashboardLayoutProps) {
  const editor = useRef<LogEditorHandle>(null);
  const calendar = useRef<CalendarHandle>(null);
  return (
    <div className="flex min-h-screen flex-col gap-2 bg-slate-50 py-2 sm:py-4 dark:bg-slate-950">
      {/* 全幅ヘッダー（シーズンバッジ・エラーバナーなど） */}
      {header && <div className="space-y-2 empty:hidden">{header}</div>}

      {/* メインコンテンツ（full-width） */}
      <main className="flex min-w-0 flex-col gap-3 tabular-nums sm:gap-4 [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-blue-600 dark:[&_:focus-visible]:outline-blue-400">
        {/* 記録・Google Health 同期の主要アクション */}
        <CalendarLauncher.Provider value={calendar}>
          <LogEditorLauncher.Provider value={editor}>
            <DashboardQuickActions weightCard={weightCard} todayMeal={todayMeal} goals={goals} legacyNutrition={legacyNutrition} googleHealthStatus={googleHealthStatus} />
            {children}
          </LogEditorLauncher.Provider>
        </CalendarLauncher.Provider>
      </main>
    </div>
  );
}
