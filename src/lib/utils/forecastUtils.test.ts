import cases from "@/test/ewTrendCases.json";
import { addDaysStr } from "./date";
import { buildForecastMap, calcEwLinearForecast, dailyTrend, buildYAxisConfig, weightZoomAxis } from "./forecastUtils";

// ─── calcEwLinearForecast ─────────────────────────────────────────────────────

/** n 点の SMA7 系列を生成する (slope kg/日, latestDate が最終日) */
function makeSma7(n: number, latestDate: string, valueAtLatest: number, slope: number): Array<{ date: string; value: number }> {
  // 日付を latestDate から逆算してローカル Date を使わず文字列操作で生成
  const result: Array<{ date: string; value: number }> = [];
  for (let i = 0; i < n; i++) {
    // latestDate - (n-1-i) 日
    const daysBack = n - 1 - i;
    const [y, m, d] = latestDate.split("-").map(Number) as [number, number, number];
    const dt = new Date(y, m - 1, d - daysBack);
    const date = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    result.push({ date, value: valueAtLatest + slope * (i - (n - 1)) });
  }
  return result;
}

describe("calcEwLinearForecast", () => {
  const latestLogDate = "2026-03-15";

  it("SMA7 が 1 件以下のとき空配列を返す", () => {
    expect(calcEwLinearForecast([], latestLogDate)).toEqual([]);
    const single = [{ date: latestLogDate, value: 70.0 }];
    expect(calcEwLinearForecast(single, latestLogDate)).toEqual([]);
  });

  it("デフォルトで 14 件の予測を返す", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    const result = calcEwLinearForecast(sma7, latestLogDate);
    expect(result).toHaveLength(14);
  });

  it("horizonDays を指定した件数の予測を返す", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    expect(calcEwLinearForecast(sma7, latestLogDate, 7)).toHaveLength(7);
  });

  it("horizonDays=30 で 30 件の予測を返す", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    const result = calcEwLinearForecast(sma7, latestLogDate, 30);
    expect(result).toHaveLength(30);
    expect(result[29]!.date).toBe("2026-04-14");
  });

  it("latestLogDate の翌日から始まる", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    const result = calcEwLinearForecast(sma7, latestLogDate);
    expect(result[0]!.date).toBe("2026-03-16");
  });

  it("14 件目が latestLogDate + 14 日の日付になる", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    const result = calcEwLinearForecast(sma7, latestLogDate);
    expect(result[13]!.date).toBe("2026-03-29");
  });

  it("一定 SMA7 では一定値を予測する", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    const result = calcEwLinearForecast(sma7, latestLogDate);
    for (const p of result) {
      expect(p.value).toBeCloseTo(70.0, 4);
    }
  });

  it("下降トレンドでは予測値が latestLogDate 時点の SMA7 より低くなる", () => {
    // slope = -0.05 kg/日 の下降トレンド
    const sma7 = makeSma7(20, latestLogDate, 70.0, -0.05);
    const result = calcEwLinearForecast(sma7, latestLogDate, 7);
    expect(result[6]!.value).toBeLessThan(70.0);
  });

  it("上昇トレンドでは予測値が latestLogDate 時点の SMA7 より高くなる", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.05);
    const result = calcEwLinearForecast(sma7, latestLogDate, 7);
    expect(result[6]!.value).toBeGreaterThan(70.0);
  });

  it("SMA7 が 30 件を超える場合でも直近 30 件を使って予測できる", () => {
    const sma7 = makeSma7(50, latestLogDate, 70.0, -0.02);
    const result = calcEwLinearForecast(sma7, latestLogDate);
    expect(result).toHaveLength(14);
    // 下降トレンドなので予測値が下がっていること
    expect(result[13]!.value).toBeLessThan(70.0);
  });

  // ── 非有限値ガード ────────────────────────────────────────────────────────────

  it("value に NaN を含む場合は空配列を返す", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    sma7[10]!.value = NaN;
    expect(calcEwLinearForecast(sma7, latestLogDate)).toEqual([]);
  });

  it("value に Infinity を含む場合は空配列を返す", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    sma7[5]!.value = Infinity;
    expect(calcEwLinearForecast(sma7, latestLogDate)).toEqual([]);
  });

  it("value に -Infinity を含む場合は空配列を返す", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, 0.0);
    sma7[5]!.value = -Infinity;
    expect(calcEwLinearForecast(sma7, latestLogDate)).toEqual([]);
  });

  it("正常系: 返り値の全 value が有限値である", () => {
    const sma7 = makeSma7(20, latestLogDate, 70.0, -0.05);
    const result = calcEwLinearForecast(sma7, latestLogDate);
    expect(result.length).toBeGreaterThan(0);
    for (const p of result) {
      expect(Number.isFinite(p.value)).toBe(true);
    }
  });
});

