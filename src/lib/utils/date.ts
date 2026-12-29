/**
 * date.ts — JST 基準の日付ユーティリティ
 *
 * 背景:
 *   - UTC サーバー（Next.js SSR・GitHub Actions など）と JST ブラウザで
 *     「今日の日付」が食い違う問題がある。
 *   - `new Date().toISOString().slice(0, 10)` は UTC 日付を返すため、
 *     JST の 00:00〜08:59 では前日の日付になる。
 *   - `getFullYear() / getMonth() / getDate()` は実行環境のローカル TZ 依存のため、
 *     UTC サーバー上では JST とは異なる日付を返す。
 *
 * 対策:
 *   - 日付文字列を生成する関数 (toJstDateStr) は UTC+9 オフセットを加算して
 *     JST の日付として固定する。環境の TZ 設定に依存しない。
 *   - 日付文字列を解釈する関数 (parseLocalDateStr) はローカル Date を生成する。
 *   - addDaysStr / dateRangeStr は暦日のまま UTC の年月日で加減算し、時差を適用しない。
 *
 * 責務の分離:
 *   - toJstDateStr()     : Date → YYYY-MM-DD 文字列（JST 固定）
 *   - parseLocalDateStr(): YYYY-MM-DD 文字列 → Date（入力検証付き）
 *   - daysBetween()     : date-only 同士の差分日数 (to - from). 全差分計算の基盤
 *   - calcDaysLeft()    : daysBetween のラッパー（today→target、正=未来）
 *   - addDaysStr()      : YYYY-MM-DD + N日 → YYYY-MM-DD
 *   - dateRangeStr()    : from 〜 to の YYYY-MM-DD 配列
 */

const JST_OFFSET_MS = 9 * 60 * 60 * 1000; // UTC+9

/**
 * 指定した Date（省略時は現在時刻）を JST 基準の YYYY-MM-DD 形式に変換する。
 *
 * 実行環境の TZ 設定（UTC サーバー / JST ブラウザ）に関係なく、
 * 常に JST の日付文字列を返す。
 *
 * @param date - 変換対象の Date。省略時は `new Date()` を使用。
 * @returns "YYYY-MM-DD" 形式の文字列（JST 基準）
 */
export function toJstDateStr(date: Date = new Date()): string {
  // UTC+9 オフセットを加算して JST の「今の時刻」を UTC の世界で表現し、
  // ISO 文字列の日付部分を取り出す。
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  return jst.toISOString().slice(0, 10);
}

/**
 * @deprecated toJstDateStr() を使用してください。
 * 実行環境依存のローカルタイムゾーンで日付を生成していたが、
 * UTC サーバーと JST ブラウザで結果が異なるため JST 固定の toJstDateStr に移行。
 */
export function toLocalDateStr(date?: Date): string {
  return toJstDateStr(date);
}

/**
 * "YYYY-MM-DD" 文字列を Date に変換する（入力検証付き）。
 *
 * `new Date("YYYY-MM-DD")` は UTC 午前0時として解釈されるため使用しない。
 * 本関数は `new Date(y, m-1, d)` でローカル午前0時の Date を返す。
 *
 * 以下の入力は不正とみなし null を返す:
 * - "YYYY-MM-DD" 形式でない ("abc", "2026/03/01", 空文字)
 * - 月が 1〜12 の範囲外 ("2026-13-01")
 * - 実在しない日付 ("2026-02-31")
 *
 * @param s - "YYYY-MM-DD" 形式の文字列
 * @returns Date オブジェクト。不正な入力は null。
 */
export function parseLocalDateStr(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  if (m < 1 || m > 12) return null;
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() + 1 !== m || date.getDate() !== d) {
    return null;
  }
  return date;
}

/**
 * API query parameter の日付検証。
 *
 * `YYYY-MM-DD` 形式かつ実在する日付のみ true を返す。
 * 空文字は false。任意パラメータとして扱う場合は呼び出し側でスキップする。
 */
export function isValidDateParam(s: string): boolean {
  return parseLocalDateStr(s) !== null;
}

/**
 * 2つの YYYY-MM-DD 文字列間のカレンダー日数差を返す（低レベル基盤関数）。
 *
 * 戻り値: (to - from) の日数。
 *   正  = to が from より未来
 *   0   = 同日
 *   負  = to が from より過去
 *   null = どちらかの日付が不正
 *
 * date-only 文字列を parseLocalDateStr で「ローカル午前0時の Date」に変換して
 * 差分を取るため、UTC サーバー / JST ブラウザどちらでも結果が一致する。
 * `new Date("YYYY-MM-DD")` が UTC 午前0時として解釈されるズレを回避している。
 *
 * アプリ内の全 daysOut / 差分日数計算はこの関数を経由すること。
 * - calcDaysLeft(today, target)   → daysBetween(today, target)
 * - daysOut (大会基準)             → daysBetween(targetDate, logDate)
 * - calcTodayDaysOut              → daysBetween(contestDate, todayStr)
 *
 * @param from  起点日 (YYYY-MM-DD)
 * @param to    終点日 (YYYY-MM-DD)
 * @returns 差分日数 (整数)。どちらかの日付が不正なら null。
 */
