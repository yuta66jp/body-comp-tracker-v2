"use client";

/**
 * MonthlyCalendar — 月間ログカレンダー
 *
 * react-day-picker v9 の DayPicker をベースに、各日セルを DailyLog データで
 * カスタム描画する。
 *
 * レイアウト仕様:
 *   セル高さ: 表示内容に応じて伸縮。
 *
 *   情報の縦方向優先順位:
 *     1. 日付（補助・小・左上）
 *     2. 体重 + 前日差分（近接表示: 71.2kg (+0.3)）
 *     3. カロリー + 差分（近接表示: 1984k (+65)）
 *     3b. 就寝 / 起床時刻（sm 以上）
 *     3c. 睡眠（sm 以上）
 *     4. 特殊日タグ（優先順位順で最大 2 件 + "+n"。sm 以上）
 *     4m. トレーニング部位（モバイルのみ）
 *     5. コンディションタグ（sm 以上）
 *
 * 選択日詳細パネル:
 *   日付セルをタップするとカレンダー直下にインラインパネルを表示。
 *   就寝・起床・睡眠・特殊日・トレーニング・排便を確認できる。
 *   再タップで解除。月切替時にリセット。
 *
 * 土日祝:
 *   - 土曜: 日付テキスト text-sky-600 / セル bg-sky-50
 *   - 日曜・祝日: 日付テキスト text-rose-600 / セル bg-rose-50
 *   - 祝日判定: japanese-holidays パッケージを使用
 *   - 祝日名: 日付行の右端に 補助表示（省略あり）
 *
 * 開始曜日: 日曜始まり（weekStartsOn={0}）
 *
 * 差分計算: buildCalendarDayMap に委譲。
 * 直前ログ（欠損日跨ぎあり）との差分を表示する。
 */

import { formatNutrient, signedNutrient } from "@/lib/utils/nutritionPrecision";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { LogEditorLauncher } from "./DashboardControls";
import { DayPicker } from "react-day-picker";
import { ja } from "date-fns/locale";
import * as JapaneseHolidays from "japanese-holidays";
import type { DashboardDailyLog } from "@/lib/supabase/types";
import type { GoogleHealthDailyMetricForDisplay } from "@/lib/googleHealth/displayMetrics";
import { buildCalendarDayMap, getMobileTrainingLabel, toDateKey, type CalendarDayData, type CalendarDayTagInfo } from "@/lib/utils/calendarUtils";
import type { DayProps } from "react-day-picker";
import { toJstDateStr } from "@/lib/utils/date";
import { extractJstHHMM } from "@/lib/utils/sleepSession";
import { formatGoogleHealthDailyMetricLine } from "@/lib/googleHealth/displayMetrics";
import { getNutritionState, nutritionStateLabels, isRecordedCalories } from "@/lib/utils/nutritionRecord";

// ── コンテキスト ──────────────────────────────────────────────────────────────

interface CalendarCtx {
  dayMap:      Map<string, CalendarDayData>;
  todayKey:    string;
  selectedKey: string | null;
  onSelectDay: (key: string) => void;
}

const CalendarContext = createContext<CalendarCtx>({
  dayMap:      new Map(),
  todayKey:    "",
  selectedKey: null,
  onSelectDay: () => {},
});

// ── セル高さ定数 ─────────────────────────────────────────────────────────────
const CELL_H = "min-h-20 sm:min-h-32";

// ── 特殊日タグ表示優先順位 ────────────────────────────────────────────────────
const DAY_TAG_DISPLAY_PRIORITY = [
  "is_cheat_day",
  "is_refeed_day",
  "is_eating_out",
  "is_travel_day",
  "is_tanning_day",
  "is_posing_day",
] as const;

const MAX_DAY_TAG_DISPLAY = 2;

