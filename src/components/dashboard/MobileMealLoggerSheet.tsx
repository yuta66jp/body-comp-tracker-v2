"use client";

import type { MealGoals } from "@/lib/utils/mealBalance";

/**
 * MobileMealLoggerSheet — 食事ログ入力シート / モーダル
 *
 * #361: モバイル専用 bottom sheet から PC/モバイル 共用コンポーネントに拡張。
 *   - モバイル (<lg): 画面下端から出現する bottom sheet（従来通り）
 *   - PC (lg+): 画面中央の centered modal overlay
 *
 * 以前は DashboardLayout の aside サイドバーが PC 側の入力 UI を担っていたが、
 * aside を廃止し、このコンポーネント一本で PC/モバイル 両方を担うように変更。
 *
 * - backdrop クリック / Esc / × ボタン で閉じる
 * - sheet open 中は body スクロールを抑制する
 * - z-50 で MobileBottomNav (z-30) より上に重なる
 */

import { LogEditorLauncher } from "./DashboardControls";
import { useState, useEffect, useCallback, useRef, useContext, useImperativeHandle } from "react";
import { PenLine, X, ChevronRight } from "lucide-react";
import { TodayMealCard, type TodayMeal } from "./TodayMealCard";
import { toJstDateStr } from "@/lib/utils/date";
import { MealLogger, type MealLoggerHandle } from "@/components/meal/MealLogger";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

interface SheetProps {
  legacyNutrition?: boolean;
  goals?: MealGoals | null;
  todayMeal?: TodayMeal;
  onStale?: () => void;
}

