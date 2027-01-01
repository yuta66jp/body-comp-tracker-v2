"use client";

import { SettingsReadError } from "./SettingsReadError";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  endSeason,
  startOrSwitchSeason,
  updateSeasonGoal,
  updateSeasonPlanStart,
} from "@/app/settings/seasonActions";
import { SeasonPlanReview } from "./SeasonPlanReview";
import { SeasonPlanStartEditor } from "./SeasonPlanStartEditor";
import type { SeasonLifecycleResult } from "@/app/settings/seasonActions";
import type { Season, SeasonPhase } from "@/lib/domain/season";
import {
  parseSeasonEndInput,
  parseSeasonGoalInput,
  parseSeasonStartInput,
} from "@/lib/schemas/seasonLifecycleSchema";
import { buildMonthlyGoalPlan } from "@/lib/utils/monthlyGoalPlan";
import { addDaysStr } from "@/lib/utils/date";
import { earliestGoalDate, previewSeasonGoalChange } from "@/lib/utils/seasonMonthlyPlan";
import {
  bulkLimitMessage,
  validateBulkMonthlyPlanLimit,
} from "@/lib/utils/bulkWeeklyPlanPace";

interface WeightLog {
  log_date: string;
  weight: number | null;
  season_id?: number | null;
}

interface SeasonLifecycleSectionProps {
  initialSeason: Season | null;
  lastEndDate?: string | null;
  weightLogs: WeightLog[];
  today: string;
  readError?: boolean;
  logsError?: boolean;
  onNotice?: (text: string) => void;
  onEditingChange?: (editing: boolean) => void;
}

type Mode = "start" | "switch" | "end" | "goal" | "planStart" | null;
type FieldErrors = Record<string, string>;

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-blue-900/40";

function latestWeightOnOrBefore(logs: WeightLog[], date: string): number | null {
  return [...logs]
    .filter((log) => log.log_date <= date && log.weight !== null)
    .sort((a, b) => b.log_date.localeCompare(a.log_date))[0]?.weight ?? null;
}

function formatWeight(weight: number | null): string {
  return weight === null ? "記録なし" : `${weight.toFixed(1)} kg`;
}

function errorsToMap(result: SeasonLifecycleResult): FieldErrors {
  if (result.ok || !result.fieldErrors) return {};
  return Object.fromEntries(result.fieldErrors.map((error) => [error.field, error.message]));
}

