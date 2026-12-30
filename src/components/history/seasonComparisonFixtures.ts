import type { Season } from "@/lib/domain/season";
import type { SeasonHistoryDailyLog } from "@/lib/queries/dailyLogs";
import { addDaysStr, dateRangeStr, daysBetween } from "@/lib/utils/date";
import { buildSeasonHistoryData } from "@/lib/utils/seasonHistory";

// 架空データ専用。実際の履歴取得・ログ保存・認証は行わない。
export type SeasonFixtureScene =
  | "default" | "cut" | "mock" | "bulk" | "equal"
  | "long" | "empty" | "missing" | "error";

function season(
  id: number, name: string, targetDate: string, startWeight: number, targetWeight: number,
  phase: Season["phase"] = "Cut", status: Season["status"] = "completed"
): Season {
  const startDate = phase === "Bulk"
    ? `${Number(targetDate.slice(0, 4)) - 1}-11-01`
    : addDaysStr(targetDate, -180)!;
  const closed = status === "completed";
  return {
    id,
    userId: "11111111-1111-4111-8111-111111111111",
    name,
    phase,
    status,
    startDate,
    startWeight,
    targetDate,
    targetWeight,
    endDate: closed ? targetDate : null,
    endWeight: closed ? targetWeight + 0.3 : null,
    monthlyPlanStartDate: startDate,
    monthlyPlanStartMonth: startDate.slice(0, 7),
    monthlyPlanStartWeight: startWeight,
    monthlyPlanOverrides: [],
    monthlyPlanSnapshot: closed ? [{
      month: targetDate.slice(0, 7),
      targetWeight,
      actualWeight: targetWeight + 0.3,
      requiredDeltaKg: phase === "Cut" ? -1.0 : 1.0,
      source: "auto_redistributed",
    }] : null,
    createdAt: `${startDate}T00:00:00Z`,
    updatedAt: `${closed ? targetDate : startDate}T00:00:00Z`,
  };
}

const cuts = [
  // id、名称、大会日、開始体重、最終目標、大会30日前の7日平均
  [6, "2026 夏", "2026-08-30", 78.6, 68, 70.8],
  [5, "2025 夏", "2025-08-31", 77.8, 67, 70.0],
  [4, "2024 秋", "2024-10-27", 80.4, 69, 71.2],
  [3, "2024 春", "2024-04-21", 76.6, 66.5, 69.0],
  [2, "2023 夏", "2023-08-27", 81.8, 70, 72.6],
  [1, "2022 秋", "2022-10-09", 75.2, 65, 67.8],
] as const;

function cutLogs(s: Season, at30: number, gaps: boolean): SeasonHistoryDailyLog[] {
  const entries: SeasonHistoryDailyLog[] = [];
  for (let d = 180; d >= 0; d--) {
    // 基準は大会33日前を抜き、6/7日でも対象平均は同じにする。
    if (d === 33 && s.id === 6) continue;
    if (gaps && ((d >= 66 && d <= 83) || (d >= 30 && d <= 36 && s.id === 4))) continue;
    const w = d > 36 ? at30 + 0.3 + (s.startWeight - at30 - 0.3) * (d - 36) / 144
      : d >= 30 ? at30 + (d - 33) * 0.1
      : s.endWeight! + (at30 - 0.3 - s.endWeight!) * d / 30;
    const wave = d > 36 && d < 180 ? Math.sin(d * 0.23 + s.id) * 0.23 : 0;
    entries.push({
      season_id: s.id,
      log_date: addDaysStr(s.targetDate, -d)!,
      weight: d === 2 ? s.endWeight! - 0.4 : Number((w + wave).toFixed(1)),
    });
  }
  return entries;
}

/** Explorer の props を毎回作り直して返す。テスト間で同じオブジェクトを共有しない。 */
export function buildSeasonFixture(scene: SeasonFixtureScene = "default") {
  let today = "2026-12-22";
  const seasons: Season[] = [];
  const logs: SeasonHistoryDailyLog[] = [];

  if (["default", "cut", "mock", "long"].includes(scene)) {
    for (const [id, name, date, start, goal, at30] of cuts.slice(0, scene === "mock" ? 2 : 6)) {
      const s = season(id, name, date, start, goal);
      if (scene === "long") {
        if (id >= 5) s.name = "同名の大会";
        if (id === 4) s.name = "決勝大会に向けた調整期間・".repeat(6);
        if (id === 3) s.name = "SeasonWithNoSpaces".repeat(5);
        if (id === 2) {
          s.targetWeight = null;
          s.monthlyPlanSnapshot = null;
        }
      }
      seasons.push(s);
      logs.push(...cutLogs(s, at30, scene === "long"));
    }
    if (scene === "long") {
      const extra = season(9, "2021 秋", "2021-10-10", 73.5, 64);
      seasons.push(extra);
      logs.push(...cutLogs(extra, 66.2, true));
    }
  }

  if (scene === "default" || scene === "bulk" || scene === "missing") {
    const current = season(7, "2026 冬", "2027-03-31", 70, 74, "Bulk", "active");
    current.monthlyPlanOverrides = [{ month: "2026-12", targetWeight: 72 }];
    seasons.push(current);
    if (scene === "bulk") {
      seasons.push(season(8, "2025 冬", "2026-03-31", 69, 73, "Bulk"));
    }
    if (scene !== "missing") {
      for (const s of seasons.filter((item) => item.phase === "Bulk")) {
        const active = s.status === "active";
        for (const date of dateRangeStr(s.startDate, active ? today : s.targetDate)) {
          const day = daysBetween(s.startDate, date)! + 1;
          // 第8週の途中は46〜52日目のみ。過去の53〜56日目は異なる体重。
          const w = day <= 45 ? s.startWeight + 1.6 * (day - 1) / 44
            : day <= 52 ? s.startWeight + 1.8
            : day <= 56 ? 71.5
            : 71.5 + 1.8 * (day - 56) / 95;
          logs.push({ season_id: s.id, log_date: date, weight: Number(w.toFixed(1)) });
        }
      }
    }
    if (scene === "bulk" || scene === "missing") {
      logs.push({ season_id: 7, log_date: addDaysStr(today, 1)!, weight: 79.9 });
    }
  }

  if (scene === "equal") {
    today = "2026-07-31";
    for (const [id, name, date] of cuts.slice(0, 2)) {
      const active = id === 6;
      const s = season(id, name, date, 78, 68, "Cut", active ? "active" : "completed");
      seasons.push(s);
      for (let d = 43; d >= (active ? 30 : 23); d--) {
        logs.push({ season_id: id, log_date: addDaysStr(date, -d)!, weight: (670 + d) / 10 });
      }
    }
  }

  const dailyLogs = logs.sort((a, b) => a.log_date.localeCompare(b.log_date));
  return {
    ...buildSeasonHistoryData(seasons, dailyLogs, [], today),
    today,
    dailyLogs,
    careerWeights: [] as SeasonHistoryDailyLog[],
  };
}
