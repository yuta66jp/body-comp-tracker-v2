/**
 * DataQualityPanel — 設定ページ向け詳細品質パネル
 *
 * Server Component。props は settings/page.tsx で計算済みの report を受け取る。
 *
 * 日付ごとの確認理由を先に示し、点数の内訳と判定基準は詳細に残す。
 */

import { addDaysStr } from "@/lib/utils/date";
import { isRecordedCalories } from "@/lib/utils/nutritionRecord";
import { pendingMealNotice, type DataQualityLog, type DataQualityReport, type QualityWindow } from "@/lib/utils/calcDataQuality";

interface Props {
  report: DataQualityReport;
  days: ReturnType<typeof reviewDates>;
}

export function reviewDates(report: DataQualityReport, logs: DataQualityLog[], today: string) {
  const period = report.period14;
  const byDate = new Map(logs.map(log => [log.log_date, log]));
  return Array.from({ length: period.totalDays }, (_, index) => {
    const date = addDaysStr(today, -index) ?? today;
    const row = byDate.get(date);
    const reasons: string[] = [];
    if (period.pendingMeals?.some(m => m.date === date)) reasons.push("食事の入力途中");
    if (!row || row.weight === null) reasons.push("体重の未記録");
    if (!row || !isRecordedCalories(row.calories)) reasons.push("カロリーの未記録");
    if (!row || row.had_bowel_movement === null) reasons.push("排便の未記録");
    if (!row || row.work_mode === null) reasons.push("勤務情報の未記録");
    if (!row || row.training_type === null) reasons.push("トレーニングの未記録");
    if (period.anomalies.some(item => item.date === date)) reasons.push("数値を確認");
    if (report.duplicateDates.includes(date)) reasons.push("重複");
    return { date, reasons };
  }).filter(item => item.reasons.length > 0);
}

function scoreColor(score: number): string {
  if (score >= 90) return "text-emerald-600 dark:text-emerald-400";
  if (score >= 70) return "text-amber-600 dark:text-amber-400";
  return "text-rose-600 dark:text-rose-400";
}

function scoreBg(score: number): string {
  if (score >= 90) return "bg-emerald-50 dark:bg-emerald-900/20";
  if (score >= 70) return "bg-amber-50 dark:bg-amber-900/20";
  return "bg-rose-50 dark:bg-rose-900/20";
}

function scoreBorder(score: number): string {
  if (score >= 90) return "border-emerald-200 dark:border-emerald-700/50";
  if (score >= 70) return "border-amber-200 dark:border-amber-700/50";
  return "border-rose-200 dark:border-rose-700/50";
}

function scoreLabel(score: number): string {
  if (score >= 90) return "良好";
  if (score >= 70) return "注意";
  return "要確認";
}

/** 必須項目の未記録日数行。0 日の場合はグレーアウト表示。 */
function MissingFieldRow({ label, days }: { label: string; days: number }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-gray-500 dark:text-slate-400">{label}</span>
      <span className={days > 0 ? "font-medium text-amber-700 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}>
        {days > 0 ? `${days} 日` : "なし"}
      </span>
    </div>
  );
}

