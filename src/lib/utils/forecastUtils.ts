/**
 * forecastUtils.ts
 *
 * ForecastChart 向けの純粋関数ヘルパー。
 * Recharts / React に依存しないため単体テストが容易。
 */

import { addDaysStr, daysBetween } from "./date";

/**
 * buildForecastMap
 *
 * 予測系列（predictions）から「表示対象の日付 → yhat」Map を構築する。
 *
 * フィルタ条件: `p.ds > latestLogDate`
 *   最終実測日より後の予測のみを含める。
 *   - 実測のある日は actual ドットがあるため予測を重ねない
 *   - 最終実測日〜今日のギャップ期間の予測を含めることで、グラフ上で
 *     実測末端と予測線が視覚的に接続する（今日基準でフィルタすると
 *     このギャップが空白になり「予測が追随していない」と見える）
 *
 * @param predictions  predictions テーブルのレコード列
 * @param latestLogDate  体重あり最終ログ日 ("YYYY-MM-DD")。なければ今日の JST 日付
 */
/**
 * calcEwLinearForecast
 *
 * SMA7 平滑化系列に対して指数加重線形回帰を適用し、
 * latestLogDate 翌日から horizonDays 日先までの予測系列を返す。
 *
 * #155 の Python predict_ew_linear() と同一の設計方針:
 *   - 入力: SMA7 系列（実測日における当日含む7暦日の平均、最低1件）
 *   - 加重: alpha=0.9/日。直近ほど重み大 (最新=1.0, 1日前=0.9, ..., 29日前≈0.05)
 *   - 外挿: 加重最小二乗線形回帰の slope から horizon 日先を線形延長
 *
 * ForecastChart での用途: 短期補助線（30日先まで）
 *   - NeuralProphet (中期主線) とは役割が異なる
 *   - 直近の体重変化方向・加速度を直感的に可視化する
 *
 * @param sma7         SMA7 系列 (date: YYYY-MM-DD, value: kg)。順不同でよい
 * @param latestLogDate 実測値のある最終日 (YYYY-MM-DD)。翌日から予測を開始する
 * @param horizonDays  予測期間 (日数)。デフォルト 14
 * @returns            予測点の配列 (日付昇順)。SMA7 が 2 件未満の場合は空配列
 */
export function calcEwLinearForecast(
  sma7: Array<{ date: string; value: number }>,
  latestLogDate: string,
  horizonDays: number = 14
): Array<{ date: string; value: number }> {
  // SMA7 を日付昇順でソートし直近30件を使う (Python の train.tail(30) に相当)
  const sorted = [...sma7]
    .filter((d) => d.date <= latestLogDate)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-30);
  const n = sorted.length;
  if (n < 2) return [];

  // 件数上限は30点。横軸は最終有効点からの暦日差、重みは残差二乗に掛ける。
  const lastPoint = sorted[n - 1]!.date;
  const offset = daysBetween(lastPoint, latestLogDate);
  if (offset === null || offset >= 7) return [];
  let sw = 0, swx = 0, swy = 0, swxx = 0, swxy = 0;
  for (const { date, value } of sorted) {
    const x = daysBetween(lastPoint, date);
    if (x === null) return [];
    const w = 0.9 ** (-x);
    sw   += w;
    swx  += w * x;
    swy  += w * value;
    swxx += w * x * x;
    swxy += w * x * value;
  }

  const denom = sw * swxx - swx * swx;
  if (denom === 0) return [];

  const slope     = (sw * swxy - swx * swy) / denom;
  const intercept = (swy - slope * swx) / sw;
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) return [];

  // latestLogDate 翌日から horizonDays 日先まで外挿
  // バッチの最終有効点が最終実測日より前なら、その日数も進める。
  const result: Array<{ date: string; value: number }> = [];
  for (let h = 1; h <= horizonDays; h++) {
    const date = addDaysStr(latestLogDate, h);
    if (!date) continue;
    result.push({ date, value: slope * (offset + h) + intercept });
  }
  return result;
}

