/**
 * useDailyLogs — MealLogger 専用クライアントサイド SWR フック
 *
 * ## スコープと制約
 *
 * - このフックは **client component (MealLogger) 専用** であり、Server Components からは使わないこと
 * - `daily_logs` の **全列 full read** を行う（server-side `/api/client-data` 経由）
 *   - 理由: MealLogger はフォーム hydration に既存ログの全フィールドが必要
 *   - front 側の Server Component ページは `src/lib/queries/dailyLogs.ts` の projection query を使うこと
 * - 保存後は `mutate()` でキャッシュを更新する（revalidatePath ではなく SWR 側で即時反映）
 * - 件数上限: 直近 200 件（降順）。MealLogger の hydration 用途では十分な範囲。
 *   年単位でデータが蓄積された場合のメモリ・転送量増加を防ぐ。
 * - 直近 200 件外の日付を手入力した場合は、useDailyLogByDate() で対象日付のみ補完取得する。
 *
 * ## full read が許容される理由
 * Client Component がブラウザからフォームを操作するため、
 * どの列が編集されるか事前に絞れない。DB への read は `/api/client-data` の
 * server-side Supabase client に寄せ、httpOnly Auth cookie + RLS で owner scoped にする。
 * Server Component SSR 側の read 最適化とは別物として扱う。
 */
"use client";

import useSWR, { useSWRConfig } from "swr";
import { fetchClientData } from "@/lib/clientData/fetchJson";
import type { DailyLog } from "@/lib/supabase/types";

async function fetchDailyLogs(): Promise<DailyLog[]> {
  return fetchClientData<DailyLog[]>("/api/client-data?resource=daily_logs");
}

async function fetchDailyLogByDate(date: string): Promise<DailyLog | null> {
  return fetchClientData<DailyLog | null>(
    `/api/client-data?resource=daily_logs&date=${encodeURIComponent(date)}`
  );
}

const dailyLogKey = (date: string) => ["daily_log_by_date", date] as const;

export function useDailyLogs() {
  const { mutate } = useSWRConfig();
  const logs = useSWR<DailyLog[]>("daily_logs", fetchDailyLogs, {
    revalidateOnFocus: false,
    dedupingInterval: 60_000,
  });
  return {
    ...logs,
    // 送信時の日付を使う。移動して購読が外れていても古い値を残さない。
    invalidateDate: (date: string) => mutate(dailyLogKey(date), undefined, { revalidate: true }),
  };
}

export function useDailyLogByDate(date: string, enabled: boolean) {
  return useSWR<DailyLog | null>(
    enabled ? dailyLogKey(date) : null,
    () => fetchDailyLogByDate(date),
    {
      revalidateOnFocus: false,
      dedupingInterval: 60_000,
    }
  );
}