describe("buildForecastMap", () => {
  const predictions = [
    { ds: "2026-03-15", yhat: 68.0 }, // 最終実測日当日
    { ds: "2026-03-16", yhat: 67.8 }, // 翌日 (gap 開始)
    { ds: "2026-03-17", yhat: 67.6 }, // gap
    { ds: "2026-03-18", yhat: 67.4 }, // gap
    { ds: "2026-03-21", yhat: 67.0 }, // 今日 (gap 末尾)
    { ds: "2026-03-22", yhat: 66.8 }, // 未来
    { ds: "2026-03-23", yhat: 66.6 }, // 未来
  ];

  it("最終実測日当日の予測は含めない（actual ドットと重複させない）", () => {
    const map = buildForecastMap(predictions, "2026-03-15");
    expect(map.has("2026-03-15")).toBe(false);
  });

  it("最終実測日が数日前のとき、ギャップ期間の予測を全て含む", () => {
    // regression: 旧実装 (p.ds >= today) では gap 期間の予測が非表示になっていた
    const map = buildForecastMap(predictions, "2026-03-15");
    expect(map.has("2026-03-16")).toBe(true); // gap 初日
    expect(map.has("2026-03-17")).toBe(true);
    expect(map.has("2026-03-18")).toBe(true);
    expect(map.has("2026-03-21")).toBe(true); // 今日
    expect(map.has("2026-03-22")).toBe(true); // 未来
  });

  it("latestLogDate が今日のとき、今日の予測は含めず翌日以降のみ返す", () => {
    const map = buildForecastMap(predictions, "2026-03-21");
    expect(map.has("2026-03-21")).toBe(false);
    expect(map.has("2026-03-22")).toBe(true);
    expect(map.has("2026-03-23")).toBe(true);
  });

  it("yhat 値を正確にマップする", () => {
    const map = buildForecastMap(predictions, "2026-03-15");
    expect(map.get("2026-03-16")).toBeCloseTo(67.8);
    expect(map.get("2026-03-21")).toBeCloseTo(67.0);
  });

  it("predictions が空のとき空の Map を返す", () => {
    const map = buildForecastMap([], "2026-03-15");
    expect(map.size).toBe(0);
  });
});

// ─── buildYAxisConfig ─────────────────────────────────────────────────────────

/** tick 配列の隣接差がすべて step に等しいことを検証するヘルパー */
function assertUniformStep(ticks: number[], step: number) {
  for (let i = 1; i < ticks.length; i++) {
    expect(ticks[i]! - ticks[i - 1]!).toBeCloseTo(step);
  }
}

describe("buildYAxisConfig", () => {
  // ── 7d: 0.5kg 刻み ──────────────────────────────────────────────────────────
  it("7d: tick が 0.5kg 均一間隔になる", () => {
    const { ticks } = buildYAxisConfig("7d", 68.0, 71.0);
    expect(ticks[0]).toBeCloseTo(68.0);
    assertUniformStep(ticks, 0.5);
  });

  it("7d: 全 tick でラベルを返す（空文字なし）", () => {
    const { ticks, formatter } = buildYAxisConfig("7d", 68.0, 70.0);
    for (const t of ticks) expect(formatter(t)).not.toBe("");
  });

  it("7d: 整数は 'Nkg'、小数は 'N.1kg' 形式", () => {
    const { formatter } = buildYAxisConfig("7d", 68.0, 69.0);
    expect(formatter(68.0)).toBe("68kg");
    expect(formatter(68.5)).toBe("68.5kg");
    expect(formatter(69.0)).toBe("69kg");
  });

  it("7d: yMin が 0.5 の倍数でない場合、切り上げた値から tick が始まる", () => {
    const { ticks } = buildYAxisConfig("7d", 68.3, 70.0);
    expect(ticks[0]).toBeCloseTo(68.5);
  });

  // ── 31d: 1kg 刻み ───────────────────────────────────────────────────────────
  it("31d: tick が 1kg 均一間隔になる", () => {
    const { ticks } = buildYAxisConfig("31d", 67.0, 72.0);
    expect(ticks[0]).toBeCloseTo(67.0);
    assertUniformStep(ticks, 1);
  });

  it("31d: 全 tick でラベルを返す（空文字なし）", () => {
    const { ticks, formatter } = buildYAxisConfig("31d", 65.0, 72.0);
    for (const t of ticks) expect(formatter(t)).not.toBe("");
  });

  // ── 60d: 2kg 刻み ───────────────────────────────────────────────────────────
  it("60d: tick が 2kg 均一間隔になる", () => {
    const { ticks } = buildYAxisConfig("60d", 63.0, 73.0);
    expect(ticks[0]).toBeCloseTo(64.0); // ceil(63/2)*2 = 64
    assertUniformStep(ticks, 2);
  });

  it("60d: 全 tick でラベルを返す（空文字なし）", () => {
    const { ticks, formatter } = buildYAxisConfig("60d", 63.0, 73.0);
    for (const t of ticks) expect(formatter(t)).not.toBe("");
  });

  it("60d: yMin が 2 の倍数のとき yMin から tick が始まる", () => {
    const { ticks } = buildYAxisConfig("60d", 62.0, 72.0);
    expect(ticks[0]).toBeCloseTo(62.0);
  });

  // ── default: 3kg 刻み ────────────────────────────────────────────────────────
  it("default: tick が 3kg 均一間隔になる", () => {
    const { ticks } = buildYAxisConfig("default", 58.0, 73.0);
    assertUniformStep(ticks, 3);
  });

  it("default: 全 tick でラベルを返す（空文字なし）", () => {
    const { ticks, formatter } = buildYAxisConfig("default", 58.0, 75.0);
    for (const t of ticks) expect(formatter(t)).not.toBe("");
  });

  it("default: yMin が 3 の倍数でない場合、切り上げた値から tick が始まる", () => {
    // ceil(58/3)*3 = 60
    const { ticks } = buildYAxisConfig("default", 58.0, 73.0);
    expect(ticks[0]).toBeCloseTo(60.0);
    assertUniformStep(ticks, 3);
  });

  it("default: 広いレンジ(55-75)でも 3kg 均一間隔", () => {
    const { ticks } = buildYAxisConfig("default", 55.0, 75.0);
    assertUniformStep(ticks, 3);
    // 55,60,65,70,75 は 3kg 倍数にならないものも ticks に含まれない（3kg 刻みのみ）
    expect(ticks[0]).toBeCloseTo(57.0); // ceil(55/3)*3 = 57
  });
});