function buildDayTagDisplay(dayTags: CalendarDayTagInfo[]): {
  displayTags: CalendarDayTagInfo[];
  moreCount: number;
} {
  const prioritized: CalendarDayTagInfo[] = [];
  const rest: CalendarDayTagInfo[] = [];
  for (const key of DAY_TAG_DISPLAY_PRIORITY) {
    const found = dayTags.find((t) => t.key === key);
    if (found) prioritized.push(found);
  }
  for (const t of dayTags) {
    if (!DAY_TAG_DISPLAY_PRIORITY.includes(t.key as typeof DAY_TAG_DISPLAY_PRIORITY[number])) {
      rest.push(t);
    }
  }
  const sorted = [...prioritized, ...rest];
  return {
    displayTags: sorted.slice(0, MAX_DAY_TAG_DISPLAY),
    moreCount:   Math.max(0, sorted.length - MAX_DAY_TAG_DISPLAY),
  };
}

// ── 曜日タイプ判定 ────────────────────────────────────────────────────────────

type WeekdayType = "weekday" | "saturday" | "sunday-holiday";

function getWeekdayType(date: Date): WeekdayType {
  const dow = date.getDay();
  if (dow === 6) return "saturday";
  if (dow === 0) return "sunday-holiday";
  if (JapaneseHolidays.isHoliday(date)) return "sunday-holiday";
  return "weekday";
}

const CELL_BG: Record<WeekdayType, string> = {
  weekday:          "bg-white hover:bg-slate-50/60 transition-colors dark:bg-slate-900 dark:hover:bg-slate-800/60",
  saturday:         "bg-sky-50 hover:bg-sky-100/60 transition-colors dark:bg-sky-900/20 dark:hover:bg-sky-900/40",
  "sunday-holiday": "bg-rose-50 hover:bg-rose-100/60 transition-colors dark:bg-rose-900/20 dark:hover:bg-rose-900/40",
};

const DATE_NUM_COLOR: Record<WeekdayType, string> = {
  weekday:          "text-slate-700 dark:text-slate-200",
  saturday:         "text-sky-700 font-semibold dark:text-sky-300",
  "sunday-holiday": "text-rose-700 font-semibold dark:text-rose-300",
};

// ── カスタム Day コンポーネント ─────────────────────────────────────────────

