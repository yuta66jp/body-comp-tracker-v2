"use client";

/**
 * MonthlyGoalPlanSection
 *
 * Settings 画面に埋め込む月次目標体重計画の表示・編集セクション。
 *
 * - buildMonthlyGoalPlan (#101 ロジック) でプランを表示
 * - 当月・将来月 (最終月以外) の目標体重をインライン編集可
 * - 編集時は override 配列を upsert し、buildMonthlyGoalPlan で全体を再構築する
 *   (UI 側で再配分ロジックを持たない。redistributeMonthlyGoals は使用しない)
 * - 複数月 override (anchor) を同時に持てる
 * - 手動月に「解除」ボタンを表示し、解除するとその月が auto に戻る
 * - 警告・エラーを表示
 *
 * 今日の日付は today プロップから受け取る (テスト容易性のため)。
 */

import { useState, useMemo, useEffect } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { buildMonthlyGoalPlan } from "@/lib/utils/monthlyGoalPlan";
import {
  findBulkMonthlyGainLimitViolations,
  MAX_BULK_MONTHLY_GAIN_KG,
} from "@/lib/utils/bulkWeeklyPlanPace";
import { parseStrictNumber } from "@/lib/utils/parseNumber";
import type {
  MonthlyGoalOverride,
  MonthlyGoalErrorCode,
  MonthlyGoalWarning,
} from "@/lib/utils/monthlyGoalPlan";

// ─── Props ───────────────────────────────────────────────────────────────────

interface MonthlyGoalPlanSectionProps {
  goalWeight: number | null;
  contestDate: string | null;
  /** "Cut" | "Bulk" — deadline 文言の切り替えに使用 */
  phase?: string;
  currentWeight: number | null;
  today: string;
  planStartMonth?: string | null;
  planStartDate?: string | null;
  planStartWeight?: number | null;
  overrides: MonthlyGoalOverride[];
  onOverridesChange: (overrides: MonthlyGoalOverride[]) => void;
  savedOverrides?: MonthlyGoalOverride[];
  editing?: boolean;
  onEdit?: () => void;
  onInputState?: (pending: boolean, invalid: boolean) => void;
}

// ─── 表示ラベル ───────────────────────────────────────────────────────────────

function buildErrorLabels(deadlineLabel: string): Record<MonthlyGoalErrorCode, string> {
  return {
    INVALID_DEADLINE:           `${deadlineLabel}の形式が不正です`,
    INVALID_CURRENT_WEIGHT:     "現在体重を取得できません。体重を記録してください",
    INVALID_GOAL_WEIGHT:        "目標体重を設定してください",
    INVALID_OVERRIDE_WEIGHT:    "手動設定の体重が不正です。計画をリセットします",
    DEADLINE_IN_PAST:           `${deadlineLabel}が過去です`,
    NO_MONTHS:                  "計画対象月がありません",
    OVERRIDE_MONTH_OUT_OF_RANGE: "計画期間外の月に手動設定が含まれています",
  };
}

function warningLabel(w: MonthlyGoalWarning, deadlineLabel: string): string {
  switch (w.code) {
    case "ALREADY_AT_GOAL":
      return "現在体重が既に目標体重に達しています";
    case "DEADLINE_TOO_CLOSE":
      return `${deadlineLabel}まで残り1ヶ月以下です`;
    case "HIGH_MONTHLY_DELTA":
      return `${fmtMonth(w.month!)} の目標変化量 ${Math.abs(w.value!).toFixed(1)} kg が推奨上限 ${w.threshold} kg/月 を超えています`;
    case "WRONG_DIRECTION":
      return `${fmtMonth(w.month!)} の目標が最終目標と逆方向です`;
    case "MANUAL_GOAL_MISMATCH":
      return "手動設定値が最終目標に収束していません";
    default:
      return w.code satisfies never;
  }
}

// ─── ヘルパー ─────────────────────────────────────────────────────────────────

function validWeight(raw: string) {
  const n = parseStrictNumber(raw);
  return n !== null && n >= 20 && n <= 200;
}

