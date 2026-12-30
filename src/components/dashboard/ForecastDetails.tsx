"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChartSpline, ChevronDown } from "lucide-react";

export function ForecastDetails({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    setExpanded(false);
    trigger.current?.focus();
  }

  return (
    <div className="contents" onKeyDown={event => {
      if (event.key === "Escape" && expanded && !event.defaultPrevented) close();
    }}>
      <button ref={trigger} type="button" aria-controls="home-forecast" aria-expanded={expanded}
        className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-sm font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-blue-300 dark:hover:bg-slate-800"
        onClick={() => expanded ? close() : setExpanded(true)}>
        <ChartSpline size={18} aria-hidden />
        {expanded ? "体重予測を閉じる" : "体重予測を見る"}
        <ChevronDown aria-hidden size={16} className={expanded ? "rotate-180" : undefined} />
      </button>
      <div id="home-forecast" className="col-span-full min-w-0" hidden={!expanded}>
        {expanded && children}
      </div>
    </div>
  );
}
