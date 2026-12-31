import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { addDaysStr } from "@/lib/utils/date";

const arrow = "grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-30 dark:text-slate-200 dark:hover:bg-slate-800";

export function MacroWeekNav({ today, end }: { today: string; end: string }) {
  const start = addDaysStr(end, -6) ?? end;
  const previous = addDaysStr(end, -7) ?? end;
  const next = addDaysStr(end, 7) ?? today;
  const latest = end === today;
  const showYear = start.slice(0, 4) !== today.slice(0, 4);
  const format = (date: string) => (showYear ? date : date.slice(5)).replaceAll("-", "/");

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-5">
      <div className="flex items-baseline gap-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 sm:text-[22px]">栄養分析</h1>
        <span className="hidden text-sm text-slate-500 sm:inline dark:text-slate-400">
          {latest ? "直近7日" : "選択した7日間"}
        </span>
      </div>
      <nav aria-label="集計期間" className={`flex max-w-full flex-wrap items-center justify-end gap-2 ${!latest ? "max-[365px]:contents" : ""}`}>
        {!latest && (
          <Link href="/macro" prefetch={false} className="inline-flex min-h-11 items-center px-1 text-sm font-medium text-blue-700 dark:text-blue-300">
            直近へ
          </Link>
        )}
        <div className="flex max-w-full items-center justify-between rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <Link href={`/macro?end=${previous}`} prefetch={false} aria-label="前の7日間" className={arrow}>
            <ChevronLeft size={18} aria-hidden />
          </Link>
          <span aria-live="polite" className="flex min-w-0 flex-wrap items-center justify-center gap-2 text-center text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">
            <CalendarDays size={16} className="hidden text-slate-500 sm:block dark:text-slate-400" aria-hidden />
            {format(start)} 〜 {format(end)}
          </span>
          {latest ? (
            <button type="button" disabled aria-label="次の7日間" className={arrow}><ChevronRight size={18} aria-hidden /></button>
          ) : (
            <Link href={next >= today ? "/macro" : `/macro?end=${next}`} prefetch={false} aria-label="次の7日間" className={arrow}>
              <ChevronRight size={18} aria-hidden />
            </Link>
          )}
        </div>
      </nav>
    </div>
  );
}
