"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

export function FoodsDialog({ title, children, onClose }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    return () => { dialog.close?.(); document.body.style.overflow = before; };
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}
      className="m-auto h-dvh max-h-dvh w-full max-w-none md:h-auto md:max-h-[85dvh] md:max-w-lg md:rounded-2xl bg-white p-5 text-sm text-slate-800 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-800 dark:text-slate-100">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={id} className="min-w-0 text-base font-bold [overflow-wrap:anywhere]">{title}</h2>
        <button type="button" className="min-h-11 shrink-0 px-2" onClick={onClose}>閉じる</button>
      </div>
      {children}
    </dialog>
  );
}
