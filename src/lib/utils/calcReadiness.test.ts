/**
 * calcReadiness.test.ts
 *
 * ペース計算の 2週基準化・残り週数表示に関するテスト。
 * 主なカバレッジ:
 *   - calcRequiredPacePerTwoWeeks: 残り日数と必要 kg から kg/2週 を算出
 *   - calcActualPacePerTwoWeeks  : 直近 14 日の体重ログから実績 kg/2週 を算出
 *   - ReadinessMetrics の 2週ペースフィールド (calcReadiness の統合テスト)
 *   - 残り週数 (daysLeft / 7) の表示値
 */

import {
  intakeProposal,
  calcReadiness,
  calcRequiredPacePerTwoWeeks,
  calcActualPacePerTwoWeeks,
  calcGoalReachDate,
  calcGoalStatus,
  PACE_CALC_MIN_DAYS,
} from "./calcReadiness";
import type { DailyLog } from "@/lib/supabase/types";

it("調整は両週に7日以上の測定があり、中断・大きな補正がない場合のみ", () => {
  const check = (days: number[], rate = 0, avg = 2000) => intakeProposal(calcReadiness(
    days.map(d => makeDailyLog("2026-04-" + String(d).padStart(2, "0"), 75)), {}, "2026-04-14"), rate, avg);
  const regular = [7, 8, 9, 10, 11, 12, 14];
  expect(check(regular, -0.39).intake).toBe(1600);
  expect(check(regular, -0.44).intake).toBeNull();
  expect(check(regular, 0.54, 3000).intake).toBeNull();
  expect(check(regular, 0, Infinity).intake).toBeNull();
  expect(check(regular.slice(1)).intake).toBeNull();
  expect(check([1, 2, 3, 4, 5, 6, 7, 14]).intake).toBeNull();
  expect(check([1, 2, 3, 4, 5, 6, 7, 8]).intake).toBeNull();
});

// ─── テスト用ヘルパー ──────────────────────────────────────────────────────────

/** 必要最小フィールドのみ持つ DailyLog を生成する */
function makeDailyLog(
  log_date: string,
  weight: number | null,
  overrides: Partial<DailyLog> = {}
): DailyLog {
  return {
    id: "test-id",
    log_date,
    weight: weight as number,
    created_at: null,
    calories: null,
    protein: null,
    fat: null,
    carbs: null,
    note: null,
    training_type: null,
    work_mode: null,
    had_bowel_movement: false,
    is_cheat_day:   false,
    is_refeed_day:  false,
    is_eating_out:  false,
    is_travel_day:  false,
    is_tanning_day: false,
    is_posing_day:  false,
    leg_flag: false,
    updated_at: "2026-03-01T00:00:00Z",
    ...overrides,
  };
}

/** today から n 日前の日付 (YYYY-MM-DD) を返すシンプルなヘルパー */
function daysAgo(today: string, n: number): string {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d - n);
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

// ─── calcRequiredPacePerTwoWeeks ──────────────────────────────────────────────

