import type { SeasonCalendar } from "@/lib/utils/seasonComparison";
import { seasonResult } from "@/lib/utils/seasonResults";
import { SeasonComparisonAccordion } from "./SeasonComparisonAccordion";
import { SeasonComparisonTable, type MilestoneProps } from "./SeasonComparisonTable";
import { SeasonLowChart } from "./SeasonLowChart";

export function SeasonResults({ calendars, seasons, milestoneRows }: {
  calendars: SeasonCalendar[];
  seasons: string[];
  milestoneRows: MilestoneProps["milestoneRows"];
}) {
  const phase = calendars[0]?.season.phase;
  if (!phase) return null;
  const results = calendars.map((calendar, i) => seasonResult(calendar, seasons[i] ?? calendar.season.name));
  const props = { seasons, milestoneRows, results, isCut: phase === "Cut" };

  return (
    <details className="min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100">
        時点別の比較とシーズン結果
      </summary>
      <div className="space-y-5 px-3 pb-4 text-slate-800 sm:px-4 dark:text-slate-100">
        {results.length > 1 && <div className="md:hidden"><SeasonComparisonAccordion {...props} /></div>}
        <div className={results.length > 1 ? "hidden md:block" : undefined}>
          <SeasonComparisonTable {...props} />
        </div>
        <SeasonLowChart results={results} phase={phase} />
      </div>
    </details>
  );
}
