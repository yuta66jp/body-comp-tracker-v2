import { SettingsReadError } from "@/components/settings/SettingsReadError";
import { SettingsMenu } from "@/components/settings/SettingsMenu";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { ExportSection } from "@/components/settings/ExportSection";
import { ImportSection } from "@/components/settings/ImportSection";
import { SettingsData } from "@/components/settings/SettingsData";
import { DataQualityPanel, reviewDates } from "@/components/settings/DataQualityPanel";
import { ThemeSection } from "@/components/settings/ThemeSection";
import { SecuritySection } from "@/components/settings/SecuritySection";
import { GoogleHealthSection } from "@/components/settings/GoogleHealthSection";
import { SeasonSettingsSections } from "@/components/settings/SeasonSettingsSections";
import { calcDataQuality } from "@/lib/utils/calcDataQuality";
import { fetchSettingsRows } from "@/lib/queries/settings";
import { fetchDailyLogsForSettings } from "@/lib/queries/dailyLogs";
import { fetchSeasons, selectActiveSeason } from "@/lib/queries/seasons";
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
  const devices = (user?.factors ?? [])
    .filter(f => f.factor_type === "totp" && f.status === "verified")
    .map(f => ({ id: f.id, name: f.friendly_name || "認証端末" }));

  const [settingsRowsResult, logsResult, seasonsResult, googleHealthStatus] = await Promise.all([
    fetchSettingsRows(),
    fetchDailyLogsForSettings(),
    fetchSeasons(),
    fetchGoogleHealthStatusForSettings(user?.id ?? null),
  ]);

  const logs = logsResult.kind === "ok" ? logsResult.data : [];
  const activeSeasonResult = seasonsResult.kind === "ok" ? selectActiveSeason(seasonsResult.data) : seasonsResult;
  const lastEndDate = seasonsResult.kind === "ok"
    ? seasonsResult.data.findLast(season => season.status === "completed")?.endDate
    : null;
  const activeSeason = activeSeasonResult.kind === "ok" ? activeSeasonResult.data : null;
  const startDate = activeSeason?.phase === "Bulk"
    ? (activeSeason.monthlyPlanStartDate && activeSeason.monthlyPlanStartDate > activeSeason.startDate
      ? activeSeason.monthlyPlanStartDate : activeSeason.startDate)
    : undefined;
  const logsError = logsResult.kind !== "ok";
  const qualityReport = !logsError && logs.length ? calcDataQuality(logs, today, { pendingSince: startDate }) : null;

  const days = qualityReport ? reviewDates(qualityReport, logs, today) : [];
  const summary = !qualityReport ? null : qualityReport.period14.pendingMeals?.length
    ? "食事の入力途中が" + qualityReport.period14.pendingMeals.length + "日あります"
    : days.length ? days[0]!.reasons[0] + "など、直近14日で" + days.length + "日を確認"
    : qualityReport.duplicateDates.length ? "重複した日付があります" : "直近14日の記録に問題はありません";
  const form = (group: "profile" | "macro") => settingsRowsResult.kind === "ok" ? (
    <SettingsForm group={group} initialSettings={settingsRowsResult.data} />
  ) : (
    <SettingsReadError>設定データの取得中にエラーが発生しました。再読み込みしてください。</SettingsReadError>
  );
  const formError = settingsRowsResult.kind !== "ok";
  const seasonLabel = activeSeason?.phase === "Bulk" ? "増量中" : "減量中";
  return (
    <PageShell>
      <SettingsMenu key={user?.id ?? "anonymous"}
        summaries={{
          season: activeSeasonResult.kind === "error" ? "取得できませんでした" : activeSeason
            ? seasonLabel + "・" + activeSeason.targetDate + "まで" : "シーズン未開始",
          macro: formError ? "再読み込みが必要です" : "カロリー・PFC",
          profile: formError ? "再読み込みが必要です" : "理論TDEEの計算に使用",
          health: googleHealthStatus.status === "connected" ? "連携中" : "連携状態を確認",
          theme: "このブラウザの配色",
          security: devices.length ? `二段階認証・${devices.length}件登録済み` : "二段階認証・未設定",
          data: logsError ? "記録を再読み込み" : "書き出し・取り込み",
        }}
        panels={{
          season: <SeasonSettingsSections initialSeason={activeSeason} lastEndDate={lastEndDate} weightLogs={logs}
            logsError={logsError} today={today} readError={activeSeasonResult.kind === "error"} />,
          macro: form("macro"),
          profile: form("profile"),
          health: <GoogleHealthSection initialStatus={googleHealthStatus} />,
          theme: <ThemeSection />,
          security: user?.email && <SecuritySection email={user.email} devices={devices} />,
          data: <SettingsData summary={summary} output={<ExportSection />} input={<ImportSection />}
            quality={logsError ? (
              <SettingsReadError>記録を取得できませんでした。記録の状況は確認できません。</SettingsReadError>
            ) : qualityReport ? <DataQualityPanel report={qualityReport} days={days} /> : (
              <p className="rounded-2xl border p-5 text-sm">まだ記録がありません。記録を始めると、ここで入力状況を確認できます。</p>
            )} />,
        }}
      />
    </PageShell>
  );
}