export function SeasonLifecycleSection({
  initialSeason,
  lastEndDate,
  weightLogs,
  today,
  readError = false,
  logsError = false,
  onNotice,
  onEditingChange,
}: SeasonLifecycleSectionProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    onEditingChange?.(mode !== null || busy);
  }, [mode, busy, onEditingChange]);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const defaultPhase: SeasonPhase = initialSeason?.phase === "Cut" ? "Bulk" : "Cut";
  const [startInput, setStartInput] = useState({
    expectedActiveSeasonId: initialSeason?.id ?? null,
    expectedActiveSeasonUpdatedAt: initialSeason?.updatedAt ?? null,
    name: "",
    phase: defaultPhase as string,
    startDate: today,
    targetDate: "",
    targetWeight: "",
  });
  const [endDate, setEndDate] = useState(today);
  const [goalInput, setGoalInput] = useState({
    expectedActiveSeasonId: initialSeason?.id ?? 0,
    expectedActiveSeasonUpdatedAt: initialSeason?.updatedAt ?? "",
    targetDate: initialSeason?.targetDate ?? "",
    targetWeight: initialSeason?.targetWeight?.toString() ?? "",
  });

  const startWeight = useMemo(
    () => startInput.phase === "Bulk"
      ? weightLogs.find((log) => log.log_date === startInput.startDate)?.weight ?? null
      : latestWeightOnOrBefore(weightLogs, startInput.startDate),
    [weightLogs, startInput.phase, startInput.startDate]
  );
  const reverseGoal = startWeight !== null && startInput.targetWeight !== "" && (
    startInput.phase === "Cut"
      ? Number(startInput.targetWeight) > startWeight
      : Number(startInput.targetWeight) < startWeight
  );
  const previousEnd = initialSeason ? initialSeason.startDate : lastEndDate;
  const earliestStart = previousEnd ? addDaysStr(previousEnd, 1) : null;
  const switchEndDate = initialSeason ? addDaysStr(startInput.startDate, -1) : null;
  const previewEndDate = mode === "switch" ? switchEndDate : endDate;
  const endWeight = useMemo(() => {
    if (!initialSeason || !previewEndDate) return null;
    const logs = weightLogs.filter(log =>
      log.season_id === initialSeason.id && log.log_date >= initialSeason.startDate
    );
    return latestWeightOnOrBefore(logs, previewEndDate);
  }, [weightLogs, initialSeason, previewEndDate]);
  const deadlineEnded = initialSeason !== null && initialSeason.targetDate < today;
  const planStartDate = initialSeason?.monthlyPlanStartDate ?? initialSeason?.startDate;
  const minGoalDate = initialSeason ? earliestGoalDate(initialSeason.startDate, planStartDate) : null;
  const goalDateError = minGoalDate && goalInput.targetDate && goalInput.targetDate < minGoalDate
    ? `目標日は${minGoalDate}以降にしてください`
    : undefined;
  const month = today.slice(0, 7);
  const currentTarget = useMemo(() => {
    if (!initialSeason || initialSeason.targetDate.slice(0, 7) <= month ||
      initialSeason.targetWeight === null || !initialSeason.monthlyPlanStartMonth ||
      initialSeason.monthlyPlanStartWeight === null) return null;
    const plan = buildMonthlyGoalPlan({
      currentWeight: initialSeason.monthlyPlanStartWeight, today,
      planStartMonth: initialSeason.monthlyPlanStartMonth,
      planStartDate, phase: initialSeason.phase,
      finalGoalWeight: initialSeason.targetWeight, goalDeadlineDate: initialSeason.targetDate,
      monthlyActuals: [], overrides: initialSeason.monthlyPlanOverrides,
    });
    return plan.isValid ? plan.entries.find(e => e.month === month) : null;
  }, [initialSeason, month, planStartDate, today]);
  const monthEnd = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  const goalButton = (
    <button type="button" onClick={() => changeMode("goal")}
      className="min-h-11 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
      目標を変更
    </button>
  );
  const goalPreview = useMemo(() => {
    if (
      !initialSeason ||
      initialSeason.targetWeight === null ||
      initialSeason.monthlyPlanStartMonth === null ||
      initialSeason.monthlyPlanStartWeight === null
    ) {
      return null;
    }
    const targetWeight = Number(goalInput.targetWeight);
    if (!Number.isFinite(targetWeight)) return null;
    return previewSeasonGoalChange(
      {
        phase: initialSeason.phase,
        startDate: initialSeason.startDate,
        startWeight: initialSeason.startWeight,
        planStartDate: initialSeason.monthlyPlanStartDate ?? initialSeason.startDate,
        targetDate: initialSeason.targetDate,
        targetWeight: initialSeason.targetWeight,
        planStartMonth: initialSeason.monthlyPlanStartMonth,
        planStartWeight: initialSeason.monthlyPlanStartWeight,
        overrides: initialSeason.monthlyPlanOverrides,
      },
      goalInput.targetDate,
      targetWeight
    );
  }, [goalInput.targetDate, goalInput.targetWeight, initialSeason]);
  const startBulkViolations = useMemo(() => {
    const targetWeight = Number(startInput.targetWeight);
    if (
      startInput.phase !== "Bulk" ||
      startWeight === null ||
      !startInput.targetDate ||
      !Number.isFinite(targetWeight)
    ) {
      return [];
    }
    return validateBulkMonthlyPlanLimit({
      phase: startInput.phase,
      startDate: startInput.startDate,
      startWeight,
      targetDate: startInput.targetDate,
      targetWeight,
    });
  }, [startInput, startWeight]);
  const goalBulkViolations = useMemo(() => {
    const targetWeight = Number(goalInput.targetWeight);
    if (
      initialSeason?.phase !== "Bulk" ||
      goalPreview === null ||
      !Number.isFinite(targetWeight)
    ) {
      return [];
    }
    return validateBulkMonthlyPlanLimit({
      phase: initialSeason.phase,
      startDate: initialSeason.startDate,
      startWeight: initialSeason.startWeight,
      targetDate: goalInput.targetDate,
      targetWeight,
      planStartDate: initialSeason.monthlyPlanStartDate ?? initialSeason.startDate,
      planStartMonth: initialSeason.monthlyPlanStartMonth,
      planStartWeight: initialSeason.monthlyPlanStartWeight,
      overrides: goalPreview.retainedOverrides,
    });
  }, [goalInput.targetDate, goalInput.targetWeight, goalPreview, initialSeason]);

  const [switchTo, setSwitchTo] = useState<Mode | undefined>();
  const [edited, setEdited] = useState(false);
  function changeMode(nextMode: Mode, discard = false) {
    if (nextMode === mode) { setSwitchTo(undefined); return; }
    if (!discard && mode && nextMode && (edited || confirming)) {
      setSwitchTo(nextMode);
      return;
    }
    setEdited(false);
    setSwitchTo(undefined);
    onNotice?.("");
    setMode(nextMode);
    setConfirming(false);
    setMessage(null);
    setFieldErrors({});
    if (nextMode === "switch" || nextMode === "start") {
      setStartInput({
        expectedActiveSeasonId: initialSeason?.id ?? null,
        expectedActiveSeasonUpdatedAt: initialSeason?.updatedAt ?? null,
        name: "",
        phase: initialSeason?.phase === "Cut" ? "Bulk" : "Cut",
        startDate: today,
        targetDate: "",
        targetWeight: "",
      });
    }
    if (nextMode === "end") setEndDate(today);
    if (nextMode === "goal" && initialSeason) {
      setGoalInput({
        expectedActiveSeasonId: initialSeason.id,
        expectedActiveSeasonUpdatedAt: initialSeason.updatedAt,
        targetDate: initialSeason.targetDate,
        targetWeight: initialSeason.targetWeight?.toString() ?? "",
      });
    }
  }

  async function completeAction(action: () => Promise<SeasonLifecycleResult>, success: string) {
    setBusy(true);
    setMessage(null);
    let result: SeasonLifecycleResult;
    try {
      result = await action();
    } catch {
      setMessage({ kind: "error", text: "保存に失敗しました。入力内容を確認し、再試行してください。" });
      return;
    } finally {
      setBusy(false);
    }
    if (!result.ok) {
      setFieldErrors(errorsToMap(result));
      setMessage({ kind: "error", text: result.error });
      setConfirming(false);
      return;
    }
    setMode(null);
    setConfirming(false);
    setEdited(false);
    setSwitchTo(undefined);
    if (onNotice) onNotice(success);
    else setMessage({ kind: "success", text: success });
    router.refresh();
  }

  function confirmStart() {
    const parsed = parseSeasonStartInput(startInput, today);
    if (!parsed.ok) {
      setFieldErrors(Object.fromEntries(parsed.errors.map((error) => [error.field, error.message])));
      return;
    }
    if (earliestStart && startInput.startDate < earliestStart) {
      setFieldErrors({ startDate: `現在の期間と重なります。開始日は${earliestStart}以降にしてください。` });
      return;
    }
    if (startWeight === null) {
      setMessage({
        kind: "error",
        text: startInput.phase === "Bulk"
          ? "増量計画には開始日当日の体重が必要です。先に体重を記録してください。"
          : "開始日時点の体重記録がありません。先に体重を記録してください。",
      });
      return;
    }
    if (startBulkViolations.length > 0) {
      setFieldErrors({
        targetWeight: bulkLimitMessage(startBulkViolations),
      });
      return;
    }
    setFieldErrors({});
    setMessage(null);
    setConfirming(true);
  }

  function confirmEnd() {
    const parsed = parseSeasonEndInput(
      {
        expectedActiveSeasonId: initialSeason?.id ?? 0,
        expectedActiveSeasonUpdatedAt: initialSeason?.updatedAt ?? "",
        endDate,
      },
      today
    );
    if (!parsed.ok) {
      setFieldErrors(Object.fromEntries(parsed.errors.map((error) => [error.field, error.message])));
      return;
    }
    if (initialSeason && endDate < initialSeason.startDate) {
      setFieldErrors({ endDate: "シーズン開始日以降にしてください" });
      return;
    }
    setFieldErrors({});
    setConfirming(true);
  }

  function confirmGoal() {
    const parsed = parseSeasonGoalInput(goalInput);
    if (!parsed.ok) {
      setFieldErrors(Object.fromEntries(parsed.errors.map((error) => [error.field, error.message])));
      return;
    }
    if (goalDateError) {
      setFieldErrors({ targetDate: goalDateError });
      return;
    }
    if (goalPreview === null) {
      setMessage({ kind: "error", text: "月次計画を再計算できません。画面を再読み込みしてください。" });
      return;
    }
    if (goalBulkViolations.length > 0) {
      setFieldErrors({
        targetWeight: bulkLimitMessage(goalBulkViolations),
      });
      return;
    }
    setFieldErrors({});
    setMessage(null);
    setConfirming(true);
  }

  return (
    <section aria-label="シーズン設定" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="sr-only">シーズン設定</h3>
      {switchTo !== undefined && (
        <div role="alert" className="mt-4 rounded-xl border border-amber-300 p-4 text-sm">
          <p>別の操作に移ると編集中の変更が失われます。</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" className="min-h-11 px-2" onClick={() => setSwitchTo(undefined)}>編集を続ける</button>
            <button type="button" className="min-h-11 px-2 text-rose-600" onClick={() => changeMode(switchTo, true)}>変更を破棄</button>
          </div>
        </div>
      )}
      {logsError && (
        <SettingsReadError>体重の記録を取得できないため、開始・切り替え・終了と計画開始日の変更を一時停止しています。</SettingsReadError>
      )}
      {logsError && mode && mode !== "goal" && (
        <button type="button" className="min-h-11" onClick={() => changeMode(null)}>キャンセル</button>
      )}
      <fieldset disabled={busy || switchTo !== undefined} onChange={() => setEdited(true)} className="min-w-0">
      {readError ? (
        <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
          シーズン情報を取得できません。再読み込みしてから操作してください。
        </p>
      ) : initialSeason ? (
        <>
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[1fr_auto]">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <strong className="[overflow-wrap:anywhere]">{initialSeason.name}</strong>
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-200">
                {initialSeason.phase === "Cut" ? "減量中" : "増量中"}
              </span>
            </div>
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-3 rounded-xl bg-gradient-to-br from-blue-50 to-slate-50 p-4 sm:col-span-2 dark:from-blue-950/60 dark:to-slate-800">
              <div>
                <dt className="text-xs font-semibold">最終目標{initialSeason.phase === "Cut" ? "（コンテスト）" : ""}</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums">{initialSeason.targetWeight === null ? "未設定" : formatWeight(initialSeason.targetWeight)}</dd>
                <dd className="mt-1 text-xs text-slate-600 dark:text-slate-300">{initialSeason.targetDate}まで</dd>
              </div>
              {currentTarget && <div>
                <dt className="text-xs font-semibold">今月末の目標</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums">{formatWeight(currentTarget.targetWeight)}</dd>
                <dd className="mt-1 text-xs text-slate-600 dark:text-slate-300">{month}-{monthEnd}</dd>
              </div>}
            </dl>
            <div className="grid sm:col-start-2 sm:row-start-1">{goalButton}</div>
          </div>
          <div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500 dark:text-slate-400">シーズン開始日・開始時体重</dt><dd className="mt-1">{initialSeason.startDate} ／ {formatWeight(initialSeason.startWeight)}</dd></div>
              <div><dt className="text-xs text-slate-500 dark:text-slate-400">{initialSeason.phase === "Bulk" ? "増量計画開始日" : "計画開始日"}・基準体重</dt><dd className="mt-1">{planStartDate} ／ {formatWeight(initialSeason.monthlyPlanStartWeight)}</dd></div>
            </dl>
            {initialSeason.phase === "Bulk" && planStartDate && planStartDate > initialSeason.startDate && (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{initialSeason.startDate}から{planStartDate}の前日までは体重調整期間として増量評価から除外されます。</p>
            )}
          </div>

          {deadlineEnded && (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-700/50 dark:bg-amber-900/30 dark:text-amber-300">
              目標日を過ぎています。自動終了はしません。次のシーズン開始、終了、または目標変更を選択してください。
            </div>
          )}

          <details className="mt-4 border-t border-slate-100 pt-2 dark:border-slate-700">
            <summary className="cursor-pointer py-3 text-sm font-semibold text-blue-700 dark:text-blue-300">シーズン管理</summary>
            <div className="flex flex-wrap gap-2">
            <button type="button" disabled={logsError} onClick={() => changeMode("switch")} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800">
              次のシーズンを開始
            </button>
            <button type="button" disabled={logsError} onClick={() => changeMode("end")} className="rounded-xl border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-900/20">
              シーズンを終了
            </button>
            </div>
          </details>
        </>
      ) : (
        <div className="mt-5">
          <p className="text-sm text-slate-600 dark:text-slate-300">進行中のシーズンはありません。</p>
          {earliestStart && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              前のシーズンは{lastEndDate}までです。最短の開始日は{earliestStart}です。
              {earliestStart > today && "本日は開始できません。"}
              終了日を訂正する場合は<Link className="text-blue-600 underline dark:text-blue-400" href="/history">シーズン比較</Link>で前のシーズンを選び、「シーズン情報を編集」を開いてください。
            </p>
          )}
          <button type="button" disabled={logsError || !!(earliestStart && earliestStart > today)} onClick={() => changeMode("start")} className="mt-3 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">
            シーズンを開始
          </button>
        </div>
      )}

      {!logsError && (mode === "start" || mode === "switch") && (
        <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-700">
          <h3 className="text-sm font-semibold">{mode === "switch" ? "次のシーズン" : "新しいシーズン"}</h3>
          {!confirming ? (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <LifecycleField label="シーズン名" error={fieldErrors.name}>
                <input aria-label="新しいシーズン名" className={inputClass} value={startInput.name} onChange={(event) => setStartInput({ ...startInput, name: event.target.value })} />
              </LifecycleField>
              <LifecycleField label="フェーズ" error={fieldErrors.phase}>
                <select aria-label="新しいフェーズ" className={inputClass} value={startInput.phase} onChange={(event) => setStartInput({ ...startInput, phase: event.target.value })}>
                  <option value="Cut">Cut</option><option value="Bulk">Bulk</option>
                </select>
              </LifecycleField>
              <LifecycleField label="開始日" error={fieldErrors.startDate}>
                <input aria-label="新しい開始日" type="date" min={earliestStart ?? undefined} max={today} className={inputClass} value={startInput.startDate} onChange={(event) => { setStartInput({ ...startInput, startDate: event.target.value }); setConfirming(false); }} />
              </LifecycleField>
              <LifecycleField label="目標日" error={fieldErrors.targetDate}>
                <input aria-label="新しい目標日" type="date" className={inputClass} value={startInput.targetDate} onChange={(event) => setStartInput({ ...startInput, targetDate: event.target.value })} />
              </LifecycleField>
              <LifecycleField label="目標体重 (kg)" error={fieldErrors.targetWeight}>
                <input aria-label="新しい目標体重" type="number" min="20" max="200" step="0.1" className={inputClass} value={startInput.targetWeight} onChange={(event) => setStartInput({ ...startInput, targetWeight: event.target.value })} />
              </LifecycleField>
              <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-5">開始体重: <strong>{formatWeight(startWeight)}</strong>（{startInput.phase === "Bulk" ? "開始日当日の記録が必要です" : "開始日時点の最新記録"}）</p>
              {startBulkViolations.length > 0 && (
                <p className="text-xs text-rose-600 sm:col-span-2 lg:col-span-5">
                  {bulkLimitMessage(startBulkViolations)}
                </p>
              )}
              <div className="flex gap-2 sm:col-span-2 lg:col-span-5">
                <button type="button" onClick={confirmStart} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white">内容を確認</button>
                <button type="button" onClick={() => changeMode(null)} className="rounded-xl px-4 py-2 text-sm text-slate-500">キャンセル</button>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800">
              <p className="font-semibold">保存前の確認</p>
              <ul className="mt-2 space-y-1 text-slate-600 dark:text-slate-300">
                <li>{startInput.name} / {startInput.phase}</li>
                <li>開始日 {startInput.startDate}・開始体重 {formatWeight(startWeight)}</li>
                <li>目標日 {startInput.targetDate}・目標体重 {startInput.targetWeight} kg</li>
                {initialSeason && <li>現在のシーズンは {switchEndDate} で終了します（終了時体重 {formatWeight(endWeight)}）</li>}
              </ul>
              {reverseGoal && (
                <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
                  {startInput.phase === "Cut" ? "減量" : "増量"}の目標体重（{startInput.targetWeight} kg）が開始体重（{startWeight} kg）より{startInput.phase === "Cut" ? "高く" : "低く"}なっています。この目標で進めますか？
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void completeAction(() => startOrSwitchSeason(startInput), initialSeason ? "次のシーズンを開始しました" : "シーズンを開始しました")} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {busy ? "保存中..." : reverseGoal
                    ? initialSeason ? "このまま切り替える" : "このまま開始する"
                    : initialSeason ? "切り替えを確定" : "開始を確定"}
                </button>
                <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="rounded-xl px-4 py-2 text-sm text-slate-500">{reverseGoal ? "見直す" : "戻る"}</button>
              </div>
            </div>
          )}
        </div>
      )}

      {!logsError && mode === "end" && initialSeason && (
        <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-700">
          <h3 className="text-sm font-semibold">シーズンを終了</h3>
          {!confirming ? (
            <div className="mt-4 max-w-sm">
              <p className="mb-3 text-sm">終了日はこのシーズンに含まれます。連続して切り替える場合は「次のシーズンを開始」を選ぶと、新しい開始日の前日で終了します。</p>
              <LifecycleField label="終了日" error={fieldErrors.endDate}>
                <input aria-label="終了日" type="date" min={initialSeason.startDate} max={today} className={inputClass} value={endDate} onChange={(event) => setEndDate(event.target.value)} />
              </LifecycleField>
              <p className="mt-2 text-xs text-slate-500">終了時体重: <strong>{formatWeight(endWeight)}</strong></p>
              {endWeight === null && <p className="mt-2 text-xs text-amber-600">シーズン期間内の体重がないため、終了時体重は未記録になります。</p>}
              <div className="mt-4 flex gap-2"><button type="button" onClick={confirmEnd} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white">終了内容を確認</button><button type="button" onClick={() => changeMode(null)} className="rounded-xl px-4 py-2 text-sm text-slate-500">キャンセル</button></div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl bg-rose-50 p-4 text-sm dark:bg-rose-900/20">
              <p>終了後も記録とシーズン履歴は残ります。</p>
              <p>{initialSeason.name}を{endDate}で終了します。終了時体重は{formatWeight(endWeight)}です。</p>
              <div className="mt-4 flex gap-2"><button type="button" disabled={busy} onClick={() => void completeAction(() => endSeason({ expectedActiveSeasonId: initialSeason.id, expectedActiveSeasonUpdatedAt: initialSeason.updatedAt, endDate }), "シーズンを終了しました")} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "保存中..." : "終了を確定"}</button><button type="button" disabled={busy} onClick={() => setConfirming(false)} className="rounded-xl px-4 py-2 text-sm text-slate-500">戻る</button></div>
            </div>
          )}
        </div>
      )}

      {(mode === "goal" || mode === "planStart") && initialSeason && (
        <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-700">
          <h3 className="text-sm font-semibold">変更する項目</h3>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            シーズン開始日 {initialSeason.startDate}・開始時体重 {formatWeight(initialSeason.startWeight)}（変更不可）
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">変更する項目を選び、再計算結果を確認して保存してください。</p>
          <div className="mt-3 flex flex-wrap gap-2" aria-label="シーズン設定の変更対象">
            <button type="button" aria-pressed={mode === "goal"} onClick={() => changeMode("goal")} className="rounded-xl border border-slate-200 px-3 py-2 text-sm aria-pressed:bg-blue-50 aria-pressed:text-blue-700 dark:border-slate-600 dark:aria-pressed:bg-blue-900/30 dark:aria-pressed:text-blue-300">最終目標</button>
            {initialSeason.phase === "Bulk" && <button type="button" aria-pressed={mode === "planStart"} disabled={logsError} onClick={() => changeMode("planStart")} className="rounded-xl border border-slate-200 px-3 py-2 text-sm aria-pressed:bg-blue-50 aria-pressed:text-blue-700 dark:border-slate-600 dark:aria-pressed:bg-blue-900/30 dark:aria-pressed:text-blue-300">増量計画開始日</button>}
          </div>
          {!logsError && mode === "planStart" && (
            <SeasonPlanStartEditor
              season={initialSeason}
              weightLogs={weightLogs}
              today={today}
              busy={busy}
              onSave={(nextDate) => completeAction(() => updateSeasonPlanStart({
                expectedActiveSeasonId: initialSeason.id,
                expectedActiveSeasonUpdatedAt: initialSeason.updatedAt,
                planStartDate: nextDate,
              }), "増量計画開始日を更新しました")}
              onCancel={() => changeMode(null)}
            />
          )}
        </div>
      )}

      {mode === "goal" && initialSeason && (
        <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-700">
          <h4 className="text-sm font-semibold">最終目標を変更</h4>
          {!confirming ? (
            <>
              <div className="mt-4 grid max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
                <LifecycleField label="目標日" error={goalDateError ?? fieldErrors.targetDate}>
                  <input aria-label="変更後の目標日" type="date" min={minGoalDate ?? undefined} className={inputClass}
                    value={goalInput.targetDate} onChange={(event) => {
                      setGoalInput({ ...goalInput, targetDate: event.target.value });
                      setFieldErrors({});
                    }} />
                  <span className="text-xs text-slate-500">{minGoalDate}以降</span>
                </LifecycleField>
                <LifecycleField label="目標体重 (kg)" error={fieldErrors.targetWeight}><input aria-label="変更後の目標体重" type="number" min="20" max="200" step="0.1" className={inputClass} value={goalInput.targetWeight} onChange={(event) => setGoalInput({ ...goalInput, targetWeight: event.target.value })} /></LifecycleField>
              </div>
              {goalBulkViolations.length > 0 && (
                <p className="mt-3 text-xs text-rose-600">
                  {bulkLimitMessage(goalBulkViolations)}
                </p>
              )}
              <div className="mt-4 flex gap-2"><button type="button" disabled={busy} onClick={confirmGoal} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">変更内容を確認</button><button type="button" onClick={() => changeMode(null)} className="rounded-xl px-4 py-2 text-sm text-slate-500">キャンセル</button></div>
            </>
          ) : (
            <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800">
              <p className="font-semibold">変更内容の確認</p>
              <p className="mt-3">目標日　{initialSeason.targetDate} → {goalInput.targetDate}</p>
              <p>目標体重　{formatWeight(initialSeason.targetWeight)} → {formatWeight(Number(goalInput.targetWeight))}</p>
              {goalPreview ? (
                <SeasonPlanReview season={initialSeason} preview={goalPreview} />
              ) : (
                <p className="mt-2 text-rose-600">月次計画を再計算できません。入力内容を確認してください。</p>
              )}
              <div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={busy || goalPreview === null} onClick={() => void completeAction(() => updateSeasonGoal(goalInput), "目標を更新しました")} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "保存中..." : "目標変更を確定"}</button><button type="button" disabled={busy} onClick={() => setConfirming(false)} className="rounded-xl px-4 py-2 text-sm text-slate-500">戻る</button></div>
            </div>
          )}
        </div>
      )}

      </fieldset>

      {message && <p role="status" className={`mt-4 text-sm ${message.kind === "error" ? "text-rose-600" : "text-emerald-600"}`}>{message.text}</p>}
    </section>
  );
}

function LifecycleField({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
      <span className="mb-1.5 block">{label}</span>
      {children}
      {error && <span className="mt-1 block font-normal text-rose-500">{error}</span>}
    </label>
  );
}
