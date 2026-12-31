"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChartSpline, ChevronDown } from "lucide-react";

export function ForecastDetails({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let frame: number;
    function restore() {
      const saved = history.state?.forecastReturn;
      if (!saved || !Number.isFinite(saved.y)) return;
      setExpanded(true);
      frame = requestAnimationFrame(() => {
        const link = document.getElementById("forecast-accuracy-link");
        (link ?? trigger.current)?.focus({ preventScroll: true });
        window.scrollTo(0, saved.y);
      });
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      cancelAnimationFrame(frame);
    };
  }, []);

  function close() {
    if (history.state?.forecastReturn) history.replaceState({ ...history.state, forecastReturn: null }, "");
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
