import type { GoogleHealthConnectionStatus } from "@/lib/supabase/types";

const RETRYABLE_ERRORS = new Set([
  "google_health_steps_api_error",
  "google_health_weight_api_error",
  "google_health_required_sources_api_error",
  "google_health_network_error",
  "google_health_oauth_token_refresh_failed",
  "google_health_weight_save_failed",
  "google_health_daily_metrics_save_failed",
  "google_health_sync_timestamp_update_failed",
]);

// 古い同期失敗も含め、接続状態の取得失敗や未連携とは区別する。
export function resolveSyncStatus(status: GoogleHealthConnectionStatus, code: string | null) {
  if (status !== "error" || !code) return status;
  if (code === "google_health_api_unauthorized") return "reauthorization_required";
  if (code.endsWith("_api_forbidden")) return "scope_missing";
  return RETRYABLE_ERRORS.has(code) ? "connected" : "error";
}
