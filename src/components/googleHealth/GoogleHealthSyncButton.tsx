"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ChevronRight, Loader2, RefreshCw, Settings } from "lucide-react";
import type {
  GoogleHealthStatusApiResponse,
  GoogleHealthStatusSnapshot,
} from "@/lib/googleHealth/status";
import { useSWRConfig } from "swr";
import { resolveSyncStatus } from "@/lib/googleHealth/syncStatus";
import { addDaysStr, toJstDateStr } from "@/lib/utils/date";

type GoogleHealthSyncButtonProps = {
  initialStatus: GoogleHealthStatusSnapshot;
};

type GoogleHealthSyncSuccessResponse = {
  ok: true;
  savedCount: number;
  skippedCount: number;
  savedDates: string[];
  skippedDates: string[];
  weightSync?: {
    syncedCount: number;
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    createdDates: string[];
    updatedDates: string[];
    skipped: Array<{
      date: string | null;
      reason: string;
      count?: number;
      message: string;
    }>;
  };
};

type GoogleHealthSyncErrorResponse = {
  error?: string;
  code?: string;
  saved?: { weightDates: string[]; metricDates: string[] };
  status?: string;
  missingScopes?: string[];
};

const SETTINGS_URL = "/settings#settings-health";
const GOOGLE_HEALTH_VISIBLE_STATUSES = new Set<GoogleHealthStatusSnapshot["status"]>([
  "not_connected",
  "connected",
  "scope_missing",
  "reauthorization_required",
  "error",
]);

function snapshotFromApiResponse(
  body: GoogleHealthStatusApiResponse,
): GoogleHealthStatusSnapshot {
  if (body.ok) {
    const { ok, ...snapshot } = body;
    void ok;
    return snapshot;
  }

  const { ok, error, ...snapshot } = body;
  void ok;
  void error;
  return snapshot;
}

function isVisibleStatus(value: unknown): value is GoogleHealthStatusSnapshot["status"] {
  return typeof value === "string" && GOOGLE_HEALTH_VISIBLE_STATUSES.has(value as GoogleHealthStatusSnapshot["status"]);
}

function isSyncSuccessResponse(value: GoogleHealthSyncSuccessResponse | GoogleHealthSyncErrorResponse): value is GoogleHealthSyncSuccessResponse {
  return "ok" in value && value.ok === true;
}

function buildDefaultSyncRange(): { start: string; end: string } {
  const end = toJstDateStr();
  return {
    start: addDaysStr(end, -6) ?? end,
    end,
  };
}

function buildSyncUrl(): string {
  const range = buildDefaultSyncRange();
  const params = new URLSearchParams(range);
  return `/api/google-health/daily-metrics?${params.toString()}`;
}

function buildSyncSuccessMessage(result: GoogleHealthSyncSuccessResponse): string {
  const base = `同期しました。保存: ${result.savedCount.toLocaleString()}日 / スキップ: ${result.skippedCount.toLocaleString()}日`;
  const weightSync = result.weightSync;
  if (!weightSync) return base;

  const weightSummary =
    `体重: 作成 ${weightSync.createdCount.toLocaleString()}日 / ` +
    `更新 ${weightSync.updatedCount.toLocaleString()}日 / ` +
    `スキップ ${weightSync.skippedCount.toLocaleString()}日`;
  const skippedSummary = weightSync.skipped
    .slice(0, 3)
    .map((item) => `${item.date ?? "日付不明"}: ${item.message}`)
    .join(" / ");

  return skippedSummary
    ? `${base} / ${weightSummary}（${skippedSummary}）`
    : `${base} / ${weightSummary}`;
}

function buildSyncErrorMessage(result: GoogleHealthSyncErrorResponse): string {
  if (result.saved) {
    const { weightDates, metricDates } = result.saved;
    const saved = [
      weightDates.length ? "体重（" + weightDates.join("、") + "）" : "",
      metricDates.length ? "日次指標（" + metricDates.join("、") + "）" : "",
    ].filter(Boolean);
    const pending = result.code === "google_health_weight_save_failed" ? "体重・日次指標の保存と同期日時の更新"
      : result.code === "google_health_daily_metrics_save_failed" ? "日次指標の保存と同期日時の更新" : "同期日時の更新";
    return (saved.length ? saved.join("、") + "は保存済みです。" : "保存を確認できたデータはありません。")
      + pending + "が未完了です。再度同期してください。";
  }
  if (result.code) {
    const status = resolveSyncStatus("error", result.code);
    if (status === "connected") return "同期できませんでした。時間をおいて再度同期してください。";
    if (status === "scope_missing" || status === "reauthorization_required") return "Google Health の再認可が必要です。";
  }
  if (result.status === "incomplete") {
    return "Google Health のデータを最後まで取得できず、保存していません。再度同期してください。";
  }
  if (result.status === "scope_missing" || result.status === "reauthorization_required") {
    return "Google Health の再認可が必要です。";
  }
  if (result.status === "not_connected") {
    return "Google Health 連携が必要です。";
  }
  return "Google Health 同期に失敗しました。";
}

