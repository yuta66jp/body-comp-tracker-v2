"use server";

import { fetchTdeeHistory } from "@/lib/queries/dailyLogs";
import { toJstDateStr } from "@/lib/utils/date";
import { getCurrentUser } from "@/lib/supabase/server";
import { AUTH_REQUIRED_MESSAGE } from "@/lib/auth/actionErrors";
import { revalidateAfterEnrichedLogsMutation } from "@/lib/cache/revalidate";

/**
 * /tdee の ISR キャッシュを再検証する Server Action。
 *
 * ml-daily バッチ（enrich.py）は GitHub Actions から Supabase を直接更新するため、
 * Next.js の ISR キャッシュは自動で無効化されない。
 * ユーザーが "表示を更新" ボタンを押したときにこのアクションを呼び、
 * 定期バッチ・手動バッチの双方で同じ経路で即時反映を可能にする。
 *
 * enrich.py 再実行などのバッチ再計算は行わない（表示の再検証のみ）。
 */
export async function revalidateTdee() {
  if (!(await getCurrentUser())) {
    return { ok: false, message: AUTH_REQUIRED_MESSAGE, reason: "auth_required" } as const;
  }
  revalidateAfterEnrichedLogsMutation();
  return { ok: true } as const;
}

export async function loadTdeeHistory(end: string) {
  if (!(await getCurrentUser())) return { kind: "error", message: AUTH_REQUIRED_MESSAGE } as const;
  if (end !== toJstDateStr()) return { kind: "error", message: "日付が変わりました。表示を更新してください。" } as const;
  return fetchTdeeHistory(end);
}