describe("calcRequiredPacePerTwoWeeks", () => {
  test("14日で-1kg必要なら kg/2週 = -1.0", () => {
    // 残りKg = 1.0 (current - goal > 0, Cut で減量が必要)
    const result = calcRequiredPacePerTwoWeeks(14, 1.0);
    expect(result).toBeCloseTo(-1.0, 5);
  });

  test("7日で-0.5kg必要なら kg/2週 = -1.0", () => {
    // (0.5 / 7) * 14 = 1.0 → 必要ペースは -1.0 kg/2週
    const result = calcRequiredPacePerTwoWeeks(7, 0.5);
    expect(result).toBeCloseTo(-1.0, 5);
  });

  test("28日で-2kg必要なら kg/2週 = -1.0", () => {
    const result = calcRequiredPacePerTwoWeeks(28, 2.0);
    expect(result).toBeCloseTo(-1.0, 5);
  });

  test("Bulk: 残りKgが負(目標より低い)なら正の必要ペース", () => {
    // current = 70, goal = 72 → remainingKg = -2, 残り14日
    const result = calcRequiredPacePerTwoWeeks(14, -2.0);
    expect(result).toBeCloseTo(2.0, 5);
  });

  test("残り0日なら null を返す", () => {
    expect(calcRequiredPacePerTwoWeeks(0, 1.0)).toBeNull();
  });

  test("残り日数が負なら null を返す", () => {
    expect(calcRequiredPacePerTwoWeeks(-1, 1.0)).toBeNull();
  });

  test("残りKg = 0 なら 0.0 を返す (達成済み)", () => {
    const result = calcRequiredPacePerTwoWeeks(14, 0);
    expect(result).toBeCloseTo(0, 10);
  });

  test("残り1日で-0.1kgなら kg/2週 = -1.4", () => {
    const result = calcRequiredPacePerTwoWeeks(1, 0.1);
    expect(result).toBeCloseTo(-1.4, 5);
  });
});

// ─── calcActualPacePerTwoWeeks ────────────────────────────────────────────────

describe("calcActualPacePerTwoWeeks", () => {
  const today = "2026-03-15";

  test("直近14日の体重が線形に-1kg減少 → kg/2週 ≈ -1.0", () => {
    // 14日で -1kg の線形変化: 14点 (インデックス 0〜13)
    // calcWeightTrend はインデックス基準のため slope = -1/13 per index
    // ×14 = -14/13 ≈ -1.077 kg/2週
    const logs = Array.from({ length: 14 }, (_, i) => ({
      date: daysAgo(today, 13 - i),
      weight: 70 - (i / 13),
    }));
    const result = calcActualPacePerTwoWeeks(logs, today);
    expect(result).not.toBeNull();
    // slope = (-1/13) per index × 14 ≈ -1.077
    expect(result!).toBeCloseTo(-14 / 13, 3);
  });

  test("直近14日の体重が一定 → kg/2週 ≈ 0", () => {
    const logs = Array.from({ length: 14 }, (_, i) => ({
      date: daysAgo(today, 13 - i),
      weight: 70,
    }));
    const result = calcActualPacePerTwoWeeks(logs, today);
    expect(result).not.toBeNull();
    expect(Math.abs(result!)).toBeCloseTo(0, 5);
  });

  test("データが1件のみ → null を返す", () => {
    const logs = [{ date: today, weight: 70 }];
    const result = calcActualPacePerTwoWeeks(logs, today);
    expect(result).toBeNull();
  });

  test("データが空 → null を返す", () => {
    const result = calcActualPacePerTwoWeeks([], today);
    expect(result).toBeNull();
  });

  test("データが2件あれば計算できる", () => {
    // calcWeightTrend は実日数差基準: 2点間の日数で slope を算出
    // daysAgo(today, 13) と today の 2点: weight 70→69 → slope = -1/13 kg/日 × 14 = -14/13 kg/2週
    const logs = [
      { date: daysAgo(today, 13), weight: 70 },
      { date: today, weight: 69 },
    ];
    const result = calcActualPacePerTwoWeeks(logs, today);
    expect(result).not.toBeNull();
    expect(result!).toBeCloseTo(-14 / 13, 5);
  });

  test("直近14日より古いデータは無視される", () => {
    // 15日前のデータは無視、今日から遡る14日分のみ
    // 15日前のデータが含まれる場合と含まれない場合で結果が変わらないことを確認
    const logsWithOld = [
      { date: daysAgo(today, 20), weight: 65 }, // 古すぎて無視
      { date: daysAgo(today, 13), weight: 70 },
      { date: today, weight: 69 },
    ];
    const logsWithoutOld = [
      { date: daysAgo(today, 13), weight: 70 },
      { date: today, weight: 69 },
    ];
    const resultWithOld = calcActualPacePerTwoWeeks(logsWithOld, today);
    const resultWithoutOld = calcActualPacePerTwoWeeks(logsWithoutOld, today);
    expect(resultWithOld).not.toBeNull();
    expect(resultWithoutOld).not.toBeNull();
    // 20日前のデータが無視されるため結果が等しい
    expect(resultWithOld!).toBeCloseTo(resultWithoutOld!, 5);
  });
});

