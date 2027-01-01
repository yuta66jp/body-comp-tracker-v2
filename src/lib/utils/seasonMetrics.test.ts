import { formatMetric, metricDifference, seasonMetrics } from "./seasonMetrics";

const cut = { phase: "Cut", startWeight: 78.6, targetWeight: 68 } as const;
const bulk = { phase: "Bulk", startWeight: 70, targetWeight: 74 } as const;

describe("seasonMetrics", () => {
  it("基準が重くても目標までの距離は小さい例を、指標別に同じ向きで比較する", () => {
    const a = seasonMetrics(cut, 70.8);
    const b = seasonMetrics({ ...cut, startWeight: 77.8, targetWeight: 67 }, 70);
    expect(a.change).toBeCloseTo(-7.8);
    expect(a.left).toBeCloseTo(2.8);
    expect(b.left).toBe(3);
    expect(a.goalStatus).toBe("remaining");
    expect(formatMetric(metricDifference(a.weight, b.weight), true)).toBe("+0.8");
    expect(formatMetric(metricDifference(a.left, b.left), true)).toBe("−0.2");
    expect(formatMetric(metricDifference(b.left, a.left), true)).toBe("+0.2");
    expect(formatMetric(metricDifference(a.change, b.change), true)).toBe("0.0");
  });

  it.each([[79.1, "reached"], [79.2, "remaining"], [78.8, "exceeded"], [78, "exceeded"]] as const)(
    "減量時は平均%s kgの目標帯と到達方向をホームに合わせる", (avg, status) => {
      expect(seasonMetrics({ ...cut, targetWeight: 79 }, avg).goalStatus).toBe(status);
    });

  it("増量では開始からの増加と目標までの残りを分ける", () => {
    const progress = seasonMetrics(bulk, 71.8);
    expect(progress.change).toBeCloseTo(1.8);
    expect(progress.left).toBeCloseTo(2.2);
    expect(progress.goalStatus).toBe("remaining");
  });

  it.each([[bulk, 74.3], [cut, 67.7]] as const)("到達後に負の距離を正の残りと扱わない", (season, average) => {
    const exact = seasonMetrics(season, season.targetWeight);
    expect(exact.left).toBe(0);
    expect(exact.goalStatus).toBe("reached");
    const past = seasonMetrics(season, average);
    expect(past.left).toBeCloseTo(-0.3);
    expect(past.goalStatus).toBe("exceeded");
    expect(formatMetric(past.left)).toBe("−0.3");
  });

  it("目標未設定でも体重と開始比は使え、実測なしでは各指標を算出しない", () => {
    const noGoal = seasonMetrics({ ...cut, targetWeight: null }, 70);
    expect(noGoal).toMatchObject({ weight: 70, left: null, goalStatus: "unknown" });
    expect(noGoal.change).toBeCloseTo(-8.6);
    expect(seasonMetrics(bulk, null)).toEqual({
      weight: null, change: null, left: null, goalStatus: "unknown",
    });
    expect(metricDifference(2, null)).toBeNull();
    expect(metricDifference(null, 2)).toBeNull();
    expect(formatMetric(null)).toBe("—");
  });

  it("計算値は丸めず、表示で負のゼロを避けて小数1桁にそろえる", () => {
    const raw = 70 + 1 / 3;
    expect(seasonMetrics(cut, raw).weight).toBe(raw);
    expect(formatMetric(raw)).toBe("70.3");
    expect(formatMetric(-0.049, true)).toBe("0.0");
    expect(formatMetric(metricDifference(70.05, 70), true)).toBe("+0.1");
    expect(formatMetric(metricDifference(70, 70.05), true)).toBe("−0.1");
    expect(seasonMetrics(bulk, 73.99).goalStatus).toBe("reached");
    expect(formatMetric(Number.NaN)).toBe("—");
  });
});
