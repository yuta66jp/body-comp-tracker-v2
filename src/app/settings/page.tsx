import { SettingsReadError } from "@/components/settings/SettingsReadError";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { ExportSection } from "@/components/settings/ExportSection";
import { ImportSection } from "@/components/settings/ImportSection";
import { DataQualityPanel } from "@/components/settings/DataQualityPanel";
import { ThemeSection } from "@/components/settings/ThemeSection";
import { GoogleHealthSection } from "@/components/settings/GoogleHealthSection";
import { SeasonSettingsSections } from "@/components/settings/SeasonSettingsSections";
import { calcDataQuality } from "@/lib/utils/calcDataQuality";
import { fetchSettingsRows } from "@/lib/queries/settings";
import { fetchDailyLogsForSettings } from "@/lib/queries/dailyLogs";
import { fetchActiveSeason } from "@/lib/queries/seasons";
import { toJstDateStr } from "@/lib/utils/date";
import { PageShell } from "@/components/ui/PageShell";
import {
  buildGoogleHealthNotConnectedStatus,
  buildGoogleHealthStatusError,
  getGoogleHealthStatusForUser,
} from "@/lib/googleHealth/status";
import { getCurrentUser } from "@/lib/supabase/server";

export const revalidate = 0;

async function fetchGoogleHealthStatusForSettings(userId: string | null) {
  if (!userId) return buildGoogleHealthNotConnectedStatus();

  try {
    return await getGoogleHealthStatusForUser(userId);
  } catch {
    return buildGoogleHealthStatusError("google_health_connection_status_lookup_failed");
  }
}

export default async function SettingsPage() {
  const today = toJstDateStr();
  const user = await getCurrentUser();

  const [settingsRowsResult, logsResult, activeSeasonResult, googleHealthStatus] = await Promise.all([
    fetchSettingsRows(),
    fetchDailyLogsForSettings(),
    fetchActiveSeason(),
    fetchGoogleHealthStatusForSettings(user?.id ?? null),
  ]);

  const logs = logsResult.kind === "ok" ? logsResult.data : [];
  const activeSeason = activeSeasonResult.kind === "ok" ? activeSeasonResult.data : null;
  const startDate = activeSeason?.phase === "Bulk"
    ? (activeSeason.monthlyPlanStartDate && activeSeason.monthlyPlanStartDate > activeSeason.startDate
      ? activeSeason.monthlyPlanStartDate : activeSeason.startDate)
    : undefined;
  const logsError = logsResult.kind !== "ok";
  const qualityReport = !logsError && logs.length ? calcDataQuality(logs, today, { pendingSince: startDate }) : null;

  return (
    <PageShell title="設定">
      {/* 読み込み失敗の影響は該当するセクションに限定する。 */}
      {settingsRowsResult.kind === "error" && (
        <div role="alert" className="mb-5 rounded-2xl border border-rose-100 bg-rose-50 px-5 py-3 text-sm text-rose-700 dark:border-rose-700/50 dark:bg-rose-900/30 dark:text-rose-400">
          設定データの取得中にエラーが発生しました。目標・身体情報と目標マクロを編集するには、ページを再読み込みしてください。
        </div>
      )}
      {activeSeasonResult.kind === "error" && (
        <div className="mb-5 rounded-2xl border border-rose-100 bg-rose-50 px-5 py-3 text-sm text-rose-700 dark:border-rose-700/50 dark:bg-rose-900/30 dark:text-rose-400">
          シーズン情報の取得中にエラーが発生しました。再読み込みしてから操作してください。
        </div>
      )}

      <div key={user?.id ?? "anonymous"} className="space-y-6">
        <ThemeSection />
        <GoogleHealthSection initialStatus={googleHealthStatus} />
        <SeasonSettingsSections
          initialSeason={activeSeason}
          weightLogs={logs}
          logsError={logsError}
          today={today}
          readError={activeSeasonResult.kind === "error"}
        />
        {/* 取得失敗時に空の初期値で編集させない。 */}
        {settingsRowsResult.kind === "ok" && (
          <SettingsForm
            initialSettings={settingsRowsResult.data}
          />
        )}
        {logsError ? (
          <SettingsReadError>記録を取得できませんでした。記録の状況は確認できません。</SettingsReadError>
        ) : qualityReport ? <DataQualityPanel report={qualityReport} /> : (
          <p className="rounded-2xl border p-5 text-sm">まだ記録がありません。記録を始めると、ここで入力状況を確認できます。</p>
        )}

        {/* データ操作セクション: エクスポート / インポート */}
        <div>
          <div className="mb-3 flex items-center gap-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
              データ操作
            </span>
            <div className="flex-1 border-t border-slate-100 dark:border-slate-700" />
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">
              既存データに影響します
            </span>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ExportSection />
            <ImportSection />
          </div>
        </div>
      </div>
    </PageShell>
  );
}