// ─── calcReadiness: weekly_rate_kg_per_2weeks / required_rate_kg_per_2weeks ──

describe("calcReadiness 2週ペースフィールド", () => {
  const today = "2026-03-15";

  function buildLogs(n: number, startWeight: number, slopePerDay: number): DailyLog[] {
    return Array.from({ length: n }, (_, i) => {
      const date = daysAgo(today, n - 1 - i);
      const weight = startWeight + slopePerDay * i;
      return makeDailyLog(date, weight);
    });
  }

  test("weekly_rate_kg_per_2weeks は weekly_rate_kg の 2倍", () => {
    const logs = buildLogs(14, 70, -1 / 13);
    const metrics = calcReadiness(logs, {}, today);
    if (metrics.weekly_rate_kg !== null && metrics.weekly_rate_kg_per_2weeks !== null) {
      expect(metrics.weekly_rate_kg_per_2weeks).toBeCloseTo(metrics.weekly_rate_kg * 2, 5);
    } else {
      // どちらかが null のときは両方 null であること
      expect(metrics.weekly_rate_kg).toBeNull();
      expect(metrics.weekly_rate_kg_per_2weeks).toBeNull();
    }
  });

  test("required_rate_kg_per_2weeks は required_rate_kg_per_week の 2倍", () => {
    const logs = buildLogs(14, 70, -1 / 13);
    const metrics = calcReadiness(
      logs,
      { contest_date: "2026-04-12", goal_weight: 68 },
      today
    );
    if (
      metrics.required_rate_kg_per_week !== null &&
      metrics.required_rate_kg_per_2weeks !== null
    ) {
      expect(metrics.required_rate_kg_per_2weeks).toBeCloseTo(
        metrics.required_rate_kg_per_week * 2,
        5
      );
    } else {
      expect(metrics.required_rate_kg_per_week).toBeNull();
      expect(metrics.required_rate_kg_per_2weeks).toBeNull();
    }
  });

  test("データなし → 2週ペースフィールドは null", () => {
    const metrics = calcReadiness([], {}, today);
    expect(metrics.weekly_rate_kg_per_2weeks).toBeNull();
    expect(metrics.required_rate_kg_per_2weeks).toBeNull();
  });

  test("大会日未設定 → required_rate_kg_per_2weeks は null", () => {
    const logs = buildLogs(14, 70, -1 / 13);
    const metrics = calcReadiness(logs, { goal_weight: 68 }, today);
    expect(metrics.required_rate_kg_per_2weeks).toBeNull();
  });
});

// ─── calcGoalReachDate ────────────────────────────────────────────────────────

