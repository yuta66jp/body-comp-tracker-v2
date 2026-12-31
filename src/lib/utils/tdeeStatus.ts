import type { AnalyticsStatus } from "@/lib/analytics/status";

export function shortDate(day: string, today: string) {
  const [year, month, date] = day.split("-");
  return (year === today.slice(0, 4) ? "" : year + "/") + Number(month) + "/" + Number(date);
}

export function tdeeStatus(status: AnalyticsStatus, date: string | null, today: string, previous: boolean) {
  const when = date ? shortDate(date, today) : null;
  const reference = when ? `${when} 時点の推定結果です。` : "";
  const balance = previous ? "前回の収支を表示しています。" : "";
  if (status === "error") {
    return { label: "取得失敗", message: "推定データを取得できませんでした。", result: "取得に失敗しました。再試行してください。" };
  }
  if (status === "unknown") {
    return { label: "反映状況不明", message: "最新の記録が反映されたか確認できません。" + reference + balance,
      result: "最新の反映状況を確認できません。" };
  }
  if (status === "stale" || (status === "fresh" && date && date < today)) {
    return { label: "再計算待ち", message: reference + "最新の記録は次回の計算で反映されます。" + balance,
      result: "新しい計算結果はまだありません。" };
  }
  if (status === "unavailable" || !when) {
    return { label: "計算前", message: "初回の推定結果を待っています。", result: "計算結果はまだありません。" };
  }
  return { label: when + " 更新済み", message: "", result: "保存済みの結果で表示を更新しました。" };
}

interface PageState {
  status: AnalyticsStatus;
  today: string;
  date: string | null;
  previous: boolean;
  recorded: boolean;
  estimatedDays: number;
  hasEstimate: boolean;
  rawError: boolean;
  settingsError: boolean;
  seasonError: boolean;
}

export function tdeePageState(input: PageState) {
  const { status, today, date, previous, recorded, estimatedDays, hasEstimate, rawError, settingsError, seasonError } = input;
  const base = tdeeStatus(status, date, today, previous);
  const error = rawError || settingsError || seasonError || status === "error";
  const showData = recorded || !!date;
  if (error) {
    const problems = [
      rawError && "体重と食事の記録を取得できませんでした。",
      status === "error" && "推定データを取得できませんでした。",
      settingsError && "設定を取得できないため設定値からの推定は表示できません。",
      seasonError && "シーズンを確認できないため平均摂取は保留しています。",
    ].filter(Boolean);
    const reference = date && status !== "error" ? (base.message || shortDate(date, today) + " 時点の推定です。") : "";
    return { showData, error, label: "取得失敗", result: "取得できない項目があります。",
      message: problems.join("") + reference + "「表示を更新」で再試行できます。" };
  }
  if (!showData) {
    return { showData, error, label: "記録なし", message: "体重と食事の記録が揃うと、推定消費量と収支が表示されます。", result: "表示できる記録はありません。" };
  }
  if (status === "fresh" && date === today && !hasEstimate && estimatedDays < 7) {
    return { showData, error, label: "データ収集中", result: "推定に必要な日数を集めています。",
      message: `14日平均に必要な推定日数は7日です。現在は${estimatedDays}日分のため、収支の判定を保留しています。` };
  }
  return { showData, error, ...base };
}
