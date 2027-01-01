"use client";

import Link from "next/link";
import { useSettingsRow } from "./settingsRow";
import { resolveSyncStatus } from "@/lib/googleHealth/syncStatus";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2, RefreshCw, Unlink,
} from "lucide-react";
import type {
  GoogleHealthStatusApiResponse,
  GoogleHealthStatusSnapshot,
} from "@/lib/googleHealth/status";

type GoogleHealthSectionProps = {
  initialStatus: GoogleHealthStatusSnapshot;
};

type ActionPhase = "idle" | "refreshing" | "disconnecting";
type DisconnectResult = "revoked" | "check_google" | "already_disconnected";

const STATUS_LABELS: Record<GoogleHealthStatusSnapshot["status"], {
  label: string;
  description: string;
  badgeClassName: string;
  iconClassName: string;
}> = {
  not_connected: {
    label: "未連携",
    description: "Google Health のデータ取得には連携が必要です。",
    badgeClassName: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    iconClassName: "text-slate-400 dark:text-slate-500",
  },
  connected: {
    label: "連携済み",
    description: "必要な権限が揃っています。",
    badgeClassName: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
    iconClassName: "text-emerald-500 dark:text-emerald-400",
  },
  scope_missing: {
    label: "権限不足",
    description: "Google Health の必要な権限が不足しています。",
    badgeClassName: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
    iconClassName: "text-amber-500 dark:text-amber-400",
  },
  reauthorization_required: {
    label: "再認可が必要",
    description: "Google Health へのアクセスを再認可してください。",
    badgeClassName: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
    iconClassName: "text-amber-500 dark:text-amber-400",
  },
  error: {
    label: "確認エラー",
    description: "Google Health の連携状態を確認できませんでした。",
    badgeClassName: "bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300",
    iconClassName: "text-rose-500 dark:text-rose-400",
  },
};

const CONNECT_URL = "/api/google-health/oauth/start";
const REAUTHORIZE_URL = "/api/google-health/oauth/start?prompt=consent";

function getOAuthNotice(results: string[], status: GoogleHealthStatusSnapshot["status"]): string | null {
  if (results.length !== 1) return null;
  switch (results[0]) {
    case "cancelled":
      return "Google Health の連携手続きをキャンセルしました。";
    case "error":
      return "連携手続きを完了できませんでした。現在の連携状態を確認してください。";
    case "scope_missing":
      return status === "connected"
        ? "今回の許可では権限が不足しているため、これまでの連携を維持しています。"
        : "必要な権限をすべて許可して、もう一度連携してください。";
    case "reauthorization_required":
      return status === "reauthorization_required" ? "「再認可する」からもう一度連携してください。" : null;
    case "connected":
      return status === "connected" ? "Google Health の連携が完了しました。" : null;
    default:
      return null;
  }
}

function getScopeLabel(scope: string): string {
  if (scope.includes("activity_and_fitness")) return "歩数・活動";
  if (scope.includes("health_metrics_and_measurements")) return "心拍・HRV";
  if (scope.includes("sleep")) return "睡眠";
  return scope;
}

