"use server";

import { getCurrentUser } from "@/lib/supabase/server";
import { AUTH_REQUIRED_MESSAGE } from "@/lib/auth/actionErrors";
import { revalidateAfterForecastMutation } from "@/lib/cache/revalidate";

/**
 * 週平均の実績と過去検証の保存結果を読み直す。
 *
 * backtest の再実行ではなく、ISR キャッシュの再検証のみを行う。
 */
export async function revalidateForecastAccuracy() {
  if (!(await getCurrentUser())) {
    return { ok: false, message: AUTH_REQUIRED_MESSAGE, reason: "auth_required" } as const;
  }
  revalidateAfterForecastMutation();
  return { ok: true } as const;
}