export function daysBetween(from: string, to: string): number | null {
  const f = parseLocalDateStr(from);
  const t = parseLocalDateStr(to);
  if (f === null || t === null) return null;
  // parseLocalDateStr は同一環境での「ローカル午前0時」を返すため
  // 差分は必ず整数日数になる (Math.round は念のため)
  return Math.round((t.getTime() - f.getTime()) / 86_400_000);
}

/**
 * 2つの YYYY-MM-DD 文字列間のカレンダー日数差を返す。
 *
 * 戻り値の意味:
 *   正  = target が today より未来（残り日数）
 *   0   = target が today と同じ日（その日が大会日など）
 *   負  = target が today より過去
 *   null = どちらかの日付が不正
 *
 * KpiCards / GoalNavigator / calcReadiness はすべてこの関数を参照することで
 * 残り日数の定義を一箇所に統一する。
 *
 * 内部実装: daysBetween(today, target)
 *
 * @param today  基準日 (YYYY-MM-DD). 通常は toJstDateStr() の戻り値を渡す。
 * @param target 目標日 (YYYY-MM-DD). コンテスト日など。
 * @returns カレンダー日数差 (整数)。どちらかの日付が不正なら null。
 */
export function calcDaysLeft(today: string, target: string): number | null {
  return daysBetween(today, target);
}

/**
 * 2つの YYYY-MM-DD 文字列間のカレンダー月数差を小数で返す。
 *
 * 「実月差ベース」の定義:
 *   - 整数部は「同じ日付」で数えた完全な月数
 *     （例: 4/17 → 7/17 で 3 ヶ月。月末日がはみ出す場合は月末に丸める）
 *   - 端数は次のアンカー（1ヶ月先）までの区間日数に対する「経過日数 / 区間日数」
 *     （例: 4/17 → 8/9 = 7/17 を踏んで残り 23 日、7/17〜8/17 は 31 日なので
 *        3 + 23/31 ≈ 3.74）
 *
 * 30日換算や4週換算は使わず、常にカレンダー上の実月差ベースで算出する。
 * KpiCards の残り日数 KPI 補助表示用。
 *
 * @param today  基準日 (YYYY-MM-DD)
 * @param target 目標日 (YYYY-MM-DD)
 * @returns 月数の小数 (整数部 + 端数)。同日は 0、過去は負。どちらか不正なら null。
 */
export function calcMonthsLeft(today: string, target: string): number | null {
  const from = parseLocalDateStr(today);
  const to = parseLocalDateStr(target);
  if (from === null || to === null) return null;
  if (from.getTime() === to.getTime()) return 0;

  const sign = to.getTime() < from.getTime() ? -1 : 1;
  const a = sign > 0 ? from : to;
  const b = sign > 0 ? to : from;

  // 初期推定: 年×12 + 月 の差分
  let whole = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  let anchor = addMonthsClamped(a, whole);
  // anchor が b を超える場合（例: 4/17→7/14 で whole=3 だと anchor=7/17 > 7/14）は 1 ヶ月戻す
  if (anchor.getTime() > b.getTime()) {
    whole -= 1;
    anchor = addMonthsClamped(a, whole);
  }

  const nextAnchor = addMonthsClamped(a, whole + 1);
  const segDays = Math.round((nextAnchor.getTime() - anchor.getTime()) / 86_400_000);
  const usedDays = Math.round((b.getTime() - anchor.getTime()) / 86_400_000);
  const fraction = segDays <= 0 ? 0 : usedDays / segDays;

  return sign * (whole + fraction);
}

/**
 * 内部ヘルパー: 指定月数を加算した Date を返す。
 * 加算先の月に日が存在しない場合（1/31 + 1ヶ月 など）は加算先の月末に丸める。
 */
function addMonthsClamped(d: Date, months: number): Date {
  const targetMonthIdx = d.getFullYear() * 12 + d.getMonth() + months;
  const newYear = Math.floor(targetMonthIdx / 12);
  const newMonth = ((targetMonthIdx % 12) + 12) % 12;
  const lastDay = new Date(newYear, newMonth + 1, 0).getDate();
  return new Date(newYear, newMonth, Math.min(d.getDate(), lastDay));
}

/** 時刻を持たない暦日を環境の時差や夏時間の影響を受けずに計算する。 */
function parseCalendarDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value ? date : null;
}

/**
 * ある日付に指定日数を加算した日付を YYYY-MM-DD で返す。
 *
 * @param base - 基準日 (YYYY-MM-DD)
 * @param days - 加算する日数（負の値で減算）
 * @returns YYYY-MM-DD 文字列。base が不正な場合は null。
 */
export function addDaysStr(base: string, days: number): string | null {
  const d = parseCalendarDate(base);
  if (d === null) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * from 〜 to の範囲の日付文字列配列を返す（両端を含む）。
 *
 * @param from - 開始日 (YYYY-MM-DD)
 * @param to   - 終了日 (YYYY-MM-DD)
 * @returns 日付文字列の配列。from または to が不正な場合は空配列。
 */
export function dateRangeStr(from: string, to: string): string[] {
  const dates: string[] = [];
  const cur = parseCalendarDate(from);
  const end = parseCalendarDate(to);
  if (cur === null || end === null) return [];
  while (cur <= end) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}
