"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { TdeeDay } from "@/lib/utils/tdeeTimeline";
import { longDate, stateLabel } from "./TdeeDayDetail";
import { amount, balanceInk } from "./format";

interface Props {
  data: TdeeDay[];
  page: number;
  selected: string | null;
  onSelect: (index: number) => void;
  onPage: (page: number) => void;
}

export function TdeeDailyTable({ data, page, selected, onSelect, onPage }: Props) {
  const pages = Math.ceil(data.length / 7);
  const end = data.length - page * 7;
  const rows = data.slice(Math.max(0, end - 7), end).reverse();
  const pageButton = "flex min-h-11 items-center scroll-my-20 gap-1 rounded-lg px-1 font-medium sm:px-2 text-blue-700 disabled:text-slate-400 dark:text-blue-300 dark:disabled:text-slate-500";
  if (!rows.length) return null;
  return (
    <div className="@container text-sm tabular-nums">
      <div className="mb-2 flex flex-wrap justify-between gap-1 text-xs text-slate-600 dark:text-slate-300">
        <span>{rows.at(-1)?.date}〜{rows[0]?.date}</span>
        <span>当日の摂取 − 日別推定TDEE</span>
      </div>
      <table aria-label="日別の摂取と推定TDEE" className="block w-full text-right sm:table">
        <thead className="sr-only text-xs text-slate-600 sm:not-sr-only sm:table-header-group dark:text-slate-300">
          <tr><th className="text-left">日付</th><th>記録</th><th>摂取</th><th>推定TDEE</th><th>日別収支</th></tr>
        </thead>
        <tbody className="block sm:table-row-group">
          {rows.map((d, i) => {
            const active = d.date === selected;
            const date = longDate(d.date);
            return (
              <tr key={d.date} className={`relative grid grid-cols-12 items-center gap-y-1 border-t border-slate-100 py-3 hover:bg-slate-50 sm:table-row dark:border-slate-700 dark:hover:bg-slate-800 ${active ? "bg-blue-50 dark:bg-blue-950" : ""}`}>
                <th scope="row" className="col-span-4 text-left">
                  <button type="button" data-tdee-day={d.date} aria-pressed={active} aria-label={date + "の詳細"}
                    className="scroll-my-20 font-medium text-blue-700 after:absolute after:inset-0 aria-pressed:underline sm:min-h-11 dark:text-blue-300"
                    onClick={() => onSelect(end - i - 1)}>
                    {date.slice(5)}
                  </button>
                </th>
                <td className="col-span-3 col-start-5 row-start-1 text-center text-xs text-slate-600 sm:text-right dark:text-slate-300">
                  <span className={d.state === "confirmed" ? "sr-only sm:not-sr-only" : d.state === "draft" ? "text-amber-800 dark:text-amber-300" : ""}>
                    {stateLabel[d.state]}
                  </span>
                </td>
                <td className="col-span-5 col-start-1 row-start-2 text-left text-xs sm:text-right sm:text-sm">
                  <span className="sm:hidden @max-[17rem]:block">摂取 </span><span className="whitespace-nowrap">{amount(d.calories, false, " kcal")}</span>
                </td>
                <td className="col-span-7 col-start-6 row-start-2 text-xs sm:text-sm">
                  <span className="sm:hidden @max-[17rem]:block">推定TDEE </span><span className="whitespace-nowrap">{amount(d.tdee, false, " kcal")}</span>
                </td>
                <td className={"col-span-5 col-start-8 row-start-1 font-medium " + balanceInk(d.dailyBalance, d.phase)}>
                  <span className="sr-only sm:hidden">日別収支 </span>{amount(d.dailyBalance, true, " kcal")}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {pages > 1 && <div className="mt-2 flex flex-wrap items-center justify-between">
        <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)} className={pageButton}>
          <ChevronLeft size={16} aria-hidden />新しい日
        </button>
        <span className="text-center text-xs whitespace-nowrap @max-[17rem]:order-first @max-[17rem]:w-full" aria-live="polite">{page + 1} / {pages}</span>
        <button type="button" disabled={page + 1 === pages} onClick={() => onPage(page + 1)} className={pageButton}>
          過去の日<ChevronRight size={16} aria-hidden />
        </button>
      </div>}
    </div>
  );
}