export function MobileMealLoggerSheet({ legacyNutrition, goals, todayMeal, onStale }: SheetProps = {}) {
  const editor = useContext(LogEditorLauncher);
  const [initialDate, setInitialDate] = useState<string>();
  const [foodEntry, setFoodEntry] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const formRef = useRef<MealLoggerHandle>(null);
  const lastFormFocus = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const openDate = useCallback((date: string, trigger: HTMLButtonElement, food = false) => {
    if (open) return;
    triggerRef.current = trigger;
    setInitialDate(date);
    setFoodEntry(food);
    setOpen(true);
  }, [open]);

  useImperativeHandle(editor, () => ({ openDate }), [openDate]);

  const closeSheet = useCallback(() => {
    lastFormFocus.current = null;
    setConfirmClose(false);
    setOpen(false);
    if (triggerRef.current?.isConnected) triggerRef.current.focus();
    else document.getElementById("home-calendar")?.focus();
  }, []);

  const requestClose = useCallback(() => {
    if (formRef.current?.hasUnsavedChanges) setConfirmClose(true);
    else closeSheet();
  }, [closeSheet]);

  useEffect(() => {
    if (!open || confirmClose) return;
    const last = lastFormFocus.current;
    if (last?.isConnected && !last.matches(":disabled")) last.focus();
    else closeButtonRef.current?.focus();
  }, [open, confirmClose]);

  // ソフトウェアキーボードで可視領域が縮んだ場合も、保存欄を画面内に残す。
  useEffect(() => {
    const viewport = window.visualViewport;
    const panel = panelRef.current;
    if (!open || !viewport || !panel) return;
    let previousHeight = viewport.height;
    function resize() {
      if (!panel || !viewport) return;
      panel.style.setProperty("--meal-height", `${viewport.height}px`);
      panel.style.setProperty("--meal-bottom", `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
      const input = document.activeElement;
      if (viewport.height < previousHeight && input instanceof HTMLInputElement && panel.contains(input)) {
        input.scrollIntoView({ block: "nearest" });
      }
      previousHeight = viewport.height;
    }
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, [open]);

  // Escape キーで閉じる / Tab フォーカスをダイアログ内に閉じ込める
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        requestClose();
        return;
      }

      if (e.key !== "Tab") return;

      const panel = panelRef.current;
      if (!panel) return;

      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          [
            "a[href]",
            "button:not([disabled])",
            "textarea:not([disabled])",
            "input:not([disabled])",
            "select:not([disabled])",
            "[tabindex]:not([tabindex='-1'])",
          ].join(",")
        )
      ).filter((element) => element.tabIndex !== -1 && !element.matches(":disabled"));

      if (focusable.length === 0) return;

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;

      if (!panel.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
        return;
      }

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, requestClose]);

  // sheet / modal open 中は body スクロールを抑制
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <>
      {todayMeal ? (
        <TodayMealCard today={todayMeal} goals={goals ?? null} onOpen={(event, food) => {
          if (todayMeal.date !== toJstDateStr()) {
            onStale?.();
            return;
          }
          openDate(todayMeal.date, event.currentTarget, food);
        }} />
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={event => openDate(toJstDateStr(), event.currentTarget)}
          className="flex w-full items-center gap-2.5 rounded-xl border border-slate-100 bg-white px-3.5 py-2.5 shadow-sm transition-all hover:bg-slate-50 hover:shadow-md dark:border-slate-700 dark:bg-slate-900 dark:shadow-none dark:hover:bg-slate-800/60 lg:max-w-xs"
        >
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-900/30">
            <PenLine size={15} className="text-blue-600 dark:text-blue-400" />
          </div>
          <span className="flex-1 text-left text-sm font-semibold text-slate-700 dark:text-slate-200">
            食事・体重を記録する
          </span>
          <ChevronRight size={14} className="flex-shrink-0 text-slate-300 dark:text-slate-600" />
        </button>
      )}

      {/* ── Backdrop ── */}
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/40"
          aria-hidden="true"
          onClick={requestClose}
        />
      )}

      {/* ── Panel ──
          モバイル: 画面下端から出現する bottom sheet
          PC (lg+): 画面中央に表示される centered modal
      */}
      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="食事・体重ログ入力"
          className={[
            // 共通
            "fixed z-50 flex min-h-0 flex-col overflow-hidden bg-white shadow-2xl dark:bg-slate-900",
            // モバイルは端末下部の安全領域を含む可視範囲に収める。
            "bottom-[var(--meal-bottom,0px)] left-0 right-0 h-[min(91dvh,var(--meal-height,100dvh))] rounded-t-2xl",
            // PC (lg+): centered modal — bottom/right をリセットして中央配置
            "lg:bottom-auto lg:right-auto",
            "lg:top-1/2 lg:left-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2",
            "lg:w-[534px] lg:h-[min(88dvh,840px)] lg:rounded-2xl",
          ].join(" ")}
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
        >
          {/* Panel ヘッダー */}
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-1.5 dark:border-slate-700">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-blue-50">
                <PenLine size={14} className="text-blue-600" />
              </div>
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">食事ログ</span>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={requestClose}
              aria-label="食事ログを閉じる"
              className="flex size-11 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
            >
              <X size={18} />
            </button>
          </div>

          <div
            className="flex min-h-0 flex-1 flex-col"
            onFocusCapture={(event) => {
              // 日付確認はポータルなので、フォーム内の実要素だけを記憶する。
              if (event.currentTarget.contains(event.target)) lastFormFocus.current = event.target;
            }}
          >
            <MealLogger initialDate={initialDate} foodEntry={foodEntry} goals={goals} legacyNutrition={legacyNutrition} ref={formRef} sidebar showHeader={false} onSaveSuccess={closeSheet} />
          </div>
        </div>
      )}
      {confirmClose && (
        <ConfirmDialog
          label="未保存の入力の確認"
          message="未保存の入力を破棄して、記録画面を閉じますか？"
          cancelLabel="編集を続ける"
          confirmLabel="破棄して閉じる"
          onCancel={() => setConfirmClose(false)}
          onConfirm={closeSheet}
        />
      )}
    </>
  );
}
