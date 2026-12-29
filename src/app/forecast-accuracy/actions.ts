"use server";

import { getCurrentUser } from "@/lib/supabase/server";
import { AUTH_REQUIRED_MESSAGE } from "@/lib/auth/actionErrors";
import { revalidateAfterForecastMutation } from "@/lib/cache/revalidate";

/**
 * 保存済みバックテスト結果を即時反映するための再検証アクション。
 *
 * backtest の再実行ではなく、ISR キャッシュの再検証のみを行う。
 * 通常運用は revalidate = 3600 で十分だが、バッチ実行直後の確認時に利用する。
 */
export async function revalidateForecastAccuracy() {
  if (!(await getCurrentUser())) {
    return { ok: false, message: AUTH_REQUIRED_MESSAGE, reason: "auth_required" } as const;
  }
  revalidateAfterForecastMutation();
  return { ok: true } as const;
}