function formatJstDateTime(value: string | null): string {
  if (!value) return "未記録";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "未記録";

  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function buildDisconnectedStatus(current: GoogleHealthStatusSnapshot): GoogleHealthStatusSnapshot {
  return {
    status: "not_connected",
    requiredScopes: current.requiredScopes,
    grantedScopes: [],
    missingScopes: current.requiredScopes,
    lastCheckedAt: null,
    lastSyncAt: null,
    lastErrorCode: null,
  };
}

function buildClientErrorStatus(current: GoogleHealthStatusSnapshot): GoogleHealthStatusSnapshot {
  return {
    ...current,
    status: "error",
    lastErrorCode: "google_health_status_client_error",
  };
}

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

export function GoogleHealthSection({ initialStatus }: GoogleHealthSectionProps) {
  const params = useSearchParams();
  const [notice, setNotice] = useState(() => getOAuthNotice(params.getAll("google_health"), initialStatus.status));
  const [status, setStatus] = useState<GoogleHealthStatusSnapshot>(initialStatus);
  const [phase, setPhase] = useState<ActionPhase>("idle");
  const [disconnectResult, setDisconnectResult] = useState<DisconnectResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const isWorking = phase !== "idle";
  const statusMeta = STATUS_LABELS[status.status];
  const grantedScopeSet = new Set(status.grantedScopes);

  const connected = status.status === "connected";
  const knownFailure = connected && resolveSyncStatus("error", status.lastErrorCode) === "connected";
  const lastSync = status.lastSyncAt ? formatJstDateTime(status.lastSyncAt) : "未同期";
  useSettingsRow("health", knownFailure ? "同期未完了" : connected ? "連携中・" + lastSync : statusMeta.label);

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

  async function refreshStatus() {
    setPhase("refreshing");
    setNotice(null);
    setDisconnectResult(null);
    setErrorMessage(null);

    try {
      setStatus(await fetchStatusSnapshot());
    } catch {
      setStatus((current) => buildClientErrorStatus(current));
      setErrorMessage("連携状態の確認に失敗しました。");
    } finally {
      setPhase("idle");
    }
  }

  async function disconnect() {
    if (!confirming || isWorking) return;
    setConfirming(false);
    setPhase("disconnecting");
    setNotice(null);
    setDisconnectResult(null);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/google-health/oauth/disconnect", { method: "POST" });
      if (!response.ok) {
        throw new Error("disconnect_failed");
      }
      const body = await response.json();
      if (body?.ok !== true || body.disconnected !== true) {
        throw new Error("disconnect_unconfirmed");
      }
      setStatus((current) => buildDisconnectedStatus(current));
      setDisconnectResult(body.alreadyDisconnected === true ? "already_disconnected"
        : body.revokeAttempted === true && body.revoked === true ? "revoked" : "check_google");
    } catch {
      setErrorMessage("同期の停止を確認できませんでした。時間をおいて、もう一度「連携を解除」を押してください。");
    } finally {
      setPhase("idle");
    }
  }

  const primaryAction =
    status.status === "not_connected"
      ? {
          href: CONNECT_URL,
          label: "Google Health と接続",
        }
      : status.status === "scope_missing" || status.status === "reauthorization_required"
        ? {
            href: REAUTHORIZE_URL,
            label: "再認可する",
          }
        : null;

  const hasConnection = status.status !== "not_connected" && status.status !== "error";
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm sm:p-6 dark:border-slate-700 dark:bg-slate-900">
      {notice && <p role="status" className="rounded-xl bg-blue-50 p-3 dark:bg-blue-950">{notice}</p>}
      {disconnectResult && (
        <p role="status" className="rounded-xl bg-blue-50 p-3 dark:bg-blue-950">
          {disconnectResult === "already_disconnected"
            ? "このアプリではすでに連携が解除されています。"
            : "このアプリでの同期を停止しました。"}
          保存済みの日次データは残ります。
          {disconnectResult === "revoked" ? "Google 側のアクセス権も解除しました。" : (
            <>
              Google 側の解除は確認できていません。
              <a className="font-semibold underline" href="https://myaccount.google.com/linkedapps"
                target="_blank" rel="noopener noreferrer">Google アカウントのリンク済みアプリ</a>
              を開き、このアプリにアクセス権が残っていれば削除してください。
            </>
          )}
        </p>
      )}
      {errorMessage && <p role="alert" className="text-rose-700 dark:text-rose-300">{errorMessage}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">接続状態</h3>
        <span className={"rounded-full px-3 py-1 text-xs font-semibold " + statusMeta.badgeClassName}>{statusMeta.label}</span>
      </div>
      {hasConnection && <dl className="flex flex-wrap justify-between gap-1"><dt>最終同期</dt><dd>{lastSync}</dd></dl>}
      {knownFailure ? <p>前回の同期は未完了です。ダッシュボードから再度同期してください。</p> :
        <p className="text-slate-600 dark:text-slate-300">{statusMeta.description}</p>}
      {status.status === "scope_missing" && status.missingScopes.length > 0 && (
        <p className="break-words">必要な権限　{status.missingScopes.map(getScopeLabel).join("、")}</p>
      )}
      {connected && (!status.lastSyncAt || knownFailure) && (
        <Link href="/" className="inline-flex min-h-11 items-center font-semibold text-blue-700 dark:text-blue-300">ホームで同期を確認</Link>
      )}
      {primaryAction && <a href={primaryAction.href} className="inline-flex min-h-11 items-center rounded-xl bg-blue-600 px-4 font-semibold text-white">{primaryAction.label}</a>}
      {status.status === "error" && (
        <button type="button" onClick={refreshStatus} disabled={isWorking} className="flex min-h-11 items-center gap-2 rounded-xl border px-4">
          <RefreshCw size={16} aria-hidden />{isWorking ? "確認中…" : "状態を再確認"}
        </button>
      )}
      {hasConnection && (
        <details className="border-t pt-2 dark:border-slate-700">
          <summary className="cursor-pointer py-3 font-semibold">連携するデータと権限</summary>
          <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">最終確認　{formatJstDateTime(status.lastCheckedAt)}</p>
          {status.requiredScopes.map(scope => (
            <div key={scope} className="border-b py-3 dark:border-slate-800">
              <div className="flex flex-wrap justify-between gap-1">
                <span>{getScopeLabel(scope)}</span>
                {grantedScopeSet.has(scope) ? <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={15} aria-hidden />許可済み</span> : <span>権限が必要</span>}
              </div>
              <p className="mt-1 text-xs text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">{scope}</p>
            </div>
          ))}
          {confirming ? (
            <div className="mt-4 rounded-xl border border-rose-300 p-3">
              <p>解除すると今後の同期が停止します。保存済みの日次データは残ります。</p>
              <div className="mt-3 flex flex-wrap gap-3">
                <button type="button" className="min-h-11" onClick={() => setConfirming(false)}>キャンセル</button>
                <button type="button" className="min-h-11 rounded-xl bg-rose-700 px-3 text-white" onClick={disconnect}>解除を確定</button>
              </div>
            </div>
          ) : (
            <button type="button" className="mt-3 flex min-h-11 items-center gap-2 text-rose-700 dark:text-rose-300"
              disabled={isWorking} onClick={() => setConfirming(true)}><Unlink size={15} aria-hidden />{isWorking ? "解除中…" : "連携を解除"}</button>
          )}
        </details>
      )}
    </section>
  );
}
