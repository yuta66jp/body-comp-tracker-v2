"use client";

import { useEffect, useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { revalidateTdee } from "@/app/tdee/actions";

/** サーバーで保存済みの結果を読み直す。再計算は起動しない。 */
export function TdeeRefreshButton({ resultText = "表示を更新しました" }: { resultText?: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!done || isPending) return;
    const timer = setTimeout(() => setDone(false), 3500);
    return () => clearTimeout(timer);
  }, [done, isPending]);

  function handleRefresh() {
    setDone(false);
    setError(null);
    startTransition(async () => {
      try {
        const response = await revalidateTdee();
        if (!response.ok) {
          setError(response.message);
          return;
        }
        router.refresh();
        setDone(true);
      } catch {
        setError("再読み込みに失敗しました。もう一度お試しください。");
      }
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={handleRefresh}
        disabled={isPending}
        aria-label={isPending ? "更新中" : "表示を更新"}
        title="保存された計算結果を再読み込み"
        className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60 md:min-h-9 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
      >
        <RefreshCw aria-hidden size={16} className={isPending ? "animate-spin" : ""} />
        <span className="hidden sm:inline">{isPending ? "更新中…" : "表示を更新"}</span>
      </button>
      {error && <p role="alert" className="basis-full text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {done && !isPending && <p role="status" className="basis-full text-sm">{resultText}</p>}
    </>
  );
}
