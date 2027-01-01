import { calcMacroKpi, calcDailyMacro, calcMacroDiff, calcPfcKcalRatio } from "./calcMacro";
import type { MacroPeriodStats, MacroTargets } from "./calcMacro";
import type { DailyLog } from "@/lib/supabase/types";

function makeLog(log_date: string, overrides: Partial<DailyLog> = {}): DailyLog {
  return {
    id:                "test-id",
    log_date,
    weight: 65.0,
    calories: 2000,
    protein: 150,
    fat: 50,
    carbs: 200,
    created_at:        null,
    note: null,
    is_cheat_day:      false,
    is_refeed_day:     false,
    is_eating_out:     false,
    is_travel_day:     false,
    is_tanning_day:    false,
    is_posing_day:     false,
    had_bowel_movement: false,
    training_type:     null,
    work_mode:          null,
    leg_flag:           null,
    updated_at:         "2026-03-01T00:00:00Z",
    ...overrides,
  };
}

describe("calcMacroKpi", () => {
  it("部分記録・入力中・体重だけの日を区別し、同日のPFCだけで換算する", () => {
    const rows = [
      makeLog("2026-12-24", { calories: 1892, protein: 128, fat: 68, carbs: 192 }),
      makeLog("2026-12-25", { calories: 2080, protein: null, fat: null, carbs: null, nutrition_status: "confirmed" }),
      makeLog("2026-12-26", { calories: 2046, protein: 142, fat: 62, carbs: 230, nutrition_status: "confirmed" }),
      makeLog("2026-12-27", { calories: null }),
      makeLog("2026-12-28", { calories: 2080, protein: 158, fat: 52, carbs: 245, nutrition_status: "confirmed" }),
      makeLog("2026-12-29", { calories: 2043, protein: 132, fat: 75, carbs: 210, nutrition_status: "confirmed" }),
      makeLog("2026-12-30", { calories: 620, nutrition_status: "draft" }),
    ].map(d => ({ ...d, weight: 72 }));
    const { weekly } = calcMacroKpi(rows, "2026-12-30");
    expect(weekly).toMatchObject({
      samples: { calories: 5, protein: 4, fat: 4, carbs: 4 }, mealDays: { confirmed: 4, legacy: 1, draft: 1 },
      pfcDays: 4, avgCalories: 2028.2, avgProtein: 140, avgFat: 64.25, avgCarbs: 219.25, avgWeight: 72, weightDays: 7,
      pfcRatio: { totalKcal: 2015.25, proteinPct: 28, fatPct: 29, carbsPct: 43 },
    });
    rows[6]!.calories = 2000;
    expect(calcMacroKpi(rows, "2026-12-30").weekly).toEqual(weekly);
  });

  it("別の日の部分記録を合成せず、揃った日は熱量で重み付けする", () => {
    const rows = [
      makeLog("2026-12-25", { protein: 0, fat: null, carbs: null }),
      makeLog("2026-12-26", { protein: null, fat: 10, carbs: null }),
      makeLog("2026-12-27", { protein: null, fat: null, carbs: 20 }),
    ];
    const { weekly } = calcMacroKpi(rows, "2026-12-30");
    expect(weekly).toMatchObject({ pfcDays: 0, avgProtein: 0, avgFat: 10, avgCarbs: 20 });
    expect(calcPfcKcalRatio(weekly)).toBeNull();
    rows.push(makeLog("2026-12-28", { protein: 100, fat: 0, carbs: 0 }),
      makeLog("2026-12-29", { protein: 0, fat: 0, carbs: 25 }),
      makeLog("2026-12-30", { protein: 0, fat: 0, carbs: 0 }));
    expect(calcMacroKpi(rows, "2026-12-30").weekly).toMatchObject({
      pfcDays: 2, pfcRatio: { totalKcal: 250, proteinPct: 80, fatPct: 0, carbsPct: 20 },
    });
  });

  it("年をまたぐ7暦日に限定し、食事の欠測と個別0g、体重のみの日を区別する", () => {
    const logs = [
      makeLog("2025-12-20", { weight: 90, calories: 3000 }),
      makeLog("2025-12-21", { weight: 70, calories: 2600 }),
      makeLog("2025-12-27", { weight: 70, calories: 2800 }),
      makeLog("2025-12-28", { weight: 71, protein: 0, fat: null }),
      makeLog("2026-01-02", { weight: 72, calories: 0, protein: 100 }),
      makeLog("2026-01-03", { weight: 71, protein: 80, fat: 50 }),
      makeLog("2026-01-04", { weight: 90, calories: 3000 }),
    ];
    const kpi = calcMacroKpi(logs, "2026-01-03");
    expect(kpi.weekly).toMatchObject({ days: 2, avgCalories: 2000, avgProtein: 40, avgFat: 50 });
    expect(kpi.prevWeekly).toMatchObject({ days: 2, avgCalories: 2700 });
    expect(kpi.weightChangeRate).toBeCloseTo(((71 + 72 + 71) / 3 - 70) / 70 * 100);
  });

  it("今週に食事記録がなければ以前の値や0で補わない", () => {
    const kpi = calcMacroKpi([makeLog("2026-12-22")], "2026-12-29");
    expect(kpi.weekly).toMatchObject({ avgCalories: null, days: 0 });
    expect(kpi.prevWeekly.days).toBe(1);
    expect(kpi.weightChangeRate).toBeNull();
    expect(calcPfcKcalRatio(kpi.weekly)).toBeNull();
  });

  it("増量中だけシーズン所属と計画開始日の両方で週次集計を限定する", () => {
    const active = { id: 1, startDate: "2026-12-01", monthlyPlanStartDate: "2026-12-28" };
    const logs = [
      makeLog("2026-12-22", { season_id: 1 }),
      makeLog("2026-12-26", { season_id: null }),
      makeLog("2026-12-27", { season_id: 1 }),
      makeLog("2026-12-28", { season_id: 2 }),
      makeLog("2026-12-29", { season_id: 1, calories: 2300 }),
    ];
    const bulk = calcMacroKpi(logs, "2026-12-29", { ...active, phase: "Bulk" });
    expect(bulk.weekly).toMatchObject({ days: 1, avgCalories: 2300 });
    expect(bulk.prevWeekly.days).toBe(0);
    expect(bulk.monthly.days).toBe(5);
    const data = calcDailyMacro(logs, 3, "2026-12-29", { ...active, phase: "Bulk" });
    expect(data.map(d => d.excluded)).toEqual(["増量開始前", "シーズン対象外", null]);
    expect(data.map(d => d.eligible)).toEqual([false, false, true]);
    expect(bulk.weightChangeRate).toBeNull();
    const cut = calcMacroKpi(logs, "2026-12-29", { ...active, phase: "Cut" });
    expect(cut.weekly.days).toBe(4);
    expect(cut.prevWeekly.days).toBe(1);
    expect(cut.weekly).toEqual(calcMacroKpi(logs, "2026-12-29").weekly);
  });

  it("空配列を渡しても安全に null を返す", () => {
    const kpi = calcMacroKpi([], "2026-03-07");
    expect(kpi.weekly.avgCalories).toBeNull();
    expect(kpi.weightChangeRate).toBeNull();
    expect(kpi.proteinRatio).toBeNull();
  });

  it("7日平均カロリーが正しく計算される", () => {
    const logs = Array.from({ length: 7 }, (_, i) =>
      makeLog(`2026-03-0${i + 1}`, { calories: 2000 + i * 100 })
    );
    const kpi = calcMacroKpi(logs, "2026-03-07");
    // (2000 + 2100 + 2200 + 2300 + 2400 + 2500 + 2600) / 7 = 2300
    expect(kpi.weekly.avgCalories).toBeCloseTo(2300, 1);
  });

  it("PFC由来の熱量を分母とし、記録カロリーを保持する", () => {
    // 600 + 450 + 800 = 1,850 kcal
    const logs = Array.from({ length: 7 }, (_, i) =>
      makeLog(`2026-03-0${i + 1}`, { protein: 150, calories: 2000 })
    );
    const kpi = calcMacroKpi(logs, "2026-03-07");
    expect(kpi.weekly.avgCalories).toBe(2000);
    expect(kpi.proteinRatio).toBe(33);
    expect(calcPfcKcalRatio(kpi.weekly)).toEqual({
      proteinKcal: 600, fatKcal: 450, carbsKcal: 800, totalKcal: 1850,
      proteinPct: 33, fatPct: 24, carbsPct: 43,
    });
  });

  it("週次体重変化率が正しく計算される", () => {
    const prev7 = Array.from({ length: 7 }, (_, i) =>
      makeLog(`2026-02-2${i + 2}`, { weight: 66.0 }) // 直近の1〜7日前
    );
    // 日付に注意: 2〜8日前
    const last7 = Array.from({ length: 7 }, (_, i) =>
      makeLog(`2026-03-0${i + 1}`, { weight: 65.0 })
    );
    const kpi = calcMacroKpi([...prev7, ...last7], "2026-03-07");
    // (65 - 66) / 66 * 100 = -1.515...%
    expect(kpi.weightChangeRate).toBeLessThan(0);
  });

  it("前週の体重がない場合 weightChangeRate が null になる", () => {
    const logs = [makeLog("2026-03-08", { weight: 65.0 })];
    const kpi = calcMacroKpi(logs, "2026-03-08");
    expect(kpi.weightChangeRate).toBeNull();
  });

  it("calories が null の行はカロリー平均の計算から除外される", () => {
    const logs = [
      makeLog("2026-03-01", { calories: null }),
      makeLog("2026-03-02", { calories: 2000 }),
      makeLog("2026-03-03", { calories: null }),
      makeLog("2026-03-04", { calories: 2000 }),
      makeLog("2026-03-05", { calories: null }),
      makeLog("2026-03-06", { calories: 2000 }),
      makeLog("2026-03-07", { calories: 2000 }),
    ];
    const kpi = calcMacroKpi(logs, "2026-03-07");
    expect(kpi.weekly.avgCalories).toBeCloseTo(2000, 1);
  });

  it("calories = null / 0 は未記録として平均と記録日数から除外される", () => {
    const logs = [
      makeLog("2026-03-01", { calories: null, protein: null, fat: null, carbs: null }),
      makeLog("2026-03-02", { calories: 0, protein: 0, fat: 0, carbs: 0 }),
      makeLog("2026-03-03", { calories: 3000 }),
      makeLog("2026-03-04", { calories: null, protein: null, fat: null, carbs: null }),
      makeLog("2026-03-05", { calories: 1000 }),
      makeLog("2026-03-06", { calories: null, protein: null, fat: null, carbs: null }),
      makeLog("2026-03-07", { calories: 2000 }),
    ];
    const kpi = calcMacroKpi(logs, "2026-03-07");
    expect(kpi.weekly.avgCalories).toBeCloseTo(2000, 1);
    expect(kpi.weekly.days).toBe(3);
  });

  it("全て calories = null なら avgCalories = null を返す", () => {
    const logs = Array.from({ length: 7 }, (_, i) =>
      makeLog(`2026-03-0${i + 1}`, { calories: null })
    );
    const kpi = calcMacroKpi(logs, "2026-03-07");
    expect(kpi.weekly.avgCalories).toBeNull();
  });
});

