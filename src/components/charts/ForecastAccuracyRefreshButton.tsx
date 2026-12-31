"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { revalidateForecastAccuracy } from "@/app/forecast-accuracy/actions";

export function ForecastAccuracyRefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    if (pending) return;
    busy.current = false;
    if (!message || error) return;
    const timer = setTimeout(() => setMessage(""), 3000);
    return () => clearTimeout(timer);
  }, [pending, message, error]);

  function refresh() {
    if (busy.current || pending) return;
    busy.current = true;
    start(async () => {
      const result = await revalidateForecastAccuracy().catch(() => ({ ok: false as const, message: "再読み込みに失敗しました" }));
      if (result.ok) router.refresh();
      setError(!result.ok);
      setMessage(result.ok ? "保存結果で表示を更新しました" : result.message);
    });
  }
  return <div className="relative ml-auto shrink-0">
    <button type="button" onClick={refresh} aria-disabled={pending} aria-busy={pending}
      title="保存済みの結果を再読み込みします"
      className="flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
      <RefreshCw aria-hidden size={15} className={pending ? "animate-spin" : ""} />再読み込み
    </button>
    <span role={error ? "alert" : "status"} className="absolute right-0 top-full z-10 w-max max-w-[75vw] rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-lg empty:hidden">
      {pending ? "読み込み中…" : message}
    </span>
  </div>;
}