/** "YYYY-MM" → "YYYY年M月" */
function fmtMonth(ym: string): string {
  const [y, m] = ym.split("-");
  return `${y}年${parseInt(m!, 10)}月`;
}

/** delta 表示: +1.0 / -1.0 / ±0.0 形式 */
function fmtDelta(kg: number): string {
  if (kg > 0) return `+${kg.toFixed(1)}`;
  return kg.toFixed(1);
}

/**
 * overrides 配列に override を upsert する (同月があれば更新、なければ追加)。
 * 既存の他月の override はすべて保持する。
 */
function upsertOverride(
  overrides: MonthlyGoalOverride[],
  override: MonthlyGoalOverride
): MonthlyGoalOverride[] {
  const idx = overrides.findIndex((o) => o.month === override.month);
  if (idx === -1) return [...overrides, override];
  return overrides.map((o, i) => (i === idx ? override : o));
}

// ─── スタイル定数 ─────────────────────────────────────────────────────────────

const inputCls =
  "min-w-0 w-20 max-w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100 text-right dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:bg-slate-700 dark:focus:ring-blue-900/40";

// ─── コンポーネント ───────────────────────────────────────────────────────────

export function MonthlyGoalPlanSection({
  goalWeight,
  contestDate,
  phase,
  currentWeight,
  today,
  planStartMonth,
  planStartDate,
  planStartWeight,
  overrides,
  onOverridesChange,
  onInputState,
  savedOverrides,
  editing = true,
  onEdit,
}: MonthlyGoalPlanSectionProps) {
  const deadlineLabel = phase === "Bulk" ? "目標日" : "コンテスト日";

  // ── 欠損チェック (plan を構築する前提条件) ────────────────────────────────
  if (!contestDate) {
    return (
      <PrereqMessage icon="info">
        {deadlineLabel}を設定してください（上の設定から）
      </PrereqMessage>
    );
  }
  if (goalWeight === null) {
    return (
      <PrereqMessage icon="info">
        目標体重を設定してください（上の設定から）
      </PrereqMessage>
    );
  }
  if (currentWeight === null) {
    return (
      <PrereqMessage icon="info">
        体重が記録されていません。まず体重を記録してください
      </PrereqMessage>
    );
  }

  return (
    <PlanContent
      goalWeight={goalWeight}
      contestDate={contestDate}
      currentWeight={currentWeight}
      today={today}
      planStartMonth={planStartMonth}
      planStartDate={planStartDate}
      planStartWeight={planStartWeight}
      overrides={overrides}
      onOverridesChange={onOverridesChange}
      savedOverrides={savedOverrides}
      editing={editing}
      onEdit={onEdit}
      onInputState={onInputState}
      deadlineLabel={deadlineLabel}
      phase={phase}
    />
  );
}

// ─── 前提条件メッセージ ───────────────────────────────────────────────────────

function PrereqMessage({
  icon,
  children,
}: {
  icon: "info" | "warning";
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
      {icon === "info" ? (
        <Info size={14} className="shrink-0 text-slate-400 dark:text-slate-500" />
      ) : (
        <AlertTriangle size={14} className="shrink-0 text-amber-600 dark:text-amber-400" />
      )}
      <span>{children}</span>
    </div>
  );
}

// ─── 本体 (前提条件がそろった場合) ──────────────────────────────────────────

interface PlanContentProps {
  goalWeight: number;
  contestDate: string;
  currentWeight: number;
  today: string;
  planStartMonth?: string | null;
  planStartDate?: string | null;
  planStartWeight?: number | null;
  overrides: MonthlyGoalOverride[];
  onOverridesChange: (overrides: MonthlyGoalOverride[]) => void;
  savedOverrides?: MonthlyGoalOverride[];
  editing?: boolean;
  onEdit?: () => void;
  onInputState?: (pending: boolean, invalid: boolean) => void;
  deadlineLabel: string;
  phase?: string;
}

