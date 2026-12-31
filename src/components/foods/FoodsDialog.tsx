"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

interface DialogProps {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  footer?: ReactNode;
  confirm?: ReactNode;
  busy?: boolean;
}

export const saveClass = "min-h-11 shrink-0 rounded-xl bg-blue-700 px-5 font-semibold text-white hover:bg-blue-800 disabled:opacity-50 dark:bg-blue-600";
export const cancelClass = "min-h-11 rounded-xl border border-slate-300 px-3 dark:border-slate-600";

export function FoodsDialog({ title, children, onClose, wide, footer, confirm, busy }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLInputElement>("input:not([disabled],[readonly])")?.focus();
    function size() {
      const viewport = window.visualViewport;
      if (!viewport) return;
      dialog.style.maxHeight = "min(" + viewport.height + "px, " + (window.innerWidth >= 768 ? "88dvh" : "100dvh") + ")";
      dialog.style.top = viewport.offsetTop + "px";
      dialog.style.bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + "px";
    }
    size();
    window.visualViewport?.addEventListener("resize", size);
    window.visualViewport?.addEventListener("scroll", size);
    return () => {
      window.visualViewport?.removeEventListener("resize", size);
      window.visualViewport?.removeEventListener("scroll", size);
      dialog.close?.();
      document.body.style.overflow = before;
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={event => { event.preventDefault(); if (!busy && !confirm) onClose(); }}
      className={"fixed m-auto open:flex flex-col h-dvh max-h-dvh w-full max-w-none overflow-hidden bg-white text-sm text-slate-800 shadow-xl backdrop:bg-slate-950/50 md:h-auto md:rounded-2xl dark:bg-slate-900 dark:text-slate-100 " + (wide ? "md:max-w-2xl" : "md:max-w-lg")}>
      <div className="contents">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-700">
          <h2 id={id} className="max-h-[16dvh] min-w-0 overflow-y-auto text-base font-bold [overflow-wrap:anywhere]">{title}</h2>
          <button type="button" disabled={busy} className="min-h-11 shrink-0 px-2" onClick={onClose}>閉じる</button>
        </div>
        <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain p-4 [overflow-wrap:anywhere] md:p-6 [&_input]:min-h-11 [&_select]:min-h-11 [&_input]:text-base [&_select]:text-base">
          {children}
        </div>
        {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-700 dark:bg-slate-800">
          {footer}
        </div>}
      </div>
      {confirm}
    </dialog>
  );
}
