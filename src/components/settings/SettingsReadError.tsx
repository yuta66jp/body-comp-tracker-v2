"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

export function SettingsReadError({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-rose-50 p-4 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
      <p>{children}</p>
      <button type="button" disabled={loading} className="min-h-11 rounded-xl border border-current px-4"
        onClick={() => startTransition(() => router.refresh())}>
        {loading ? "読み込み中…" : "再読み込み"}
      </button>
    </div>
  );
}