function CalendarDayCell({ day, modifiers }: DayProps) {
  const { dayMap, todayKey, selectedKey, onSelectDay } = useContext(CalendarContext);

  if (modifiers.outside) {
    return (
      <td className="border border-slate-50 bg-slate-50/30 relative dark:border-slate-800 dark:bg-slate-800/30">
        <div className={CELL_H} />
      </td>
    );
  }

  const dateKey     = toDateKey(day.date);
  const isToday     = dateKey === todayKey;
  const isSelected  = dateKey === selectedKey;
  const weekdayType = getWeekdayType(day.date);
  const data        = dayMap.get(dateKey);
  const dayNum      = day.date.getDate();
  const holidayName = JapaneseHolidays.isHoliday(day.date) || null;

  const tdCls =
    "border border-slate-100 dark:border-slate-700 relative cursor-pointer " +
    CELL_BG[weekdayType] +
    (isToday
      ? " ring-2 ring-inset ring-blue-400"
      : isSelected
      ? " ring-2 ring-inset ring-violet-400"
      : "");

  const dateNumCls = isToday
    ? "text-blue-600 font-bold"
    : DATE_NUM_COLOR[weekdayType];

  const innerCls = `${CELL_H} flex flex-col gap-1 px-px py-1 tracking-tight min-[420px]:px-0.5 min-[420px]:tracking-normal sm:p-1.5 [overflow-wrap:anywhere]`;

  const mobileTrainingLabel = data
    ? getMobileTrainingLabel(data.log.training_type)
    : null;

  const { displayTags, moreCount } = data?.dayTags.length
    ? buildDayTagDisplay(data.dayTags)
    : { displayTags: [], moreCount: 0 };

  return (
    <td className={tdCls}>
      <button
        type="button"
        className="absolute inset-0 z-10 size-full cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600"
        data-calendar-date={dateKey}
        aria-label={`${day.date.getFullYear()}年${day.date.getMonth() + 1}月${dayNum}日`}
        aria-current={isToday ? "date" : undefined}
        aria-pressed={isSelected}
        onClick={() => onSelectDay(dateKey)}
      >
        {isSelected && <span aria-hidden className="absolute right-0 top-0 rounded-bl bg-blue-700 px-0.5 text-xs text-white sm:px-1">✓</span>}
      </button>
      <div className={innerCls}>

        {/* ① 日付（左）+ 祝日名（右・補助） */}
        <div className="flex items-baseline justify-between gap-0.5 leading-none">
          <span className={`text-xs leading-none ${dateNumCls}`}>{dayNum}</span>
          {holidayName && (
            <span className="min-w-0 flex-1 truncate text-right text-xs leading-none text-rose-700 dark:text-rose-300 ml-0.5">
              {holidayName}
            </span>
          )}
        </div>

        {/* ② 体重 + 前日差分 */}
        <div className="mt-1 flex items-baseline gap-0.5 leading-none flex-wrap">
          {data?.log.weight != null ? (
            <>
              <span className="text-xs sm:text-sm font-bold text-slate-800 leading-none dark:text-slate-200">
                {data.log.weight.toFixed(1)}
              </span>
              <span className="hidden text-xs text-slate-600 sm:inline dark:text-slate-300">kg</span>
              {data?.weightDelta != null && (
                <span className="hidden text-xs font-medium leading-none text-slate-600 sm:inline dark:text-slate-300">
                  ({data.weightDelta > 0 ? "+" : ""}{data.weightDelta.toFixed(1)})
                </span>
              )}
            </>
          ) : (
            <span className="text-xs leading-none text-slate-600 dark:text-slate-300">—</span>
          )}
        </div>

        {/* ③ カロリー + 差分 */}
        {isRecordedCalories(data?.log.calories) && (
          <div className="mt-0.5 flex items-baseline gap-0.5 leading-none flex-wrap">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              <span className="min-[420px]:hidden">{formatNutrient(data.log.calories, 0).replaceAll(",", "")}</span>
              <span className="hidden min-[420px]:inline">{formatNutrient(data.log.calories, 0)}</span>
            </span>
            <span className="hidden text-xs text-slate-600 sm:inline dark:text-slate-300">kcal</span>
            {data?.calDelta != null && (
              <span className="hidden text-xs font-medium leading-none text-slate-600 sm:inline dark:text-slate-300">
                ({signedNutrient(data.calDelta, 0)})
              </span>
            )}
          </div>
        )}

        {/* ③-b 就寝 / 起床時刻（デスクトップのみ）*/}
        {(data?.bed_at != null || data?.wake_at != null) && (() => {
          const bedHHMM  = data?.bed_at  ? extractJstHHMM(data.bed_at)  : null;
          const wakeHHMM = data?.wake_at ? extractJstHHMM(data.wake_at) : null;
          if (!bedHHMM && !wakeHHMM) return null;
          return (
            <div className="mt-0.5 hidden sm:flex items-baseline gap-1.5 leading-none flex-wrap">
              {bedHHMM && (
                <span className="inline-flex items-baseline gap-0.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400">就寝</span>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{bedHHMM}</span>
                </span>
              )}
              {wakeHHMM && (
                <span className="inline-flex items-baseline gap-0.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400">起床</span>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{wakeHHMM}</span>
                </span>
              )}
            </div>
          );
        })()}

        {/* ③-c 睡眠（デスクトップのみ）*/}
        {data?.sleep_hours != null && (
          <div className="mt-0.5 hidden sm:flex items-baseline gap-1.5 leading-none flex-wrap">
            <span className="inline-flex items-baseline gap-0.5">
              <span className="text-xs text-slate-500 dark:text-slate-400">睡眠</span>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {data.sleep_hours % 1 === 0 ? data.sleep_hours.toFixed(0) : data.sleep_hours.toFixed(1)}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">h</span>
            </span>
          </div>
        )}

        {/* ④ 特殊日タグ（デスクトップのみ・最大 2 件 + "+n"）*/}
        {displayTags.length > 0 && (
          <div className="mt-0.5 hidden sm:flex flex-wrap gap-0.5 items-center">
            {displayTags.map((tag) => (
              <span
                key={tag.key}
                className={`rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none ${tag.colorClass}`}
              >
                {tag.label}
              </span>
            ))}
            {moreCount > 0 && (
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                +{moreCount}
              </span>
            )}
          </div>
        )}

        {/* ④-mobile トレーニング部位（モバイルのみ）*/}
        {mobileTrainingLabel && (
          <div className="mt-0.5 sm:hidden">
            <span className={`rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none ${mobileTrainingLabel.colorClass}`}>
              {mobileTrainingLabel.label}
            </span>
          </div>
        )}

        {/* ⑤ コンディションタグ（sm 以上）*/}
        {data?.conditionTags && data.conditionTags.length > 0 && (
          <div className="mt-0.5 hidden flex-wrap gap-0.5 sm:flex">
            {data.conditionTags.map((tag) => (
              <span
                key={tag.key}
                className={`rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none ${tag.colorClass}`}
              >
                {tag.label}
              </span>
            ))}
          </div>
        )}

      </div>
    </td>
  );
}