function PlanContent({
  goalWeight,
  contestDate,
  currentWeight,
  today,
  planStartMonth,
  planStartDate,
  planStartWeight,
  overrides,
  onOverridesChange,
  onInputState,
  savedOverrides,
  editing = true,
  onEdit,
  deadlineLabel,
  phase,
}: PlanContentProps) {
  const ERROR_LABELS = buildErrorLabels(deadlineLabel);
  // プランを overrides + 他パラメータから算出
  // override 配列が source of truth。buildMonthlyGoalPlan が全体を再構築する。
  const plan = useMemo(
    () =>
      buildMonthlyGoalPlan({
        currentWeight: planStartWeight ?? currentWeight,
        today,
        planStartMonth,
        planStartDate,
        phase,
        finalGoalWeight: goalWeight,
        goalDeadlineDate: contestDate,
        monthlyActuals: [],
        overrides,
      }),
    [currentWeight, today, goalWeight, contestDate, overrides, phase, planStartDate, planStartMonth, planStartWeight]
  );

  const before = useMemo(() => editing && savedOverrides ? buildMonthlyGoalPlan({
    currentWeight: planStartWeight ?? currentWeight, today, planStartMonth, planStartDate, phase,
    finalGoalWeight: goalWeight, goalDeadlineDate: contestDate, monthlyActuals: [], overrides: savedOverrides,
  }) : null, [editing, savedOverrides, currentWeight, planStartWeight, today, planStartMonth, planStartDate, phase, goalWeight, contestDate]);
  const automaticChanges = plan.entries.filter((entry, index) => {
    const original = before?.entries[index];
    return original && entry.source !== "manual" && entry.targetWeight !== original.targetWeight;
  });
  const bulkLimitViolations =
    phase === "Bulk" && planStartDate
      ? findBulkMonthlyGainLimitViolations({
          startDate: planStartDate,
          targetDate: contestDate,
          entries: plan.entries,
        })
      : [];

  // 入力中の月だけを保持し、他の月は再配分後の値を直接使う。
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [all, setAll] = useState(!onEdit);
  const pending = Object.keys(inputValues).length > 0;
  const invalid = Object.values(inputValues).some(raw => !validWeight(raw));
  useEffect(() => {
    onInputState?.(pending, invalid);
  }, [pending, invalid, onInputState]);

  // プランに errors がある場合はエラー表示
  if (!plan.isValid) {
    return (
      <div className="space-y-1.5">
        {plan.errors.map((e) => (
          <div
            key={e.code}
            className="flex items-center gap-2 rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-600 dark:border-rose-700/50 dark:bg-rose-900/30 dark:text-rose-400"
          >
            <AlertTriangle size={14} className="shrink-0" />
            <span>{ERROR_LABELS[e.code]}</span>
          </div>
        ))}
      </div>
    );
  }

  const today_month = today.slice(0, 7);

  function handleChange(month: string, val: string) {
    setInputValues((prev) => ({ ...prev, [month]: val }));
  }

  /**
   * 月の編集をコミットする。
   * override 配列に upsert し、親に通知する。
   * buildMonthlyGoalPlan が全体を再構築するため、他月の manual override は保持される。
   */
  function clearInput(month: string) {
    setInputValues(prev => {
      const next = { ...prev };
      delete next[month];
      return next;
    });
  }

  function handleCommit(month: string, pin = false) {
    const entry = plan.entries.find(e => e.month === month);
    if (!entry) return;
    const display = entry.targetWeight.toFixed(1);
    const raw = inputValues[month] ?? display;
    if (!validWeight(raw)) return;
    const targetWeight = parseStrictNumber(raw)!;
    clearInput(month);
    if (targetWeight === Number(display) && !pin) return;
    onOverridesChange(upsertOverride(overrides, { month, targetWeight }));
  }

  /**
   * 月の手動 override を解除する。
   * override 配列からその月を削除し、buildMonthlyGoalPlan が auto に戻す。
   */
  function handleReset(month: string) {
    clearInput(month);
    const newOverrides = overrides.filter((o) => o.month !== month);
    onOverridesChange(newOverrides);
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {plan.entries.some(e => e.month < today_month) && (
          <div role="group" aria-label="表示期間" className="flex rounded-xl bg-slate-100 p-1 text-sm dark:bg-slate-800">
            {[false, true].map(value => (
              <button key={String(value)} type="button" aria-pressed={all === value}
                className="min-h-10 rounded-lg px-3 aria-pressed:bg-white aria-pressed:font-semibold aria-pressed:text-blue-700 aria-pressed:shadow-sm dark:aria-pressed:bg-slate-700 dark:aria-pressed:text-blue-200"
                onClick={() => setAll(value)}>{value ? "全期間" : "今月以降"}</button>
            ))}
          </div>
        )}
        {!editing && onEdit && plan.entries.slice(0, -1).some(e => e.month >= today_month) && (
          <button type="button" onClick={onEdit} aria-label="月別目標を編集"
            className="ml-auto min-h-11 rounded-xl border px-4 text-sm font-semibold text-blue-700 dark:text-blue-300">編集</button>
        )}
      </div>
      <div className="@container min-w-0">
        <table className="block w-full text-sm tabular-nums @min-[31rem]:table">
          <thead className="sr-only @min-[31rem]:not-sr-only @min-[31rem]:table-header-group">
            <tr className="bg-slate-50 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <th scope="col" className="p-2 text-left">対象月</th>
              <th scope="col" className="p-2 text-right">目標体重</th>
              <th scope="col" className="p-2 text-right">前月比</th>
              <th scope="col" className="p-2 text-center">設定方法</th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-slate-100 dark:divide-slate-800 @min-[31rem]:table-row-group">
            {plan.entries.map((entry, idx) => {
              if (!all && entry.month < today_month) return null;
              const isLast = idx === plan.entries.length - 1;
              const isCurrent = entry.month === today_month;
              const isPast = entry.month < today_month;
              const isManual = entry.source === "manual";

              return (
                <tr
                  key={entry.month}
                  className={`grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-center gap-x-1 rounded-lg px-1 py-2 @min-[31rem]:table-row ${isCurrent ? "bg-blue-50/70 dark:bg-blue-900/20" : ""}`}
                >
                  {/* 月 */}
                  <td className="min-w-0 py-1 @min-[31rem]:p-2">
                    <span className="font-medium text-slate-700 dark:text-slate-200">{fmtMonth(entry.month)}</span>
                    {isCurrent && (
                      <span className="ml-1.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-blue-900/30 dark:text-blue-400">
                        今月
                      </span>
                    )}
                    {isLast && (
                      <span className="ml-1.5 rounded-full bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-600 dark:bg-teal-900/30 dark:text-teal-400">
                        目標
                      </span>
                    )}
                  </td>

                  {/* 目標体重 */}
                  <td className="min-w-0 py-1 text-right @min-[31rem]:p-2">
                    {!editing || isLast || isPast ? (
                      <span className="font-semibold text-teal-600 dark:text-teal-400">
                        {entry.targetWeight.toFixed(1)} kg
                      </span>
                    ) : (
                      <div className="flex items-center justify-end gap-1">
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          min="20"
                          max="200"
                          value={inputValues[entry.month] ?? entry.targetWeight.toFixed(1)}
                          aria-invalid={entry.month in inputValues && !validWeight(inputValues[entry.month]!)}
                          aria-describedby={entry.month in inputValues && !validWeight(inputValues[entry.month]!) ? "monthly-error-" + entry.month : undefined}
                          onChange={(e) => handleChange(entry.month, e.target.value)}
                          onBlur={() => handleCommit(entry.month)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleCommit(entry.month);
                            }
                          }}
                          className={inputCls}
                          aria-label={`${fmtMonth(entry.month)} 目標体重`}
                        />
                        <span className="text-xs text-slate-400 dark:text-slate-500">kg</span>
                      </div>
                    )}
                    {entry.month in inputValues && !validWeight(inputValues[entry.month]!) && (
                      <p role="alert" id={"monthly-error-" + entry.month} className="mt-1 text-xs text-rose-600 dark:text-rose-300">20〜200 kgで入力してください</p>
                    )}
                  </td>

                  {/* 前月比 */}
                  <td className="col-start-2 row-start-2 text-right text-xs @min-[31rem]:p-2 @min-[31rem]:text-sm">
                    <span className="mr-1 text-slate-500 @min-[31rem]:hidden">前月比</span>
                    <span
                      className={`font-medium ${
                        entry.requiredDeltaKg < 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : entry.requiredDeltaKg > 0
                          ? "text-rose-500 dark:text-rose-400"
                          : "text-slate-400 dark:text-slate-500"
                      }`}
                    >
                      {fmtDelta(entry.requiredDeltaKg)} kg
                    </span>
                  </td>

                  {/* 種別バッジ */}
                  <td className="col-start-1 row-start-2 @min-[31rem]:p-2 @min-[31rem]:text-center">
                    {isLast ? (
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-600 dark:bg-teal-900/30 dark:text-teal-400">
                        最終目標
                      </span>
                    ) : isPast && isManual ? (
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-700 dark:text-slate-400">
                          履歴
                        </span>
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-blue-900/30 dark:text-blue-400">
                          手動
                        </span>
                      </div>
                    ) : isPast ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-700 dark:text-slate-400">
                        履歴
                      </span>
                    ) : isManual ? (
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-blue-900/30 dark:text-blue-400">
                          手動
                        </span>
                        {editing && <button
                          type="button"
                          onClick={() => handleReset(entry.month)}
                          className="min-h-11 text-xs font-medium text-blue-700 underline dark:text-blue-300"
                          aria-label={`${fmtMonth(entry.month)} 手動設定を解除`}
                        >
                          自動に戻す
                        </button>}
                      </div>
                    ) : (<>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-400 dark:bg-slate-700 dark:text-slate-400">
                        自動
                      </span>
                      {editing && <button type="button" className="mx-auto block min-h-11 text-xs text-blue-600 dark:text-blue-300"
                        aria-label={fmtMonth(entry.month) + " この値で固定"}
                        onClick={() => handleCommit(entry.month, true)}>この値で固定</button>}
                    </>)}
                  </td>

                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && (
        <p className="mt-3 text-sm text-slate-700 dark:text-slate-300" aria-live="polite">
          全期間の手動設定　{overrides.length}件
          {automaticChanges.length > 0 && <span className="mt-1 block">自動配分で変わる月　{automaticChanges.map(e => fmtMonth(e.month)).join("、")}</span>}
        </p>
      )}
      {/* 警告 */}
      {plan.warnings.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {plan.warnings.map((w) => (
            <div
              key={`${w.code}-${w.month ?? ""}-${w.value ?? ""}-${w.threshold ?? ""}`}
              className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 px-4 py-2.5 text-xs text-amber-700 dark:border-amber-700/50 dark:bg-amber-900/30 dark:text-amber-400"
            >
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>{warningLabel(w, deadlineLabel)}</span>
            </div>
          ))}
        </div>
      )}

      {bulkLimitViolations.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {bulkLimitViolations.map((violation) => (
            <div
              key={violation.month}
              className="flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-700/50 dark:bg-rose-900/30 dark:text-rose-300"
            >
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>
                {fmtMonth(violation.month)} の増量 {violation.plannedDeltaKg.toFixed(2)} kg が上限 {violation.allowedDeltaKg.toFixed(2)} kgを超えています（月+{MAX_BULK_MONTHLY_GAIN_KG.toFixed(1)} kg、端数月は日数按分）。目標を{violation.maxTargetKg.toFixed(1)} kg以下にするか、前後の手動設定を確認してください。保存できません。
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 補足説明 */}
      <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
        最終月は「目標を変更」から修正できます。{editing && "過去月は履歴として固定し、今月以降のみ編集できます。変更は「月別目標を保存」で確定します。"}
      </p>
    </div>
  );
}
