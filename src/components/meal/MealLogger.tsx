"use client";

import type { MealGoals } from "@/lib/utils/mealBalance";

import { useState, useMemo, useRef, useEffect, useImperativeHandle, type Ref } from "react";
import { Loader2, PenLine, X, Undo2, ChevronDown, Plus } from "lucide-react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Toast } from "@/components/ui/Toast";
import { mealBalance } from "@/lib/utils/mealBalance";
import { MealBalancePanel } from "./MealBalancePanel";
import { afterMeal, MealPreview, type MealMode } from "./MealPreview";
import { saveDailyLog, type SaveDailyLogInput } from "@/app/actions/saveDailyLog";
import { FoodPicker } from "./FoodPicker";
import { emptyTempFood, TempFoodForm } from "./TempFoodForm";
import { Cart, addRecipeToCart, calcCartTotals, isValidRecipeCartItem, validGrams } from "./Cart";
import type { CartItem, TempFoodItem } from "./Cart";
import type { Recipe } from "@/lib/recipes";
import type { FoodMaster, DailyLog } from "@/lib/supabase/types";
import { toJstDateStr } from "@/lib/utils/date";
import {
  type DayTag,
  DAY_TAGS,
  DAY_TAG_LABELS,
  DAY_TAG_ACTIVE_COLORS,
  emptyTagState,
} from "@/lib/utils/dayTags";
import {
  TRAINING_TYPE_INPUT_ORDER,
  TRAINING_TYPE_LABELS,
  WORK_MODES,
  WORK_MODE_LABELS,
  type TrainingType,
  type WorkMode,
} from "@/lib/utils/trainingType";
import { useDailyLogByDate, useDailyLogs } from "@/lib/hooks/useDailyLogs";
import { dailyLogNumberError } from "@/lib/schemas/dailyLogNumbers";
import { parseStrictNumber } from "@/lib/utils/parseNumber";
import { getNutritionState, isRecordedCalories, nutritionStateLabels } from "@/lib/utils/nutritionRecord";

type SaveNotice = { type: "success" | "error"; message: string };

function todayStr() {
  return toJstDateStr();
}

/** hasContent 判定のための純粋関数（テスト容易性のために抽出） */
export interface HasContentInput {
  weight: string | null;          // null = 明示的クリア予定
  weightTouched: boolean;         // ユーザーが weight を操作したか（hydrate のみでは false）
  cartItems: CartItem[];
  clearingNutrition: boolean;     // 食事合計の消去を明示的に選んだ場合のみ
  note: string | null;            // null = 明示的クリア予定
  noteTouched: boolean;           // ユーザーが note を操作したか
  touchedTags: Set<DayTag>;
  hadBowelMovementTouched: boolean; // ボタンを一度でも操作したか
  trainingTypeTouched: boolean;
  workModeTouched: boolean;
}

export function computeHasContent(input: HasContentInput): boolean {
  return (
    // touched フラグで「ユーザーが操作した」ことを判定する。
    // hydrate のみの場合は touched=false のため hasContent=false になり、
    // 保存ボタンが有効にならず、不要な更新も送信されない。
    input.weightTouched ||
    input.cartItems.length > 0 ||
    input.clearingNutrition ||
    input.noteTouched ||
    input.touchedTags.size > 0 ||
    input.hadBowelMovementTouched || // touched なら null 送信も含め有効化
    input.trainingTypeTouched ||
    input.workModeTouched
  );
}

/**
 * daily_logs 側に保存すべき変更があるかを判定する。
 */
export function computeHasDailyLogChanges(input: HasContentInput): boolean {
  return (
    input.weightTouched ||
    input.cartItems.length > 0 ||
    input.clearingNutrition ||
    input.noteTouched ||
    input.touchedTags.size > 0 ||
    input.hadBowelMovementTouched ||
    input.trainingTypeTouched ||
    input.workModeTouched
  );
}

export function hasDailyLogForDate(
  logs: Pick<DailyLog, "log_date">[] | undefined,
  hydratedLog: Pick<DailyLog, "log_date"> | null,
  fetchedLog: Pick<DailyLog, "log_date"> | null | undefined,
  isFetchingByDate: boolean,
  date: string
): boolean | null {
  if (hydratedLog?.log_date === date) return true;
  if (logs?.some((log) => log.log_date === date)) return true;
  if (fetchedLog?.log_date === date) return true;
  if (logs === undefined || isFetchingByDate) return null;
  return false;
}

function nutritionSummary(log: Pick<DailyLog, "calories" | "protein" | "fat" | "carbs">) {
  return [
    log.calories != null && `${log.calories.toLocaleString("ja-JP")} kcal`,
    log.protein != null && `P ${log.protein}g`,
    log.fat != null && `F ${log.fat}g`,
    log.carbs != null && `C ${log.carbs}g`,
  ].filter(Boolean).join(" / ");
}

/**
 * MealLogger の note 入力状態を saveDailyLog の 3 状態へ変換する。
 *
 * undefined — 未操作なので既存値を保持
 * null      — ユーザーが空にした、または削除予定にしたので明示クリア
 * string    — 入力値で上書き
 */
export function buildNoteSaveValue(
  note: string | null,
  noteTouched: boolean
): string | null | undefined {
  if (!noteTouched) return undefined;
  if (note === null || note === "") return null;
  return note;
}

export interface MealLoggerHandle {
  hasUnsavedChanges: boolean;
}

