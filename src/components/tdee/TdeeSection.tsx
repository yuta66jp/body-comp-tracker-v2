"use client";

import { useId, useState, type ReactNode } from "react";
import { CalendarRange, ChartNoAxesCombined, ChevronDown } from "lucide-react";

export function TdeeSection({ title, children, onOpen, onHide }: {
  title: "期間比較・体重変化" | "日別の内訳";
  children: ReactNode;
  onOpen?: () => void;
  onHide?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const Icon = title === "日別の内訳" ? CalendarRange : ChartNoAxesCombined;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <h2>
        <button type="button" aria-controls={id} aria-expanded={open}
          onClick={() => {
            if (open) onHide?.();
            else onOpen?.();
            setOpen(!open);
          }}
          className="flex min-h-[50px] w-full items-center gap-2 rounded-2xl px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 sm:min-h-14 sm:px-6 sm:text-base dark:text-slate-100 dark:hover:bg-slate-800">
          <Icon aria-hidden size={18} className="text-slate-500 dark:text-slate-300" />
          {title}
          <ChevronDown aria-hidden size={18} className={"ml-auto " + (open ? "rotate-180" : "")} />
        </button>
      </h2>
      <div id={id} hidden={!open} className="px-3 pb-4 sm:px-6">{open && children}</div>
    </section>
  );
}