describe("calcGoalReachDate", () => {
  const today = "2026-03-15";

  // ── no_data ──
  test("weight7dAvg が null → status=no_data, label='—'", () => {
    const r = calcGoalReachDate(null, -0.1, 68.0, today);
    expect(r.status).toBe("no_data");
    expect(r.date).toBeNull();
    expect(r.label).toBe("—");
  });

  test("goalWeight が null → status=no_data, label='—'", () => {
    const r = calcGoalReachDate(70.0, -0.1, null, today);
    expect(r.status).toBe("no_data");
    expect(r.date).toBeNull();
    expect(r.label).toBe("—");
  });

  // ── achieved ──
  test("|gap| < 0.2 → status=achieved (7日平均が目標に到達済み)", () => {
    const r = calcGoalReachDate(68.05, -0.1, 68.0, today);
    expect(r.status).toBe("achieved");
    expect(r.label).toBe("達成済み ✓");
    expect(r.date).toBeNull();
  });

  test("gap = 0 → status=achieved", () => {
    const r = calcGoalReachDate(68.0, -0.1, 68.0, today);
    expect(r.status).toBe("achieved");
  });

  test("未達で傾きを算出できない場合は停滞と判断しない", () => {
    const r = calcGoalReachDate(70.0, null, 68.0, today);
    expect(r.status).toBe("no_data");
    expect(r.label).toBe("—");
  });

  test("slopePerDay = 0 → status=stalled", () => {
    const r = calcGoalReachDate(70.0, 0, 68.0, today);
    expect(r.status).toBe("stalled");
  });

  test("Cut: gap > 0 なのに slope >= 0 → status=stalled", () => {
    // 体重が目標より上なのに増量中
    const r = calcGoalReachDate(71.0, 0.05, 68.0, today);
    expect(r.status).toBe("stalled");
  });

  test("Bulk: gap < 0 なのに slope <= 0 → status=stalled", () => {
    // 体重が目標より下なのに減量中
    const r = calcGoalReachDate(65.0, -0.05, 68.0, today, "Bulk");
    expect(r.status).toBe("stalled");
  });

  test("daysNeeded > 730 → status=stalled (現実的でない到達日)", () => {
    // gap = 1.0 kg, slope = -0.001 kg/day → daysNeeded = 1000日
    const r = calcGoalReachDate(69.0, -0.001, 68.0, today);
    expect(r.status).toBe("stalled");
  });

  // ── projected ──
  test("Cut: 14日後に到達するペース → status=projected, 日付が正しい", () => {
    // gap = 70 - 68 = 2.0, slopePerDay = -2/14 ≈ -0.1429 → daysNeeded = 14
    const slope = -2 / 14;
    const r = calcGoalReachDate(70.0, slope, 68.0, today);
    expect(r.status).toBe("projected");
    expect(r.date).toBe("2026-03-29"); // today + 14日
    expect(r.label).toBe("2026-03-29");
  });

  test("Cut: 7日後に到達するペース → status=projected", () => {
    // gap = 1.0, slope = -1/7 → daysNeeded = 7
    const r = calcGoalReachDate(69.0, -1 / 7, 68.0, today);
    expect(r.status).toBe("projected");
    expect(r.date).toBe("2026-03-22"); // today + 7日
    expect(r.label).toBe("2026-03-22");
  });

  test("Bulk: 目標より低く増量中 → status=projected", () => {
    // gap = 65 - 70 = -5, slope = +0.357 ≈ 5/14 → daysNeeded = 14
    const r = calcGoalReachDate(65.0, 5 / 14, 70.0, today, "Bulk");
    expect(r.status).toBe("projected");
    expect(r.date).toBe("2026-03-29");
  });
});

// ─── calcReadiness: 大会直前ガード (PACE_CALC_MIN_DAYS) ──────────────────────

