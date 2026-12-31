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