describe("calcDailyMacro", () => {
  it.each([[7, "2026-12-24"], [14, "2026-12-17"], [30, "2026-12-01"], [60, "2026-11-01"]] as const)(
    "%i暦日は疎な記録でも両端と空白を維持する", (days, start) => {
      const logs = ["2026-10-31", "2026-12-27", "2026-12-30", "2026-12-31"].map(date => makeLog(date));
      const data = calcDailyMacro(logs, days, "2026-12-30");
      expect(data).toHaveLength(days);
      expect(data[0]?.fullDate).toBe(start);
      expect(data.at(-2)?.calories).toBeNull();
      expect(data.filter(d => d.calories !== null).map(d => d.fullDate)).toEqual(["2026-12-27", "2026-12-30"]);
    }
  );

  it.each([["2024-03-01", "2024-02-29"], ["2027-01-01", "2026-12-31"]])("古い行だけでも%sの前日を正しく補う", (end, start) => {
    const data = calcDailyMacro([makeLog("2023-01-01")], 2, end);
    expect(data.map(d => d.fullDate)).toEqual([start, end]);
    expect(data.every(d => d.calories === null)).toBe(true);
  });

  it("直近 N 日を返す", () => {
    const logs = Array.from({ length: 40 }, (_, i) => {
      const d = new Date(2026, 0, i + 1);
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      return makeLog(`2026-${mm}-${dd}`);
    });
    const result = calcDailyMacro(logs, 30, "2026-02-09");
    expect(result).toHaveLength(30);
  });

  it("null と calories = 0 の栄養素は未記録のまま返す", () => {
    const logs = [
      makeLog("2026-03-07", { calories: 0, protein: 0, fat: 0, carbs: 0 }),
      makeLog("2026-03-08", { calories: null, protein: null, fat: null, carbs: null }),
    ];
    const result = calcDailyMacro(logs, 2, "2026-03-08");
    expect(result[0]!.calories).toBeNull();
    expect(result[0]!.protein).toBeNull();
    expect(result[1]!.calories).toBeNull();
  });

  it("食事記録がある場合は P/F/C の個別 0 を保持する", () => {
    const result = calcDailyMacro([
      makeLog("2026-03-08", { calories: 1800, protein: 150, fat: 0, carbs: 200 }),
    ], 1, "2026-03-08");
    expect(result[0]).toMatchObject({ calories: 1800, protein: 150, fat: 0, carbs: 200 });
  });
});