describe("calcReadiness 大会直前ガード", () => {
  const today = "2026-03-15";

  function buildLogs(n: number): DailyLog[] {
    return Array.from({ length: n }, (_, i) => {
      const date = daysAgo(today, n - 1 - i);
      return makeDailyLog(date, 70 - i * 0.05);
    });
  }

  test("PACE_CALC_MIN_DAYS 定数は 7", () => {
    expect(PACE_CALC_MIN_DAYS).toBe(7);
  });

  test("days_to_contest = 1 → required_rate は null (非現実的なペースを出さない)", () => {
    const logs = buildLogs(14);
    const metrics = calcReadiness(
      logs,
      { contest_date: daysAgo(today, -1), goal_weight: 68 }, // 明日
      today
    );
    expect(metrics.required_rate_kg_per_week).toBeNull();
    expect(metrics.required_rate_kg_per_2weeks).toBeNull();
  });

  test("days_to_contest = 3 → required_rate は null", () => {
    const logs = buildLogs(14);
    const metrics = calcReadiness(
      logs,
      { contest_date: daysAgo(today, -3), goal_weight: 68 },
      today
    );
    expect(metrics.required_rate_kg_per_week).toBeNull();
    expect(metrics.required_rate_kg_per_2weeks).toBeNull();
  });

  test("days_to_contest = 6 (PACE_CALC_MIN_DAYS - 1) → required_rate は null", () => {
    const logs = buildLogs(14);
    const metrics = calcReadiness(
      logs,
      { contest_date: daysAgo(today, -6), goal_weight: 68 },
      today
    );
    expect(metrics.required_rate_kg_per_week).toBeNull();
    expect(metrics.required_rate_kg_per_2weeks).toBeNull();
  });

  test("days_to_contest = 7 (PACE_CALC_MIN_DAYS) → required_rate は非 null", () => {
    const logs = buildLogs(14);
    const metrics = calcReadiness(
      logs,
      { contest_date: daysAgo(today, -7), goal_weight: 68 },
      today
    );
    // 7日 = 1週間 → weeksLeft = 1, required = (68 - current) / 1
    expect(metrics.required_rate_kg_per_week).not.toBeNull();
    expect(metrics.required_rate_kg_per_2weeks).not.toBeNull();
  });

  test("days_to_contest = 14 → required_rate は通常通り計算される", () => {
    const logs = buildLogs(14);
    const metrics = calcReadiness(
      logs,
      { contest_date: daysAgo(today, -14), goal_weight: 68 },
      today
    );
    expect(metrics.required_rate_kg_per_week).not.toBeNull();
    // current ≈ 70 - 13*0.05 = 69.35, goal = 68 → remaining ≈ 1.35
    // weeks = 14/7 = 2 → required ≈ -1.35/2 ≈ -0.675 kg/週
    expect(metrics.required_rate_kg_per_week).toBeCloseTo(-1.35 / 2, 1);
  });
});

// ─── calcGoalStatus ───────────────────────────────────────────────────────────

describe("calcGoalStatus", () => {
  // ── contest_imminent ──
  test("daysToContest = 0 (大会当日) → deadline_today", () => {
    expect(calcGoalStatus(-1.0, -1.0, 2.0, 0)).toBe("deadline_today");
  });

  test("daysToContest = 1 → contest_imminent", () => {
    expect(calcGoalStatus(-1.0, -1.0, 2.0, 1)).toBe("contest_imminent");
  });

  test("daysToContest = 3 → contest_imminent", () => {
    expect(calcGoalStatus(-1.0, -1.0, 2.0, 3)).toBe("contest_imminent");
  });

  test("daysToContest = PACE_CALC_MIN_DAYS - 1 = 6 → contest_imminent", () => {
    expect(calcGoalStatus(-1.0, -1.0, 2.0, PACE_CALC_MIN_DAYS - 1)).toBe("contest_imminent");
  });

  test("daysToContest = PACE_CALC_MIN_DAYS = 7 → contest_imminent にならない", () => {
    const result = calcGoalStatus(-1.0, -1.0, 2.0, PACE_CALC_MIN_DAYS);
    expect(result).not.toBe("contest_imminent");
  });

  test("daysToContest = 14 → contest_imminent にならない", () => {
    const result = calcGoalStatus(-1.0, -1.0, 2.0, 14);
    expect(result).not.toBe("contest_imminent");
  });

  // 目標達成済みなら days < PACE_CALC_MIN_DAYS でも achieved を優先
  test("残り3日 + 目標達成済み → achieved (contest_imminent より優先)", () => {
    expect(calcGoalStatus(-0.1, -1.0, 0.1, 3)).toBe("achieved");
  });

  // ── no_contest ──
  test("daysToContest が null → no_contest", () => {
    expect(calcGoalStatus(-1.0, -1.0, 2.0, null)).toBe("no_contest");
  });

  test("daysToContest が負 (過去) → deadline_ended", () => {
    expect(calcGoalStatus(-1.0, -1.0, 2.0, -1)).toBe("deadline_ended");
  });

  // ── 通常ケース ──
  test("ratio >= 1.0 → on_track", () => {
    // actual = -1.2, required = -1.0 → ratio = 1.2 ≥ 1.0
    expect(calcGoalStatus(-1.2, -1.0, 2.0, 30)).toBe("on_track");
  });

  test("ratio 0.5〜1.0 → adjust", () => {
    // actual = -0.6, required = -1.0 → ratio = 0.6
    expect(calcGoalStatus(-0.6, -1.0, 2.0, 30)).toBe("adjust");
  });

  test("ratio < 0.5 → behind", () => {
    // actual = -0.3, required = -1.0 → ratio = 0.3
    expect(calcGoalStatus(-0.3, -1.0, 2.0, 30)).toBe("behind");
  });

  test("required = null かつ days >= PACE_CALC_MIN_DAYS → unknown", () => {
    expect(calcGoalStatus(-1.0, null, 2.0, 30)).toBe("unknown");
  });
});