interface MealLoggerProps {
  foodEntry?: boolean;
  initialDate?: string;
  legacyNutrition?: boolean;
  goals?: MealGoals | null;
  ref?: Ref<MealLoggerHandle>;
  sidebar?: boolean; // サイドバーモード: 常時展開・縦レイアウト
  /** サイドバーモード時のみ有効。false にすると内部ヘッダー行を非表示にする */
  showHeader?: boolean;
  /**
   * 保存成功時に呼び出されるコールバック。
   * modal / bottom sheet コンテナが setOpen(false) を渡すことで
   * 保存成功後に自動クローズする。
   * 省略時は従来通り（フォームリセットのみ・閉じない）。
   */
  onSaveSuccess?: () => void;
}

export function MealLogger({ ref, legacyNutrition, goals, initialDate, foodEntry = false, sidebar = false, showHeader = true, onSaveSuccess }: MealLoggerProps) {
  const { data: logs, error: logsError, isValidating: checkingLogs, mutate: mutateLogs, invalidateDate } = useDailyLogs();

  // ── 既存フィールド ──
  const [date, setDate] = useState(() => initialDate ?? todayStr());
  // 空文字は日付のクリア、null は確認待ちなし。
  const [pendingDate, setPendingDate] = useState<string | null>(null);
  // string | null: "" = 未入力, "70.5" = 入力値, null = 明示的クリア予定（null 送信）
  const [weightInput, setWeight] = useState<string | null>("");
  // weightTouched=true → ユーザーが weight を操作した（hydrate のみでは false）
  const [weightTouched, setWeightTouched] = useState(false);
  const [noteInput, setNote] = useState<string | null>("");
  const [noteTouched, setNoteTouched] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [tempDraft, setTempDraft] = useState(emptyTempFood);
  const hasTempDraft = Object.values(tempDraft).some(value => value.trim() !== "");
  const [mealMode, setMealMode] = useState<MealMode>("append");
  const [conflict, setConflict] = useState(false);
  const [retry, setRetry] = useState<{ input: SaveDailyLogInput; version: number } | null>(null);
  const savingNow = useRef(false);
  const dateVersion = useRef(0);
  const [confirmChoice, setConfirmChoice] = useState<boolean | null>(null);
  const [clearingNutrition, setClearingNutrition] = useState(false);
  const [tagInputs, setTags] = useState<ReturnType<typeof emptyTagState>>(emptyTagState);
  // 明示的にトグルされたタグのみ追跡する（未操作タグは undefined として送り既存値を保持）
  const [touchedTags, setTouchedTags] = useState<Set<DayTag>>(new Set());
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<SaveNotice | null>(null);
  const editVersion = useRef(0);

  // 日付を往復した場合や同じ日を再編集した場合も、前の保存とは区別する。
  function markEdited() {
    editVersion.current++;
    setNotice(null);
  }

  useEffect(() => {
    if (!notice) return;
    const success = notice.type === "success";
    const hide = setTimeout(() => setNotice(null), success ? 2000 : 5000);
    const close = success && !hasTempDraft && onSaveSuccess ? setTimeout(onSaveSuccess, 800) : undefined;
    return () => {
      clearTimeout(hide);
      clearTimeout(close);
    };
  }, [notice, hasTempDraft, onSaveSuccess]);

  // had_bowel_movement: null=未記録（未選択）, true=便通あり, false=便通なし
  // hadBowelMovementTouched=true のとき: null→null 送信（明示クリア=未記録），true/false→値送信
  // hadBowelMovementTouched=false のとき: undefined 送信（既存値を保持）
  const [bowelInput, setHadBowelMovement] = useState<boolean | null>(null);
  const [hadBowelMovementTouched, setHadBowelMovementTouched] = useState(false);
  // training_type: null=未選択, Touched=true で null 送信(明示クリア)も可
  const [trainingInput, setTrainingType] = useState<TrainingType | null>(null);
  const [trainingTypeTouched, setTrainingTypeTouched] = useState(false);
  // work_mode: 同上
  const [workInput, setWorkMode] = useState<WorkMode | null>(null);
  const [workModeTouched, setWorkModeTouched] = useState(false);

  // 食品を追加セクションの開閉状態（初期: 非表示）
  const [foodPickerOpen, setFoodPickerOpen] = useState(foodEntry);

  const cachedDailyLog = useMemo(
    () => logs?.find((l) => l.log_date === date) ?? null,
    [logs, date]
  );
  const shouldFetchDailyLogByDate = !!date && logs !== undefined && !logsError && !cachedDailyLog;
  const {
    data: fetchedDailyLog,
    error: dateError,
    isValidating: checkingDate,
    mutate: retryDate,
  } = useDailyLogByDate(date, shouldFetchDailyLogByDate);

  // 一覧にない日は日付指定の応答が null になるまで未登録と判定しない。
  const hydratedLog = cachedDailyLog ?? (shouldFetchDailyLogByDate && fetchedDailyLog?.log_date === date ? fetchedDailyLog : null);
  const readFailed = !!logsError || (shouldFetchDailyLogByDate && !!dateError);
  const checking = checkingLogs || (shouldFetchDailyLogByDate && checkingDate);
  const logReady = !!date && !readFailed && !checking && (
    !!hydratedLog || (shouldFetchDailyLogByDate && fetchedDailyLog === null)
  );

  // 取得結果と入力値を分け、応答が遅れても操作済みの欄だけは入力を優先する。
  const weight = weightTouched ? weightInput : String(hydratedLog?.weight ?? "");
  const weightValue = !weightTouched ? undefined : weight === null ? null : parseStrictNumber(weight) ?? NaN;
  const weightError = dailyLogNumberError({ weight: weightValue });
  const newDate = logReady && !hydratedLog;
  const today = todayStr();
  const future = date > today;
  const weightRequired = newDate && !future;
  const needsWeight = weightRequired && (weightValue == null || !!weightError);
  const needsPlannedMeal = newDate && future && cartItems.length === 0;
  function focusWeight() {
    if (weight === null) {
      markEdited();
      setWeight("");
      setWeightTouched(false);
    }
    requestAnimationFrame(() => document.getElementById("meal-log-weight")?.focus());
  }
  const note = noteTouched ? noteInput : hydratedLog?.note ?? "";
  const hadBowelMovement = hadBowelMovementTouched ? bowelInput : hydratedLog?.had_bowel_movement ?? null;
  const trainingType = trainingTypeTouched ? trainingInput : hydratedLog?.training_type ?? null;
  const workMode = workModeTouched ? workInput : hydratedLog?.work_mode ?? null;
  const tags = { ...tagInputs };
  for (const tag of DAY_TAGS) {
    if (!touchedTags.has(tag)) tags[tag] = hydratedLog?.[tag] ?? false;
  }

  const supportsStatus = !legacyNutrition && (!hydratedLog || "nutrition_status" in hydratedLog);
  const savedState = getNutritionState(hydratedLog, today);
  const wasConfirmed = savedState === "confirmed";
  const hasCart = cartItems.length > 0;
  const confirmed = !future && (confirmChoice ?? (!hasCart && wasConfirmed));
  const statusChanged = supportsStatus && !clearingNutrition && !hasCart && savedState !== "missing" &&
    confirmChoice !== null && confirmed !== wasConfirmed;

  // 保存可否とは分け、入力途中やエラー時も保護する。初期値に戻した変更は除く。
  const hasUnsavedChanges =
    !!retry || hasTempDraft || statusChanged || clearingNutrition || cartItems.length > 0 ||
    (weightTouched && weightValue !== (hydratedLog?.weight ?? null)) ||
    (noteTouched && (note ?? "") !== (hydratedLog?.note ?? "")) ||
    (hadBowelMovementTouched && hadBowelMovement !== (hydratedLog?.had_bowel_movement ?? null)) ||
    (trainingTypeTouched && trainingType !== (hydratedLog?.training_type ?? null)) ||
    (workModeTouched && workMode !== (hydratedLog?.work_mode ?? null)) ||
    DAY_TAGS.some(tag => touchedTags.has(tag) && tags[tag] !== (hydratedLog?.[tag] ?? false));

  // シートから手動で閉じる瞬間にも、日付変更と同じ判定を参照する。
  useImperativeHandle(ref, () => ({ hasUnsavedChanges }), [hasUnsavedChanges]);

  function resetEdits() {
    setPendingDate(null);
    setWeightTouched(false);
    setNoteTouched(false);
    setHadBowelMovementTouched(false);
    setTrainingTypeTouched(false);
    setWorkModeTouched(false);
    setTouchedTags(new Set());
    setConfirmChoice(null);
    setCartItems([]);
    setMealMode("append");
    setConflict(false);
    setRetry(null);
    setClearingNutrition(false);
  }

  function handleDateChange(newDate: string) {
    if (newDate === date) return;
    if (hasUnsavedChanges) {
      setPendingDate(newDate);
      return;
    }
    changeDate(newDate);
  }

  function changeDate(newDate: string) {
    markEdited();
    dateVersion.current++;
    setDate(newDate);
    setTempDraft(emptyTempFood);
    resetEdits();
  }

  function toggleTag(tag: DayTag) {
    markEdited();
    setTags((prev) => ({ ...prev, [tag]: !tags[tag] }));
    setTouchedTags((prev) => new Set([...prev, tag]));
  }

  function selectTrainingType(type: TrainingType) {
    markEdited();
    setTrainingTypeTouched(true);
    setTrainingType(trainingType === type ? null : type);
  }

  function selectWorkMode(mode: WorkMode) {
    markEdited();
    setWorkModeTouched(true);
    setWorkMode(workMode === mode ? null : mode);
  }

  function addFood(food: FoodMaster) {
    markEdited();
    if (!hasCart) setConfirmChoice(null);
    setClearingNutrition(false);
    setCartItems((prev) => {
      const existing = prev.findIndex(
        (item) => item.kind === "regular" && item.food.name === food.name
      );
      if (existing >= 0) {
        return prev.map((item, i) => {
          if (i === existing && item.kind === "regular") {
            return { ...item, gramsInput: undefined, grams: item.grams + 100 };
          }
          return item;
        });
      }
      return [...prev, { kind: "regular" as const, food, grams: 100 }];
    });
  }

  function addFromMenu(items: CartItem[]) {
    markEdited();
    if (!hasCart) setConfirmChoice(null);
    setClearingNutrition(false);
    setCartItems((prev) => {
      const next = [...prev];
      for (const item of items) {
        if (item.kind !== "regular") continue;
        const existing = next.findIndex(
          (c) => c.kind === "regular" && c.food.name === item.food.name
        );
        if (existing >= 0) {
          const existingItem = next[existing]!;
          if (existingItem.kind === "regular") {
            next[existing] = { ...existingItem, gramsInput: undefined, grams: existingItem.grams + item.grams };
          }
        } else {
          next.push(item);
        }
      }
      return next;
    });
  }

  function addTempFood(food: TempFoodItem) {
    markEdited();
    setTempDraft(emptyTempFood);
    if (!hasCart) setConfirmChoice(null);
    setClearingNutrition(false);
    setCartItems((prev) => [...prev, { kind: "temp" as const, food }]);
  }

  function addRecipe(recipe: Recipe) {
    markEdited();
    if (!hasCart) setConfirmChoice(null);
    setClearingNutrition(false);
    setCartItems((prev) => addRecipeToCart(prev, recipe));
  }

  function changeCart(items: CartItem[]) {
    markEdited();
    if (!items.length) {
      // 取り消し後に再び追加する際は、安全な初期選択に戻す。
      setConfirmChoice(null);
      setMealMode("append");
      setConflict(false);
    }
    setCartItems(items);
  }

  const hasInvalidRecipeAmount = cartItems.some((item) => item.kind === "recipe" && !isValidRecipeCartItem(item));

  const totals = calcCartTotals(cartItems);
  const recordedNutrition = hydratedLog && isRecordedCalories(hydratedLog.calories) ? nutritionSummary(hydratedLog) : "";
  const changingNutrition = !!recordedNutrition && (hasCart || clearingNutrition);
  const invalidTotal = hasCart && !isRecordedCalories(totals.calories);
  // 新規行の初期版は null。版のない旧DBでのみ従来の保存方法を使う。
  const canCreateOnce = newDate && supportsStatus && (!logs?.[0] || "nutrition_revision" in logs[0]);
  const revision = canCreateOnce ? null : hydratedLog?.nutrition_revision;
  const saved = recordedNutrition ? hydratedLog : null;
  const canAppend = !!saved && !!revision;
  const mode = canAppend ? mealMode : "replace";
  const after = afterMeal(saved, totals, mode);
  const invalidGrams = cartItems.some(item => item.kind === "regular" && !validGrams(item));
  const invalidCart = hasInvalidRecipeAmount || invalidGrams || invalidTotal ||
    (hasCart && (!!dailyLogNumberError(totals) || !!dailyLogNumberError(after)));
  const mealLocked = !!retry || saving;
  const hasContent = statusChanged || computeHasContent({
    weight, weightTouched, cartItems, clearingNutrition, note, noteTouched, touchedTags,
    hadBowelMovementTouched, trainingTypeTouched, workModeTouched,
  });
  const saveDisabled = !logReady || saving || conflict ||
    (!retry && (needsPlannedMeal || needsWeight || !!weightError || invalidCart || !hasContent));

  function planNutritionClear(clear: boolean) {
    markEdited();
    setClearingNutrition(clear);
  }

  async function handleSave() {
    if (savingNow.current || saveDisabled) return;
    savingNow.current = true;
    const version = retry?.version ?? editVersion.current;
    const day = dateVersion.current;
    let submitted = retry?.input;
    let applied = false;
    let replayed = false;
    setSaving(true);
    setNotice(null);

    try {
      const hasDailyLogChanges = statusChanged || computeHasDailyLogChanges({
        weight, weightTouched, cartItems, clearingNutrition,
        note, noteTouched, touchedTags,
        hadBowelMovementTouched, trainingTypeTouched, workModeTouched,
      });

      if (hasDailyLogChanges || retry) {
        // 明示的にトグルされたタグのみペイロードに含める
        const tagPayload: Partial<Record<DayTag, boolean>> = {};
        for (const tag of touchedTags) {
          tagPayload[tag] = tags[tag as keyof typeof tags] ?? false;
        }

        const operation = clearingNutrition ? "clear" : hasCart ? mode : statusChanged ? "status" : null;
        submitted ??= {
          ...(revision !== undefined && operation ? { nutritionOperation: {
            mode: operation, requestId: crypto.randomUUID(), expectedRevision: revision,
          } } : {}),
          log_date: date,
          ...(supportsStatus && (hasCart || statusChanged)
            ? { nutrition_status: confirmed ? "confirmed" as const : "draft" as const } : {}),
          // touched=true かつユーザーが操作した場合のみ送信。
          // touched=false (hydrate のみ) は undefined → 既存値を保持。
          weight: weightValue,
          // 取り消しは既存値を維持し、明示的な消去のときだけ null を送る。
          calories: hasCart ? totals.calories : (clearingNutrition ? null : undefined),
          protein:  hasCart ? totals.protein  : (clearingNutrition ? null : undefined),
          fat:      hasCart ? totals.fat      : (clearingNutrition ? null : undefined),
          carbs:    hasCart ? totals.carbs    : (clearingNutrition ? null : undefined),
          note:     buildNoteSaveValue(note, noteTouched),
          ...tagPayload,
          // ルール: touched=true → hadBowelMovement の値をそのまま送信
          //           null  = 明示クリア（未記録に戻す）
          //           true  = 便通あり
          //           false = 便通なし
          //         touched=false → undefined（既存値を保持）
          had_bowel_movement: hadBowelMovementTouched ? hadBowelMovement : undefined,
          training_type:      trainingTypeTouched ? trainingType : undefined,
          work_mode:          workModeTouched     ? workMode     : undefined,
        };
        const result = await saveDailyLog(submitted);
        if (!result.ok) {
          if (day !== dateVersion.current) return;
          if (result.reason === "conflict") {
            setRetry(null);
            setConflict(true);
            await Promise.allSettled([mutateLogs(), invalidateDate(date)]);
          } else if (result.reason === "unknown" && submitted.nutritionOperation) {
            setRetry({ input: submitted, version });
          } else if (version === editVersion.current || retry) {
            setNotice({ type: "error", message: result.message || "保存に失敗しました" });
          }
          return;
        }
        applied = true;
        replayed = !!result.alreadyApplied;
      }

      const refreshing = Promise.allSettled([mutateLogs(), invalidateDate(date)]);
      if (submitted?.nutritionOperation) await refreshing;
      if (day !== dateVersion.current) return;
      setRetry(null);
      if (version !== editVersion.current) {
        // 送信中も体重やメモは編集可能。反映済みの今回分だけを外し、次の保存で再加算しない。
        if (submitted?.nutritionOperation) {
          setCartItems([]);
          setConfirmChoice(null);
          setClearingNutrition(false);
          setMealMode("append");
        }
        return;
      }
      resetEdits();
      setNotice({ type: "success", message: replayed ? "保存済みの内容を確認しました" : "保存しました" });
    } catch (e) {
      if (day !== dateVersion.current) return;
      if (submitted?.nutritionOperation && !applied) {
        setRetry({ input: submitted, version });
      } else if (version === editVersion.current) {
        console.error("[MealLogger] unexpected error:", e);
        setNotice({ type: "error", message: "予期しないエラーが発生しました" });
      }
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  }

  const inputCls =
    "w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-800 dark:focus:border-blue-500 dark:focus:ring-blue-900/40";
  // date/time input 専用: iOS Chrome/Safari の type="date"/"time" は native widget の最小幅が
  // CSS width:100% を上書きする。appearance-none で native スタイルをリセットし
  // CSS が幅を完全制御できるようにする（ピッカー機能自体は維持される）
  const dateTimeInputCls = `${inputCls} block max-w-full box-border appearance-none`;
  // 明示的クリア状態（null）のときの入力欄スタイル（pr-8 不要 — オーバーレイボタンは外に出す）
  const inputClearedCls =
    "w-full rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-400 placeholder:text-rose-300 outline-none opacity-75 cursor-default dark:border-rose-700/50 dark:bg-rose-900/20 dark:text-rose-400 dark:placeholder:text-rose-700/70";

  const chipCls = (active: boolean) =>
    `rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
      active
        ? "border-blue-400 bg-blue-600 text-white"
        : "border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:bg-slate-600"
    }`;

  const projected = goals && logReady && hasCart && !invalidCart ? mealBalance(goals, after).calories : null;
  const scrollToFood = () => {
    if (!foodPickerOpen) requestAnimationFrame(() => {
      const picker = document.getElementById("meal-food-picker");
      picker?.scrollIntoView?.({ block: "nearest" });
      picker?.querySelector("input")?.focus();
    });
    setFoodPickerOpen(!foodPickerOpen);
  };

  const fields = (
    <div className="flex min-w-0 flex-col gap-3 px-4 py-3 sm:px-5">
      <div className="grid min-w-0 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3">
        <div className="min-w-0">
          <label htmlFor="meal-log-date" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">日付</label>
          <input id="meal-log-date" type="date" value={date} onChange={(e) => handleDateChange(e.target.value)} className={dateTimeInputCls} style={{ width: "100%", minWidth: "0" }} />
          {date && (readFailed ? (
            <div role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
              記録を取得できませんでした。
              <button type="button" className="ml-1 underline" disabled={checking}
                onClick={() => void (logsError ? mutateLogs() : retryDate())}>
                再取得
              </button>
            </div>
          ) : !logReady ? (
            <p role="status" className="mt-1 text-xs text-slate-500">記録を確認中…</p>
          ) : hydratedLog ? (
            <p className="sr-only">既存ログあり — 差分のみ編集できます</p>
          ) : (
            <p className="mr-1 mt-1 inline-block text-xs text-slate-500">新規入力</p>
          ))}
          {logReady && supportsStatus && (
            <span className={`mt-1 inline-block rounded-full px-2 py-1 text-xs font-medium ${wasConfirmed
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-200"
              : "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200"}`}>
              食事　{nutritionStateLabels[savedState]}
            </span>
          )}
          {/* 日付が入力済みのときにクリアボタンを表示 */}
          {date !== "" && (
            <button
              type="button"
              onClick={() => handleDateChange("")}
              className="ml-1 min-h-8 text-[11px] text-slate-500 underline hover:text-rose-500 dark:text-slate-400"
            >
              日付をクリア
            </button>
          )}
        </div>
        <div>
          <label htmlFor="meal-log-weight" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">体重 (kg)</label>
          <div className="relative">
            {weight === null ? (
              <input type="number" disabled placeholder="削除予定" className={inputClearedCls} />
            ) : (
              <input id="meal-log-weight" type="number" inputMode="decimal" step="0.1" min="0" max="300" placeholder="70.5"
                disabled={future} required={weightRequired} aria-invalid={!!weightError}
                aria-describedby={weightError ? "meal-log-weight-error" : future ? "meal-future-weight" : weightRequired ? "meal-weight-required" : undefined} value={weight}
                onChange={(e) => { markEdited(); setWeight(e.target.value); setWeightTouched(true); }}
                className={`${inputCls} ${weight !== "" ? "pr-8" : ""}`} />
            )}
            {!future && weight !== "" && weight !== null && (
              <button type="button"
                onClick={() => { markEdited(); setWeight(null); setWeightTouched(true); }}
                aria-label="体重を削除予定にする"
                title="保存時にこの値を削除する"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-300 hover:text-rose-400 transition-colors">
                <X size={15} />
              </button>
            )}
          </div>
          {future && (
            <p id="meal-future-weight" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {hydratedLog?.weight != null ? "登録済みの体重は変更しません。当日に実測値を確認してください。" : "体重は当日から入力できます。"}
            </p>
          )}
          {weightRequired && (
            <p id="meal-weight-required" className="mt-1 text-xs text-blue-700 dark:text-blue-300">
              新しい日付の登録には体重が必要です。
            </p>
          )}
          {weightError && (
            <p id="meal-log-weight-error" role="alert" className="mt-1 text-xs text-rose-500">
              {weightError}。
              <button type="button" className="ml-1 underline" onClick={() => { markEdited(); setWeightTouched(false); }}>
                元に戻す
              </button>
            </p>
          )}
          {weight === null && (
            <p className="mt-1 flex items-center gap-1 text-xs text-rose-500">
              <Undo2 size={11} className="shrink-0" />
              <span>
                {hydratedLog?.weight !== null && hydratedLog?.weight !== undefined
                  ? `保存すると体重 (${hydratedLog.weight} kg) を削除します。`
                  : "保存時に体重を空欄で送信します。"}
              </span>
              <button
                type="button"
                onClick={() => {
                  markEdited();
                  setWeightTouched(false);
                }}
                className="underline font-medium"
              >
                元に戻す
              </button>
            </p>
          )}
        </div>
      </div>

      {logReady && canAppend && !clearingNutrition && (
        <div role="group" aria-label="食事の保存方法" className="flex rounded-xl bg-slate-100 p-1 text-sm dark:bg-slate-800">
          {(["append", "replace"] as const).map(value => (
            <button key={value} type="button" disabled={mealLocked} aria-pressed={mode === value}
              className={`min-h-11 flex-1 rounded-lg px-1 text-xs font-semibold ${mode === value
                ? "bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-blue-200"
                : "text-slate-600 dark:text-slate-300"}`}
              onClick={() => { markEdited(); setMealMode(value); }}>
              {value === "append" ? "この日に追記" : "一日分を置換"}
            </button>
          ))}
        </div>
      )}
      {logReady && recordedNutrition && !hasCart && (
        <div className="grid gap-x-2 rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 sm:grid-cols-[1fr_auto] dark:bg-slate-800 dark:text-slate-300">
          <span className="font-semibold">記録済みマクロ:</span>
          <p>{recordedNutrition}</p>
          <p>{clearingNutrition ? "消去予定です。保存するまでは元に戻せます。" : mode === "append" ? "今回の食事をこの合計に加えます。" : "食品をカートに入れて保存すると、この日の食事合計が置き換わります。"}</p>
          <button type="button" className="min-h-9 justify-self-start font-medium text-slate-600 underline sm:col-start-2 sm:row-span-3 sm:row-start-1 dark:text-slate-300" disabled={mealLocked} onClick={() => planNutritionClear(!clearingNutrition)}>
            {clearingNutrition ? "食事合計を元に戻す" : "食事合計を消去する"}
          </button>
        </div>
      )}

      {/* 食品を追加（開閉式） */}
      <fieldset disabled={mealLocked} className="flex min-w-0 flex-col gap-2">
        <button
          type="button"
          onClick={scrollToFood} aria-expanded={foodPickerOpen} aria-controls={foodPickerOpen ? "meal-food-picker" : undefined}
          className="flex min-h-11 w-full items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-700/60"
        >
          <span className="flex items-center gap-1.5 text-sm font-semibold text-blue-700 dark:text-blue-200">
            <Plus size={13} />
            食品を追加
            {cartItems.length > 0 && !foodPickerOpen && (
              <span className="ml-1 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-blue-900/40 dark:text-blue-400">
                {cartItems.length}品
              </span>
            )}
          </span>
          <ChevronDown
            size={15}
            className={`text-slate-400 transition-transform duration-200 dark:text-slate-500 ${foodPickerOpen ? "rotate-180" : ""}`}
          />
        </button>

        {foodPickerOpen && (
          <div id="meal-food-picker" className="flex min-w-0 flex-col gap-3">
            <FoodPicker
              cartItems={cartItems}
              onAdd={addFood} onAddSet={addFromMenu} onAddRecipe={addRecipe}
              tempForm={
                <TempFoodForm key={date} form={tempDraft}
                  onChange={draft => { markEdited(); setTempDraft(draft); }}
                  onAdd={addTempFood} />
              }
            />
            {cartItems.length > 0 && (
              <div>
                <p className="mb-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">今回の食事 <span className="text-xs text-slate-500">{cartItems.length}品</span></p>
                <Cart items={cartItems} onChange={changeCart} />
              </div>
            )}
          </div>
        )}

        {/* カート（閉じているときも品数があれば表示） */}
        {!foodPickerOpen && cartItems.length > 0 && (
          <div>
            <p className="mb-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">今回の食事 <span className="text-xs text-slate-500">{cartItems.length}品</span></p>
            <Cart items={cartItems} onChange={changeCart} />
          </div>
        )}
      </fieldset>

      {invalidCart && !hasInvalidRecipeAmount && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {invalidTotal ? "合計が0 kcalです。" : invalidGrams ? "食品は0gより多く9,999g以下で入力してください。" : "合計が上限を超えます。"}数量を修正するか、品目をカートから外してください。
        </p>
      )}

      {logReady && !retry && hasCart && !invalidCart && (canAppend || !saved) && (
        <MealPreview saved={saved} current={totals} after={after} mode={mode} />
      )}

      {logReady && changingNutrition && (clearingNutrition || !canAppend) && (
        <div id="meal-preview" role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700/40 dark:bg-amber-900/20 dark:text-amber-300">
          <p className="font-semibold">{clearingNutrition ? "この日の食事合計を消去します。" : "この日の食事合計をカートの合計で置き換えます。"}</p>
          <p>保存済み　{recordedNutrition}</p>
          <p>保存後　{invalidCart ? "数量を確認してください" : clearingNutrition ? "未記録" : nutritionSummary(totals)}</p>
        </div>
      )}

      {goals !== undefined && logReady && !invalidCart && !retry && (
        <MealBalancePanel goals={goals} date={date} preview={hasCart || clearingNutrition}
          meal={clearingNutrition ? null : hasCart ? after : saved} clearing={clearingNutrition} />
      )}

      <div className="grid min-w-0 gap-3 border-t border-slate-100 pt-3 dark:border-slate-700">
        <div>
          <label htmlFor="meal-log-note" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">メモ</label>
          <div className="relative">
            {note === null ? (
              <input type="text" disabled placeholder="削除予定" className={inputClearedCls} />
            ) : (
              <input id="meal-log-note" type="text" placeholder="任意" value={note}
                onChange={(e) => { markEdited(); setNote(e.target.value); setNoteTouched(true); }}
                className={`${inputCls} ${note !== "" ? "pr-8" : ""}`} />
            )}
            {note !== "" && note !== null && (
              <button type="button"
                onClick={() => { markEdited(); setNote(null); setNoteTouched(true); }}
                aria-label="メモを削除予定にする"
                title="保存時にこの値を削除する"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-300 hover:text-rose-400 transition-colors">
                <X size={15} />
              </button>
            )}
          </div>
          {note === null && (
            <p className="mt-1 flex items-center gap-1 text-xs text-rose-500">
              <Undo2 size={11} className="shrink-0" />
              <span>
                {hydratedLog?.note
                  ? "保存するとメモを削除します。"
                  : "保存時にメモを空欄で送信します。"}
              </span>
              <button
                type="button"
                onClick={() => {
                  markEdited();
                  setNoteTouched(false);
                }}
                className="underline font-medium"
              >
                元に戻す
              </button>
            </p>
          )}
        </div>
      </div>

      {/* 特殊日タグ (is_cheat_day / is_refeed_day / is_eating_out / is_travel_day) */}
      <div className="min-w-0">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">特殊日</p>
        <div className="grid grid-cols-3 gap-2">
          {DAY_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              aria-pressed={!!tags[tag as keyof typeof tags]}
              onClick={() => toggleTag(tag)}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                tags[tag as keyof typeof tags]
                  ? DAY_TAG_ACTIVE_COLORS[tag]
                  : "border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:bg-slate-600"
              }`}
            >
              {DAY_TAG_LABELS[tag]}
            </button>
          ))}
        </div>
      </div>

      {/* コンディション */}
      <div className="min-w-0">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">コンディション</p>
        <div className={`grid gap-3 min-w-0 ${sidebar ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"}`}>
          {/* 便通 */}
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-slate-500">便通</label>
            <div className="flex gap-2">
              <button
                type="button"
                aria-pressed={hadBowelMovement === true}
                onClick={() => {
                  markEdited();
                  setHadBowelMovementTouched(true);
                  setHadBowelMovement(hadBowelMovement === true ? null : true);
                }}
                className={chipCls(hadBowelMovement === true)}
              >
                あり
              </button>
              <button
                type="button"
                aria-pressed={hadBowelMovement === false}
                onClick={() => {
                  markEdited();
                  setHadBowelMovementTouched(true);
                  setHadBowelMovement(hadBowelMovement === false ? null : false);
                }}
                className={chipCls(hadBowelMovement === false)}
              >
                なし
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* トレーニング部位 */}
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">トレーニング部位</p>
        <div className="flex flex-wrap gap-2">
          {TRAINING_TYPE_INPUT_ORDER.map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={trainingType === type}
              onClick={() => selectTrainingType(type)}
              className={chipCls(trainingType === type)}
            >
              {TRAINING_TYPE_LABELS[type]}
            </button>
          ))}
        </div>
      </div>

      {/* 仕事モード */}
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">仕事モード</p>
        <div className="flex flex-wrap gap-2">
          {WORK_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={workMode === mode}
              onClick={() => selectWorkMode(mode)}
              className={chipCls(workMode === mode)}
            >
              {WORK_MODE_LABELS[mode]}
            </button>
          ))}
        </div>
      </div>

    </div>
  );

  const saveDetails = (
    <div className="min-h-0 space-y-1 overflow-y-auto overscroll-contain">
      {logReady && hasCart && !retry && (
        invalidCart ? <p className="text-xs text-rose-600 dark:text-rose-300">数量・合計を確認してください。</p> :
        <button type="button" className="flex min-h-10 w-full flex-wrap items-center justify-between gap-x-2 rounded-lg bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200"
          onClick={() => document.getElementById("meal-preview")?.scrollIntoView({ block: "center" })}>
          <span>{mode === "append" ? "追記後" : saved ? "置換後" : "保存後"} {after.calories?.toLocaleString("ja-JP")} kcal</span>
          {projected && projected.remaining !== null && <span>{projected.text}</span>}
          <span className="underline">内訳</span>
        </button>
      )}
      {clearingNutrition && <p className="text-xs text-amber-700 dark:text-amber-300">保存時に食事合計を消去します。</p>}
      {logReady && supportsStatus && !clearingNutrition && (hasCart || recordedNutrition) && (
        future ? (
          <p className="text-xs text-slate-600 dark:text-slate-300">予定として保存します。当日以降に内容を確認して確定してください。</p>
        ) : (
          <div>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
              <input type="checkbox" className="size-5 accent-blue-600" checked={confirmed} disabled={invalidCart || mealLocked}
                onChange={(event) => { markEdited(); setConfirmChoice(event.target.checked); }} />
              この日の食事を確定
            </label>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {savedState === "legacy" && !hasCart ? "旧記録は週集計の対象です。"
                : confirmed ? "確定した一日分の合計を週平均に含めます。"
                : wasConfirmed ? "入力中に戻し、再び確定するまで週平均から外します。"
                : "一日分を確定すると週平均に反映されます。"}
            </p>
          </div>
        )
      )}

      {retry && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          保存結果が不明です。同じ内容を再送して結果を確認できます。再送しても二重に加算されません。
        </p>
      )}
      {conflict && (
        <div role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          別の操作で記録が更新されました。最新の合計と今回分を確認してください。
          {logReady && weightTouched && hydratedLog?.weight != null && hydratedLog.weight !== weightValue && (
            <p>記録済みの体重は{hydratedLog.weight} kgです。保存すると入力内容で変更します。</p>
          )}
          <button type="button" className="block min-h-11 font-semibold underline" disabled={!logReady || saving}
            onClick={() => setConflict(false)}>最新の記録を確認しました</button>
        </div>
      )}
      {needsPlannedMeal && (
        <p className="text-xs text-slate-600 dark:text-slate-300">未来日の新規登録には食事予定を追加してください。</p>
      )}
      {needsWeight && hasContent && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 rounded-xl bg-amber-50 px-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <span>新規登録のため、体重を{weightError ? "修正" : "入力"}してください。</span>
          <button type="button" className="min-h-11 font-medium underline" onClick={focusWeight}>体重欄へ移動</button>
        </div>
      )}
    </div>
  );

  const content = (
    <div className={sidebar ? "flex min-h-0 min-w-0 flex-1 flex-col" : "border-t border-slate-100"}>
      <div data-meal-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-py-4">
        {fields}
      </div>
      <div className="flex max-h-[60%] shrink-0 flex-col gap-1 border-t border-slate-200 bg-white px-4 py-2 shadow-[0_-4px_16px_rgba(15,23,42,.04)] sm:px-5 dark:border-slate-700 dark:bg-slate-900">
        {saveDetails}
        {hasTempDraft && (
          <p className="text-xs text-amber-800 dark:text-amber-200">カートに未追加の一時食品は保存されません。</p>
        )}
        {/* 保存ボタン */}
        <div className="flex shrink-0 items-center justify-end">
          <button
            onClick={handleSave}
            disabled={saveDisabled}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-blue-700 hover:shadow-md disabled:opacity-40"
          >
            {saving
              ? <><Loader2 size={14} className="animate-spin" /> 保存中...</>
              : retry ? "同じ内容で保存結果を確認"
              : logReady && mode === "append" && hasCart ? "追記して保存"
              : logReady && changingNutrition
                ? (clearingNutrition ? "食事を消去して保存" : "食事を置き換えて保存")
                : statusChanged ? (confirmed ? "確定して保存" : "入力中に戻して保存") : "保存"}
          </button>
        </div>
      </div>

      {pendingDate !== null && createPortal(
        <ConfirmDialog
          label="未保存の入力の確認"
          message={pendingDate
            ? `未保存の入力を破棄して、${pendingDate} に変更しますか？`
            : "未保存の入力を破棄して、日付をクリアしますか？"}
          cancelLabel="編集を続ける"
          confirmLabel={pendingDate ? "破棄して日付を変更" : "破棄して日付をクリア"}
          onCancel={() => setPendingDate(null)}
          onConfirm={() => changeDate(pendingDate)}
        />,
        document.body,
      )}

      {/* Toast 通知（fixed 配置・保存成功/失敗） */}
      {notice && <Toast type={notice.type} message={notice.message} visible />}
    </div>
  );

  // サイドバーモード: 折りたたみなし
  if (sidebar) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {showHeader && (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50">
              <PenLine size={15} className="text-blue-600" />
            </div>
            <span className="text-sm font-semibold text-slate-700">食事ログ</span>
          </div>
        )}
        {content}
      </div>
    );
  }

  // 通常モード（使用箇所なし・後方互換のため残す）
  return (
    <div className="rounded-2xl border border-slate-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-2.5 px-5 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50">
          <PenLine size={15} className="text-blue-600" />
        </div>
        <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">食事ログを入力</span>
      </div>
      {content}
    </div>
  );
}