/** 7日平均の観測窓が途切れたら、それ以前の傾きは持ち越さない。 */
export function dailyTrend(
  actual: ReadonlyMap<string, number>, sma7: ReadonlyMap<string, number>,
  latest: string, today: string,
) {
  const recentStart = addDaysStr(today, -6) ?? today;
  if (!actual.has(latest) || latest < recentStart) {
    return { points: [], note: "直近トレンドは直近7日間の体重記録がないため保留中です。" };
  }
  const observations = [...sma7]
    .filter(([date, value]) => date <= latest && actual.has(date) && Number.isFinite(value) && value > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  const measured = [...actual.keys()].filter(date => date >= recentStart && date <= latest).length;
  const recent = observations.filter(([date]) => date >= recentStart).length;
  if (observations.at(-1)?.[0] !== latest || recent < measured) {
    return { points: [], note: "直近トレンドは最新の測定を含む7日平均の更新待ちです。" };
  }
  // 週平均モデルと同じく、直近7日中4日以上の実測が必要。判定自体は日別で行う。
  if (recent < 4) {
    return { points: [], note: `直近トレンドは直近7日間に4日分の測定が必要です（現在${recent}日）。` };
  }
  const start = observations.findLastIndex(([date], i) =>
    i > 0 && (daysBetween(observations[i - 1]![0], date) ?? 7) >= 7);
  const sample = observations.slice(Math.max(0, start)).map(([date, value]) => ({ date, value }));
  return { points: calcEwLinearForecast(sample, latest, 30), note: null };
}

export type RangeTab = "default" | "7d" | "31d" | "60d";

/**
 * buildYAxisConfig
 *
 * rangeTab ごとに固定 step で tick 配列を生成し、全ラベル表示する。
 * 空文字 formatter による間引きや動的 step 選択は行わない。
 *
 * | tab     | step  |
 * |---------|-------|
 * | 7d      | 0.5kg |
 * | 31d     | 1kg   |
 * | 60d     | 2kg   |
 * | default | 3kg   |
 */
export function buildYAxisConfig(
  rangeTab: RangeTab,
  yMin: number,
  yMax: number
): { ticks: number[]; formatter: (v: number) => string } {
  const stepMap: Record<RangeTab, number> = {
    "7d":      0.5,
    "31d":     1,
    "60d":     2,
    "default": 3,
  };
  const step = stepMap[rangeTab];

  const tickStart = Math.round(Math.ceil(yMin / step) * step * 10) / 10;
  const ticks: number[] = [];
  for (let v = tickStart; v <= yMax + 0.001; v = Math.round((v + step) * 10) / 10) {
    ticks.push(v);
  }

  const formatter = (v: number): string =>
    v % 1 === 0 ? `${v}kg` : `${v.toFixed(1)}kg`;

  return { ticks, formatter };
}

/** 表示中の有効値に合わせた目盛。小さな振れにも上下の余白を残す。 */
export function weightZoomAxis(values: (number | null | undefined)[]) {
  const weights = values.filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
  if (!weights.length) return null;
  const low = Math.min(...weights);
  const high = Math.max(...weights);
  const padding = Math.max(0.2, (high - low) * 0.1);
  // 1, 2, 5 の系列に切り上げ、kg単位で最大9目盛に収める。
  const target = Math.max(0.1, (high - low + 2 * padding) / 6);
  const base = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 5, 10].map(scale => base * scale).find(s => s >= target) ?? base * 10;
  const start = Math.floor((low - padding) / step);
  const end = Math.ceil((high + padding) / step);
  const ticks = Array.from({ length: end - start + 1 }, (_, i) => Math.round((start + i) * step * 10) / 10);
  return { min: ticks[0]!, max: ticks.at(-1)!, ticks };
}

export function buildForecastMap(
  predictions: Array<{ ds: string; yhat: number }>,
  latestLogDate: string
): Map<string, number> {
  return new Map(
    predictions
      .filter((p) => p.ds > latestLogDate)
      .map((p) => [p.ds, p.yhat])
  );
}