// ════════════════════════════════════════════════════════════════════════════
// calcMacroDiff
// ════════════════════════════════════════════════════════════════════════════

describe("calcMacroDiff", () => {
  const actual: MacroPeriodStats = {
    avgCalories: 1850,
    avgProtein:  145,
    avgFat:      55,
    avgCarbs:    210,
    days: 7,
  };

  it("差分 = 実績 - 目標 (kcal)", () => {
    const targets: MacroTargets = { calories: 2000, protein: null, fat: null, carbs: null };
    const diff = calcMacroDiff(actual, targets);
    expect(diff.calories).toBe(-150); // 1850 - 2000
  });

  it("差分 = 実績 - 目標 (g)", () => {
    const targets: MacroTargets = { calories: null, protein: 150, fat: 50, carbs: 200 };
    const diff = calcMacroDiff(actual, targets);
    expect(diff.protein).toBe(-5);   // 145 - 150
    expect(diff.fat).toBe(5);        // 55 - 50
    expect(diff.carbs).toBe(10);     // 210 - 200
  });

  it("目標が null なら差分も null", () => {
    const targets: MacroTargets = { calories: null, protein: null, fat: null, carbs: null };
    const diff = calcMacroDiff(actual, targets);
    expect(diff.calories).toBeNull();
    expect(diff.protein).toBeNull();
  });

  it("実績が null なら差分も null", () => {
    const noData: MacroPeriodStats = { avgCalories: null, avgProtein: null, avgFat: null, avgCarbs: null, days: 0 };
    const targets: MacroTargets = { calories: 2000, protein: 150, fat: 50, carbs: 200 };
    const diff = calcMacroDiff(noData, targets);
    expect(diff.calories).toBeNull();
    expect(diff.protein).toBeNull();
  });

  it("差分はゼロになりうる", () => {
    const targets: MacroTargets = { calories: 1850, protein: 145, fat: 55, carbs: 210 };
    const diff = calcMacroDiff(actual, targets);
    expect(diff.calories).toBe(0);
    expect(diff.protein).toBe(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// calcPfcKcalRatio
// ════════════════════════════════════════════════════════════════════════════

describe("calcPfcKcalRatio", () => {
  it.each([
    [225, 60, 0, 63, 37, 0],
    [150, 60, 240, 28, 26, 46],
    [0, 0, 0.1, 0, 0, 100],
  ])("P=%i F=%i C=%f の熱量比を合計100%%で配分する", (p, f, c, proteinPct, fatPct, carbsPct) => {
    expect(calcPfcKcalRatio({
      avgProtein: p, avgFat: f, avgCarbs: c, avgCalories: null, days: 1,
    })).toMatchObject({ proteinPct, fatPct, carbsPct });
  });

  it("P=150g F=50g C=200g → 正しい kcal と比率を返す", () => {
    const stats: MacroPeriodStats = {
      avgCalories: 2000, avgProtein: 150, avgFat: 50, avgCarbs: 200, days: 7,
    };
    const ratio = calcPfcKcalRatio(stats);
    expect(ratio).not.toBeNull();
    // P: 150*4=600, F: 50*9=450, C: 200*4=800, total=1850
    expect(ratio!.proteinKcal).toBe(600);
    expect(ratio!.fatKcal).toBe(450);
    expect(ratio!.carbsKcal).toBe(800);
    expect(ratio!.totalKcal).toBe(1850);
    expect(ratio!.proteinPct + ratio!.fatPct + ratio!.carbsPct).toBe(100);
  });

  it("P/F/C のいずれかが null → null を返す", () => {
    const stats: MacroPeriodStats = {
      avgCalories: 2000, avgProtein: null, avgFat: 50, avgCarbs: 200, days: 7,
    };
    expect(calcPfcKcalRatio(stats)).toBeNull();
  });

  it("合計 kcal が 0 → null を返す", () => {
    const stats: MacroPeriodStats = {
      avgCalories: 0, avgProtein: 0, avgFat: 0, avgCarbs: 0, days: 7,
    };
    expect(calcPfcKcalRatio(stats)).toBeNull();
  });

  it("P/F/C 比率の合計は必ず 100%", () => {
    // 丸め誤差が出やすい値
    const stats: MacroPeriodStats = {
      avgCalories: 2100, avgProtein: 133, avgFat: 67, avgCarbs: 250, days: 7,
    };
    const ratio = calcPfcKcalRatio(stats);
    expect(ratio).not.toBeNull();
    expect(ratio!.proteinPct + ratio!.fatPct + ratio!.carbsPct).toBe(100);
  });
});

it("月またぎも対象の実績だけを平均し、十進の端数と微量の熱量比を保つ", () => {
  const intake = { calories: 20.8, protein: 0.1, fat: 0, carbs: 0.02, nutrition_status: "confirmed" as const };
  const { weekly } = calcMacroKpi([
    makeLog("2026-12-30", intake),
    makeLog("2026-12-31", intake),
    makeLog("2027-01-01", intake),
    makeLog("2027-01-02", { ...intake, calories: 21.2, protein: null }),
    makeLog("2027-01-03", { nutrition_status: "draft" }),
    makeLog("2027-01-04", { calories: null }),
    makeLog("2027-01-05", { nutrition_status: "draft" }),
  ], "2027-01-04");
  expect(weekly.samples).toEqual({ calories: 4, protein: 3, fat: 4, carbs: 4 });
  expect(weekly.pfcRatio).toMatchObject({ totalKcal: 0.48, proteinPct: 83, fatPct: 0, carbsPct: 17 });
  expect(calcMacroDiff(weekly, { calories: 21, protein: 0.1, fat: 0, carbs: 0.01 }))
    .toEqual({ calories: -0.1, protein: 0, fat: 0, carbs: 0.01 });
});