it.each(cases)("Pythonと共通の $name の7・14日先が1e-6kg以内で一致する", ({ start, weights, expected }) => {
  const observed = weights.flatMap((weight, i) => {
    if (weight === null) return [];
    const window = weights.slice(Math.max(0, i - 6), i + 1).filter((v) => v !== null);
    return [{ date: addDaysStr(start, i)!, value: window.reduce((a, b) => a + b, 0) / window.length }];
  });
  const points = calcEwLinearForecast(observed, observed.at(-1)!.date);
  for (const [i, horizon] of [7, 14].entries()) {
    expect(Math.abs(points[horizon - 1]!.value - expected[i]!)).toBeLessThan(1e-6);
  }
});

it("平均の最終有効点と起点の間も暦日で延長し、起点後の値は使わない", () => {
  const points = calcEwLinearForecast([
    { date: "2026-12-01", value: 70 }, { date: "2026-12-08", value: 69 },
    { date: "2026-12-16", value: 80 },
  ], "2026-12-14");
  expect(points[0]!.date).toBe("2026-12-15");
  expect(points[0]!.value).toBeCloseTo(68, 6);
});
it("7日平均の終端から7日以上離れた起点を使わない", () => {
  const stale = makeSma7(30, "2026-12-01", 71.52, -0.12);
  expect(calcEwLinearForecast(stale, "2026-12-08")).toEqual([]);
  expect(calcEwLinearForecast(stale, "2027-03-23")).toEqual([]);
});

it("実測の間隔が7日以上で中断前を除き、基準日から7日以上遅いと保留", () => {
  const end = "2026-12-30";
  const latest = makeSma7(4, end, 75, 0);
  for (const gap of [6, 7]) {
    const prior = makeSma7(10, addDaysStr(latest[0]!.date, -gap)!, 70, -0.1);
    const map = new Map([...prior, ...latest].map(row => [row.date, row.value]));
    const result = dailyTrend(map, map, end, end);
    expect(result.points).toHaveLength(30);
    expect(result.points[0]!.value).toBeCloseTo(gap === 7 ? 75 : calcEwLinearForecast([...prior, ...latest], end)[0]!.value);
    expect(dailyTrend(map, map, end, "2027-01-06").points).toEqual([]);
  }
});

describe("weightZoomAxis", () => {
  it.each([[70.5], [70.5, 70.5], [70.3, 70.7, 70], [70, 125, 55], [70.001, 70.002]])(
    "単点・一定値・離れた目標の上下を確保する %p", (...values) => {
      const axis = weightZoomAxis([null, undefined, NaN, 0, ...values])!;
      expect(axis.min).toBeLessThan(Math.min(...values));
      expect(axis.max).toBeGreaterThan(Math.max(...values));
      expect(axis.min).toBeGreaterThan(0);
      expect(new Set(axis.ticks).size).toBe(axis.ticks.length);
      expect(axis.ticks.length).toBeLessThanOrEqual(9);
    }
  );

  it("70kg付近を拡大し、データなしでは拡大しない", () => {
    const zoom = weightZoomAxis([70.3, 70.7, 70])!;
    expect(zoom.max - zoom.min).toBeLessThan(2);
    expect(weightZoomAxis([null, undefined, NaN, Infinity, 0])).toBeNull();
  });
});