// ─── 残り週数 (daysLeft / 7) の表示値 ────────────────────────────────────────

describe("残り週数の計算", () => {
  /**
   * KpiCards の表示ロジック: (daysLeft / 7).toFixed(1)
   * KpiCards はコンポーネントのためここでは純計算のみ検証する。
   */
  function weeksLeftStr(daysLeft: number): string {
    return (daysLeft / 7).toFixed(1);
  }

  test("残り14日なら 2.0週と表示される", () => {
    expect(weeksLeftStr(14)).toBe("2.0");
  });

  test("残り7日なら 1.0週と表示される", () => {
    expect(weeksLeftStr(7)).toBe("1.0");
  });

  test("残り1日なら 0.1週と表示される", () => {
    expect(weeksLeftStr(1)).toBe("0.1");
  });

  test("残り10日なら 1.4週と表示される (小数点1桁切捨て)", () => {
    // 10/7 = 1.4285... → toFixed(1) = "1.4"
    expect(weeksLeftStr(10)).toBe("1.4");
  });

  test("残り0日: KpiCards では週数を表示しない (weeksLeft = null)", () => {
    // KpiCards 内 weeksLeft = daysLeft > 0 ? ... : null
    const daysLeft = 0;
    const weeksLeft = daysLeft > 0 ? (daysLeft / 7).toFixed(1) : null;
    expect(weeksLeft).toBeNull();
  });
});

describe("現在体重の基準日", () => {
  it.each([
    ["2026-08-30", "2026-08-31"],
    ["2026-08-31", "2026-09-01"],
    ["2026-12-31", "2027-01-01"],
  ])("%s の時点では翌日を実測に含めない", (today, next) => {
    const logs = [makeDailyLog(today, 70), makeDailyLog(next, 66)];
    expect(calcReadiness(logs, {}, today).current_weight).toBe(70);
    expect(calcReadiness(logs, {}, next).current_weight).toBe(66);
    expect(calcReadiness(logs, {}, today).current_weight_date).toBe(today);
    expect(calcReadiness(logs.slice(1), {}, today).current_weight_date).toBeNull();
    expect(calcReadiness([...logs, makeDailyLog("2027-01-02", null)], {}, "2027-01-02").current_weight_date).toBe(next);
    expect(calcReadiness(logs.slice(1), {}, today).current_weight).toBeNull();
    expect(calcReadiness([...logs, makeDailyLog("2027-01-02", null)], {}, "2027-01-02").current_weight).toBe(66);
  });
});

it.each([0.09, 0.10, 0.15, 0.20, 0.21, -0.09, -0.10, -0.15, -0.20, -0.21, -1])(
  "減量の到達予定とナビは丸め前の差 %f kg に同じ減量方向の到達基準を使う", (gap) => {
    const reached = gap < 0.2;
    expect(calcGoalStatus(0, -0.1, gap, 7) === "achieved").toBe(reached);
    expect(calcGoalReachDate(70 + gap, 0, 70, "2026-08-30").status === "achieved").toBe(reached);
  },
);