// ── 選択日詳細パネル ────────────────────────────────────────────────────────

const DOW_JA = ["日", "月", "火", "水", "木", "金", "土"] as const;

/** ラベル + 値の1行。value が null/undefined の場合は "—" を表示する。 */
function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="w-12 shrink-0 text-xs text-slate-600 dark:text-slate-300">{label}</span>
      <span className="text-balance text-sm font-medium text-slate-700 dark:text-slate-300">{value ?? "—"}</span>
    </div>
  );
}

function DayDetailPanel({
  dateKey, data, today, metric, healthFailed, onClose,
}: {
  dateKey: string;
  data: CalendarDayData | undefined;
  today: string;
  metric?: GoogleHealthDailyMetricForDisplay;
  healthFailed?: boolean;
  onClose: () => void;
}) {
  const [y, mo, d] = dateKey.split("-").map(Number) as [number, number, number];
  const dateObj    = new Date(y, mo - 1, d);
  const dow        = DOW_JA[dateObj.getDay()];
  const dateLabel = `${y}年${mo}月${d}日（${dow}）`;
  const editor = useContext(LogEditorLauncher);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: "center" });
  }, [dateKey]);
  const holidayName = JapaneseHolidays.isHoliday(dateObj) || null;

  const bedHHMM  = data?.bed_at  ? extractJstHHMM(data.bed_at)  : null;
  const wakeHHMM = data?.wake_at ? extractJstHHMM(data.wake_at) : null;

  const hasSleepData = bedHHMM != null || wakeHHMM != null || data?.sleep_hours != null;

  const trainingTag = data?.conditionTags.find((t) => t.key === "training");
  const bowelTag    = data?.conditionTags.find((t) => t.key === "bowel");
  const workTag     = data?.conditionTags.find((t) => t.key === "work");
  const hasConditionData = !!(
    (data?.dayTags.length ?? 0) > 0 || trainingTag || bowelTag || workTag
  );

  return (
    <div role="region" aria-label={dateLabel + "の記録"} className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">

      {/* ヘッダー */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-700">
        <h3 ref={heading} tabIndex={-1} className="text-sm font-semibold text-slate-700 dark:text-slate-300">{dateLabel}</h3>
        {holidayName && (
          <span className="text-xs text-rose-700 dark:text-rose-300">{holidayName}</span>
        )}
        <button
          onClick={onClose}
          className="ml-auto size-11 shrink-0 text-base text-slate-600 dark:text-slate-300"
          aria-label="日付の詳細を閉じる"
        >
          ✕
        </button>
      </div>

      {healthFailed ? (
        <p className="p-3 text-xs text-amber-800 dark:text-amber-300">Google Health の記録を取得できませんでした。</p>
      ) : metric && (
        <p className="p-3 text-sm">Google Health　{formatGoogleHealthDailyMetricLine(metric)}</p>
      )}
      {!data ? (
        <p className="px-3 py-3 text-sm text-slate-600 dark:text-slate-300">この日の体重・食事の記録はありません</p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-700">

          <div className="grid gap-1 px-3 py-2.5 sm:grid-cols-2">
            <DetailRow label="体重" value={data.log.weight === null ? "未測定" : data.log.weight.toFixed(1) + " kg"} />
            <DetailRow label="食事" value={[
              isRecordedCalories(data.log.calories) && formatNutrient(data.log.calories, 0) + " kcal",
              nutritionStateLabels[getNutritionState(data.log, today)],
            ].filter(Boolean).join(" ・ ")} />
          </div>
          {(data.weightDelta != null || data.calDelta != null) && (
            <p className="px-3 py-2 text-xs text-slate-600 sm:hidden dark:text-slate-300">
              前回比　{[
                data.weightDelta !== null && `体重 ${data.weightDelta > 0 ? "+" : ""}${data.weightDelta.toFixed(1)} kg`,
                data.calDelta !== null && `食事 ${signedNutrient(data.calDelta, 0)} kcal`,
              ].filter(Boolean).join(" ・ ")}
            </p>
          )}
          {/* 睡眠・時刻セクション */}
          {hasSleepData && (
            <div className="px-3 py-2.5 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
              <DetailRow label="就寝" value={bedHHMM} />
              <DetailRow label="起床" value={wakeHHMM} />
              <DetailRow
                label="睡眠"
                value={data.sleep_hours != null
                  ? `${data.sleep_hours % 1 === 0 ? data.sleep_hours.toFixed(0) : data.sleep_hours.toFixed(1)}h`
                  : null}
              />
            </div>
          )}

          {/* 生活・コンディションセクション */}
          {hasConditionData && (
            <div className="px-3 py-2.5 space-y-1.5">

              {/* 特殊日タグ（全件） */}
              {data.dayTags.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="shrink-0 text-xs text-slate-600 dark:text-slate-300">特殊日</span>
                  {data.dayTags.map((tag) => (
                    <span
                      key={tag.key}
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold leading-none ${tag.colorClass}`}
                    >
                      {tag.label}
                    </span>
                  ))}
                </div>
              )}

              {/* トレーニング */}
              {trainingTag && (
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 text-xs text-slate-600 dark:text-slate-300">トレーニング</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold leading-none ${trainingTag.colorClass}`}>
                    {trainingTag.label}
                  </span>
                </div>
              )}

              {/* 排便 */}
              {bowelTag && (
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 text-xs text-slate-600 dark:text-slate-300">排便</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold leading-none ${bowelTag.colorClass}`}>
                    {bowelTag.label}
                  </span>
                </div>
              )}

              {/* 勤務 */}
              {workTag && (
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 text-xs text-slate-600 dark:text-slate-300">勤務</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold leading-none ${workTag.colorClass}`}>
                    {workTag.label}
                  </span>
                </div>
              )}

            </div>
          )}
        </div>
      )}
      {editor && (
        <div className="p-3">
          <button type="button" onClick={event => editor.current?.openDate(dateKey, event.currentTarget)}
            className="min-h-11 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700">
            {data ? "この日を編集" : "この日に記録"}
          </button>
        </div>
      )}
    </div>
  );
}

// ── メインコンポーネント ──────────────────────────────────────────────────────

interface MonthlyCalendarProps {
  today?: string;
  healthFailed?: boolean;
  logs: DashboardDailyLog[];
  googleHealthMetrics?: GoogleHealthDailyMetricForDisplay[];
}

export function MonthlyCalendar({ logs, googleHealthMetrics = [], today: todayKey = toJstDateStr(), healthFailed }: MonthlyCalendarProps) {
  const root = useRef<HTMLDivElement>(null);
  const focusDay = useRef<string | null>(null);
  const [y, m]   = todayKey.split("-").map(Number) as [number, number, number];

  const [month,       setMonth]       = useState<Date>(new Date(y, m - 1, 1));
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const dayMap = useMemo(
    () => buildCalendarDayMap(logs, googleHealthMetrics, todayKey),
    [logs, googleHealthMetrics, todayKey],
  );

  const handleSelectDay = useCallback((key: string) => {
    setSelectedKey(prev => prev === key ? null : key);
  }, []);

  function closeDetail() {
    root.current?.querySelector<HTMLButtonElement>(`[data-calendar-date="${selectedKey}"]`)?.focus();
    setSelectedKey(null);
  }

  useEffect(() => {
    if (focusDay.current) {
      root.current?.querySelector<HTMLButtonElement>(`[data-calendar-date="${focusDay.current}"]`)?.focus();
      focusDay.current = null;
    }
  }, [month]);

  // 月切替時に選択状態をリセット
  const handleMonthChange = useCallback((newMonth: Date) => {
    setMonth(newMonth);
    setSelectedKey(null);
  }, []);

  const ctxValue: CalendarCtx = useMemo(
    () => ({ dayMap, todayKey, selectedKey, onSelectDay: handleSelectDay }),
    [dayMap, todayKey, selectedKey, handleSelectDay]
  );

  return (
    <CalendarContext.Provider value={ctxValue}>
      <div ref={root} onKeyDown={event => {
        if (event.key === "Escape" && selectedKey) {
          event.preventDefault();
          closeDetail();
          return;
        }
        const date = (event.target as HTMLElement).dataset.calendarDate;
        const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        const offset = steps[event.key];
        if (!date || !offset) return;
        event.preventDefault();
        const next = new Date(date + "T00:00:00");
        next.setDate(next.getDate() + offset);
        const key = toDateKey(next);
        const target = root.current?.querySelector<HTMLButtonElement>(`[data-calendar-date="${key}"]`);
        if (target) target.focus();
        else {
          focusDay.current = key;
          handleMonthChange(new Date(next.getFullYear(), next.getMonth(), 1));
        }
      }}>
        <p className="mb-2 text-xs text-slate-600 sm:hidden dark:text-slate-300">体重（kg）と食事（kcal）。日付を選ぶと詳細を表示します。</p>
        <DayPicker
          navLayout="after"
          labels={{ labelPrevious: () => "前月", labelNext: () => "翌月" }}
          month={month}
          onMonthChange={handleMonthChange}
          locale={ja}
          weekStartsOn={0}
          showOutsideDays
          components={{ Day: CalendarDayCell }}
          classNames={{
            root:          "w-full",
            months:        "w-full",
            month:         "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-y-2",
            month_caption: "px-1",
            caption_label: "text-sm font-semibold text-slate-700 dark:text-slate-300",
            nav:           "flex items-center gap-1",
            button_previous:
              "flex size-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 " +
              "hover:border-slate-300 hover:text-slate-600 transition-colors " +
              "dark:border-slate-600 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white",
            button_next:
              "flex size-11 items-center justify-center rounded-lg border border-slate-200 text-slate-600 " +
              "hover:border-slate-300 hover:text-slate-600 transition-colors " +
              "dark:border-slate-600 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white",
            chevron:       "size-4 fill-current",
            month_grid:    "col-span-full w-full border-collapse table-fixed",
            weekdays:      "",
            weekday:       "py-2 text-center text-xs font-semibold text-slate-600 dark:text-slate-300",
            weeks:         "",
            week:          "",
            day:           "",
            day_button:    "hidden",
          }}
        />

        {selectedKey && (
          <DayDetailPanel
            today={todayKey}
            metric={googleHealthMetrics.find(m => m.metric_date === selectedKey)}
            healthFailed={healthFailed}
            dateKey={selectedKey}
            data={dayMap.get(selectedKey)}
            onClose={closeDetail}
          />
        )}
      </div>
    </CalendarContext.Provider>
  );
}