function getSettingsLinkLabel(status: GoogleHealthStatusSnapshot["status"]): string {
  if (status === "scope_missing" || status === "reauthorization_required") {
    return "Google Health 再認可";
  }
  if (status === "error") return "Google Health 取得失敗";
  return "Google Health 設定";
}

export function GoogleHealthSyncButton({ initialStatus }: GoogleHealthSyncButtonProps) {
  const router = useRouter();
  const { mutate } = useSWRConfig();

  function refreshLogs(dates: string[]) {
    if (dates.length === 0) return;
    void mutate("daily_logs");
    for (const date of new Set(dates)) {
      void mutate(["daily_log_by_date", date], undefined, { revalidate: true });
    }
  }

  const [status, setStatus] = useState<GoogleHealthStatusSnapshot>(initialStatus);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function fetchStatusSnapshot(): Promise<GoogleHealthStatusSnapshot> {
    const response = await fetch("/api/google-health/status", { method: "GET" });
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      throw new Error("unexpected_response");
    }
    const body = await response.json() as GoogleHealthStatusApiResponse;
    if (!response.ok || !body.ok) {
      throw new Error("status_fetch_failed");
    }
    return snapshotFromApiResponse(body);
  }

  function applySyncErrorStatus(result: GoogleHealthSyncErrorResponse) {
    const next = result.code ? resolveSyncStatus("error", result.code) : result.status;
    if (!isVisibleStatus(next)) return;

    setStatus((current) => ({
      ...current,
      status: next as GoogleHealthStatusSnapshot["status"],
      missingScopes: result.missingScopes ?? current.missingScopes,
      lastErrorCode: result.code ?? result.status ?? current.lastErrorCode,
    }));
  }

  async function syncNow() {
    if (syncing || status.status !== "connected") return;

    setSyncing(true);
    setMessage(null);
    setErrorMessage(null);

    try {
      const response = await fetch(buildSyncUrl(), { method: "POST" });
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        throw new Error("unexpected_response");
      }
      const body = await response.json() as GoogleHealthSyncSuccessResponse | GoogleHealthSyncErrorResponse;

      if (!response.ok || !isSyncSuccessResponse(body)) {
        const errorBody = isSyncSuccessResponse(body) ? {} : body;
        applySyncErrorStatus(errorBody);
        setErrorMessage(buildSyncErrorMessage(errorBody));
        if (errorBody.saved) {
          const { weightDates, metricDates } = errorBody.saved;
          refreshLogs(weightDates);
          if (weightDates.length || metricDates.length) router.refresh();
        }
        return;
      }

      if (body.weightSync) refreshLogs([...body.weightSync.createdDates, ...body.weightSync.updatedDates]);
      let statusRefreshFailed = false;
      try {
        setStatus(await fetchStatusSnapshot());
      } catch {
        statusRefreshFailed = true;
      }

      setMessage(buildSyncSuccessMessage(body));
      if (statusRefreshFailed) {
        setErrorMessage("同期は完了しましたが、最終同期の再取得に失敗しました。");
      }
      router.refresh();
    } catch {
      setErrorMessage("Google Health 同期に失敗しました。時間をおいて再度同期してください。");
    } finally {
      setSyncing(false);
    }
  }

  const buttonClassName =
    "inline-flex min-h-11 max-w-full items-center gap-1 rounded-xl border px-2 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:gap-2 sm:px-3";

  return (
    <div className="min-w-0 max-w-full">
      {status.status === "connected" ? (
        <button
          type="button"
          onClick={syncNow}
          disabled={syncing}
          className={`${buttonClassName} border-slate-100 bg-white text-slate-700 hover:bg-slate-50 hover:shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:shadow-none dark:hover:bg-slate-800/60`}
        >
          <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400">
            {syncing ? (
              <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw size={15} aria-hidden="true" />
            )}
          </div>
          <span className="flex-1 text-left text-xs font-semibold sm:text-sm">
            {syncing ? "同期中..." : "Google Health 同期"}
          </span>
        </button>
      ) : (
        <a
          href={SETTINGS_URL}
          className={`${buttonClassName} border-amber-100 bg-white text-slate-700 hover:bg-amber-50 hover:shadow-md dark:border-amber-700/50 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-amber-900/20`}
        >
          <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300">
            {status.status === "error" ? (
              <AlertCircle size={15} aria-hidden="true" />
            ) : (
              <Settings size={15} aria-hidden="true" />
            )}
          </div>
          <span className="flex-1 text-left text-xs font-semibold sm:text-sm">
            {getSettingsLinkLabel(status.status)}
          </span>
          <ChevronRight size={14} className="hidden shrink-0 text-slate-500 sm:block dark:text-slate-300" />
        </a>
      )}

      <div aria-live="polite" className="mt-2 space-y-2 empty:hidden">
        {message && (
          <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-700/50 dark:bg-emerald-900/20 dark:text-emerald-300">
            {message}
          </div>
        )}
        {errorMessage && (
          <div className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-700/50 dark:bg-rose-900/20 dark:text-rose-300">
            {errorMessage}
          </div>
        )}
      </div>
    </div>
  );
}