function WindowSection({ title, w }: { title: string; w: QualityWindow }) {
  const hasMissingFields =
    w.missingFields.bowelMovementDays > 0 ||
    w.missingFields.workModeDays > 0 ||
    w.missingFields.trainingTypeDays > 0;

  return (
    <div className={`rounded-xl border p-4 ${scoreBg(w.score)} ${scoreBorder(w.score)}`}>
      <div className="mb-3 flex items-center justify-between">
        <span className="font-semibold text-gray-700 dark:text-slate-200">{title}</span>
        <span className={`rounded-full px-3 py-1 text-sm font-bold ${scoreColor(w.score)}`}>
          {w.score} / 100
        </span>
      </div>

      {/* スコアに反映される項目 */}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-gray-500 dark:text-slate-400">ウィンドウ日数</dt>
          <dd className="font-medium text-gray-800 dark:text-slate-200">{w.totalDays} 日</dd>
        </div>
        <div>
          <dt className="text-xs text-gray-500 dark:text-slate-400">体重欠損日数</dt>
          <dd className={`font-medium ${w.weightMissingDays > 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
            {w.weightMissingDays} 日
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gray-500 dark:text-slate-400">カロリー欠損日数</dt>
          <dd className={`font-medium ${w.caloriesMissingDays > 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
            {w.caloriesMissingDays} 日
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gray-500 dark:text-slate-400">異常値候補</dt>
          <dd className={`font-medium ${w.anomalies.length > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
            {w.anomalies.length} 件
          </dd>
        </div>
      </dl>

      {w.pendingMeals?.length ? (
        <div className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950/50 dark:text-blue-100">
          <p className="font-medium">入力中の食事（異常値・欠損の判定外）</p>
          <p className="mt-1">{pendingMealNotice(w.pendingMeals).detail}</p>
        </div>
      ) : null}
      {w.anomalies.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs font-semibold text-gray-500 uppercase tracking-wide dark:text-slate-400">
            異常値候補 一覧
          </p>
          <ul className="space-y-1">
            {w.anomalies.map((a, i) => (
              <li
                key={`${a.date}-${a.type}-${i}`}
                className="flex flex-wrap items-baseline gap-2 rounded-lg bg-white px-3 py-2 text-xs shadow-sm dark:bg-slate-800 dark:shadow-none"
              >
                <span className="font-mono text-gray-500 dark:text-slate-400">{a.date}</span>
                <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-700 dark:bg-rose-900/30 dark:text-rose-400">
                  {a.type === "weight_jump"
                    ? "体重ジャンプ"
                    : a.type === "calories_low"
                    ? "低カロリー"
                    : "高カロリー"}
                </span>
                <span className="text-gray-600 dark:text-slate-300">{a.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 必須項目の未記録（各 -2/日でスコアに反映） */}
      <div className="mt-4 border-t border-gray-200/60 pt-3 dark:border-slate-700/60">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-slate-500">
          必須項目の未記録
          {!hasMissingFields && (
            <span className="ml-2 font-normal normal-case text-emerald-600 dark:text-emerald-400">すべて記録済み</span>
          )}
        </p>
        {hasMissingFields && (
          <div className="space-y-1.5">
            <MissingFieldRow label="排便の有無" days={w.missingFields.bowelMovementDays} />
            <MissingFieldRow label="勤務情報" days={w.missingFields.workModeDays} />
            <MissingFieldRow label="トレーニング" days={w.missingFields.trainingTypeDays} />
          </div>
        )}
        <p className="mt-2 text-xs text-gray-400 dark:text-slate-500">
          各必須項目 −2/日。特殊日・メモは任意項目のため除外。
        </p>
      </div>
    </div>
  );
}

export function DataQualityPanel({ report, days }: Props) {
  const minScore = Math.min(report.period7.score, report.period14.score);
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="font-semibold">記録の確認</h3>
      <h4 className="mt-4 text-sm font-medium">直近14日で確認が必要な日　{days.length}日</h4>
      {days.length > 0 ? (
        <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-700">
          {days.map(({ date, reasons }) => (
            <li key={date} className="flex flex-wrap gap-x-4 gap-y-1 py-2">
              <time dateTime={date} className="font-medium tabular-nums">{date}</time>
              <span className="min-w-36 flex-1 text-slate-600 dark:text-slate-300">{reasons.join("・")}</span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm">この期間に確認が必要な記録はありません。</p>}
      {!!report.period14.pendingMeals?.length && <p className="text-xs">入力途中の食事は、カロリーの異常値判定から除外しています。</p>}
      {report.duplicateDates.length > 0 && <p className="mt-3 text-sm">全期間の重複日　{report.duplicateDates.join("、")}</p>}
      <h4 className="mt-5 text-sm font-medium">記録の状況　{scoreLabel(minScore)}</h4>

      {/* スコアサマリー行 — 常時表示 */}
      <div className="mt-4 flex flex-wrap gap-3">
        {([
          { label: "直近 7 日", w: report.period7 },
          { label: "直近 14 日", w: report.period14 },
        ] as const).map(({ label, w }) => (
          <div
            key={label}
            className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm ${scoreBg(w.score)} ${scoreBorder(w.score)}`}
          >
            <span className="text-xs text-gray-500">{label}</span>
            <span className={`font-bold tabular-nums ${scoreColor(w.score)}`}>{w.score}<span className="text-xs font-normal">/100</span></span>
            {w.weightMissingDays > 0 && (
              <span className="text-xs text-amber-600 dark:text-amber-400">体重欠損 {w.weightMissingDays}日</span>
            )}
            {!!w.pendingMeals?.length && <span className="text-xs text-blue-600 dark:text-blue-300">食事入力中 {w.pendingMeals.length}日</span>}
            {w.anomalies.length > 0 && (
              <span className="text-xs text-rose-600 dark:text-rose-400">異常値 {w.anomalies.length}件</span>
            )}
          </div>
        ))}
      </div>

      {/* 詳細は <details> で折りたたみ（JS 不要） */}
      <details className="mt-4 group">
        <summary className="cursor-pointer select-none list-none text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
          <span className="group-open:hidden">詳細を見る ▸</span>
          <span className="hidden group-open:inline">詳細を閉じる ▾</span>
        </summary>

        <div className="mt-4 space-y-4">
          <WindowSection title="直近 7 日" w={report.period7} />
          <WindowSection title="直近 14 日" w={report.period14} />

          {/* 重複日付 */}
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-800">
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
              重複日付
            </p>
            {report.duplicateDates.length === 0 ? (
              <p className="text-sm text-emerald-600 dark:text-emerald-400">なし</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {report.duplicateDates.map((d) => (
                  <li key={d} className="rounded bg-rose-100 px-2 py-0.5 text-xs font-mono text-rose-700 dark:bg-rose-900/30 dark:text-rose-400">
                    {d}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* スコア凡例 */}
          <div className="flex flex-wrap gap-4 text-xs text-gray-400 dark:text-slate-500">
            <span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">90〜100</span>: 良好
            </span>
            <span>
              <span className="font-semibold text-amber-600 dark:text-amber-400">70〜89</span>: 注意
            </span>
            <span>
              <span className="font-semibold text-rose-600 dark:text-rose-400">0〜69</span>: 要確認
            </span>
            <span className="ml-auto">体重欠損 −10 / カロリー欠損 −5 / 異常値 −15 / 各必須項目 −2</span>
          </div>
        </div>
      </details>
    </div>
  );
}
