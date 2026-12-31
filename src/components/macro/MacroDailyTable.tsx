"use client";

import { nutritionStateLabels, type NutritionState } from "@/lib/utils/nutritionRecord";
import { pfcEnergyShare } from "@/lib/utils/calcMacro";
import { DivergingBar } from "@/components/ui/DivergingBar";
import { getNormalizedDiffWidth } from "@/lib/utils/calorieDiff";

interface DailyRow {
  fullDate: string;
  state?: NutritionState;
  excluded?: string | null;
  calories: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
}

interface MacroDailyTableProps {
  data: DailyRow[];
  /** 週と共通のカロリー目標 — 未設定・取得失敗時は null（差分表示・バーなし） */
  calTarget?: number | null;
}

function DayState({ row }: { row: DailyRow }) {
  if (!row.state || row.state === "missing") return null;
  return (
    <span className="ml-1 text-xs text-slate-600 dark:text-slate-300">
      <span>{nutritionStateLabels[row.state]}</span>
      {row.state === "draft" ? "（週平均の対象外）" : row.excluded ? `（${row.excluded}）` : ""}
    </span>
  );
}

function pct(value?: number) {
  return value === undefined ? "—" : `${value}%`;
}

export function MacroDailyTable({ data, calTarget = null }: MacroDailyTableProps) {
  const recent = [...data].sort((a, b) => b.fullDate.localeCompare(a.fullDate)).slice(0, 14)
    .map(row => ({ ...row, ratio: row.calories && row.calories > 0
      ? pfcEnergyShare(row.protein, row.fat, row.carbs) : null }));

  // diverging bar 正規化用: 表示14行の diff 絶対値最大値
  const maxAbs = (() => {
    if (calTarget == null) return 0;
    const absDiffs = recent
      .filter((row) => row.calories !== null)
      .map((row) => Math.abs(row.calories! - calTarget));
    return absDiffs.length > 0 ? Math.max(...absDiffs) : 0;
  })();

  if (recent.length === 0) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
        <h2 className="mb-2 text-sm font-semibold text-gray-700 dark:text-slate-200">日次栄養内訳（直近 14 日）</h2>
        <p className="py-8 text-center text-sm text-slate-400">データがありません</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-gray-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
      <div className="px-5 pt-5 pb-1">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-slate-200">日次栄養内訳（直近 14 日）</h2>
      </div>

      {/* ── モバイル: カードリスト (md 未満) ── */}
      <div className="md:hidden divide-y divide-slate-50 dark:divide-slate-700/60 px-4 pb-4">
        {recent.map((row) => {
          const calDiff = calTarget != null && row.calories !== null ? row.calories - calTarget : null;
          const calRatio = calDiff !== null ? getNormalizedDiffWidth(calDiff, maxAbs) : 0;

          return (
            <div key={row.fullDate} className="py-3">
              {/* 行 1: 日付 + カロリー + 差分 */}
              <div className="flex items-baseline justify-between">
                <span className="font-mono text-xs font-medium text-slate-600 dark:text-slate-300">{row.fullDate}<DayState row={row} /></span>
                <div className="flex items-baseline gap-1">
                  <span className="tabular-nums text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {row.calories !== null ? row.calories.toLocaleString() : "未記録"}
                  </span>
                  {row.calories !== null && (
                    <span className="text-xs text-slate-400 dark:text-slate-500">kcal</span>
                  )}
                  {calDiff !== null && (
                    <span
                      className={`tabular-nums text-xs font-medium ${
                        calDiff > 0
                          ? "text-blue-500"
                          : calDiff < 0
                          ? "text-rose-500"
                          : "text-slate-400 dark:text-slate-500"
                      }`}
                    >
                      ({calDiff > 0 ? "+" : ""}{Math.round(calDiff)})
                    </span>
                  )}
                </div>
              </div>

              {/* 行 2: P / F / C グリッド */}
              <div className="mt-2 grid grid-cols-3 gap-1.5 text-xs">
                {[
                  { label: "P", value: row.protein, share: row.ratio?.proteinPct },
                  { label: "F", value: row.fat, share: row.ratio?.fatPct },
                  { label: "C", value: row.carbs, share: row.ratio?.carbsPct },
                ].map(({ label, value, share }) => (
                  <div
                    key={label}
                    className="rounded-lg bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-center"
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                      {label}
                    </div>
                    <div className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                      {value !== null ? `${value}g` : "—"}
                    </div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500">
                      {pct(share)}
                    </div>
                  </div>
                ))}
              </div>

              {/* 行 3: Diverging bar（目標設定時のみ） */}
              {calDiff !== null && (
                <div className="mt-2">
                  <DivergingBar
                    diff={calDiff}
                    ratio={calRatio}
                    leftColor="bg-rose-400 dark:bg-rose-400/75"
                    rightColor="bg-blue-400 dark:bg-blue-400/75"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── デスクトップ: テーブル (md+) ── */}
      <div className="hidden md:block overflow-x-auto px-5 pb-5 pt-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 dark:border-slate-700 text-left text-xs text-gray-500 dark:text-slate-400">
              <th className="pb-2 pr-4 font-medium">日付</th>
              <th className="pb-2 pr-4 font-medium">カロリー</th>
              <th className="pb-2 pr-4 font-medium text-right">P (g / 熱量比)</th>
              <th className="pb-2 pr-4 font-medium text-right">F (g / 熱量比)</th>
              <th className="pb-2 font-medium text-right">C (g / 熱量比)</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((row) => {
              const calDiff = calTarget != null && row.calories !== null ? row.calories - calTarget : null;
              const calRatio = calDiff !== null ? getNormalizedDiffWidth(calDiff, maxAbs) : 0;
              return (
                <tr key={row.fullDate} className="border-b border-gray-50 dark:border-slate-700/60 hover:bg-gray-50 dark:hover:bg-slate-800">
                  <td className="py-2 pr-4 font-medium text-gray-700 dark:text-slate-300">{row.fullDate}<DayState row={row} /></td>
                  <td className="py-2 pr-4">
                    <div className="flex items-baseline gap-1">
                      <span className="text-xs text-gray-600 dark:text-slate-400">
                        {row.calories !== null ? row.calories.toLocaleString() : "未記録"}
                      </span>
                      {row.calories !== null && (
                        <span className="text-[10px] text-gray-400 dark:text-slate-500">kcal</span>
                      )}
                      {calDiff !== null && (
                        <span
                          className={`text-[10px] font-medium ${
                            calDiff > 0
                              ? "text-blue-500"
                              : calDiff < 0
                              ? "text-rose-500"
                              : "text-gray-400 dark:text-slate-500"
                          }`}
                        >
                          ({calDiff > 0 ? "+" : ""}{Math.round(calDiff)})
                        </span>
                      )}
                    </div>
                    {calDiff !== null && (
                      <div className="mt-1">
                        <DivergingBar
                          diff={calDiff}
                          ratio={calRatio}
                          leftColor="bg-rose-400 dark:bg-rose-400/75"
                          rightColor="bg-blue-400 dark:bg-blue-400/75"
                        />
                      </div>
                    )}
                  </td>
                  <td className="py-2 pr-4 text-right text-xs text-gray-600 dark:text-slate-400">
                    {row.protein !== null && row.calories !== null ? (
                      <>{row.protein}g <span className="text-gray-400 dark:text-slate-500">({pct(row.ratio?.proteinPct)})</span></>
                    ) : "—"}
                  </td>
                  <td className="py-2 pr-4 text-right text-xs text-gray-600 dark:text-slate-400">
                    {row.fat !== null && row.calories !== null ? (
                      <>{row.fat}g <span className="text-gray-400 dark:text-slate-500">({pct(row.ratio?.fatPct)})</span></>
                    ) : "—"}
                  </td>
                  <td className="py-2 text-right text-xs text-gray-600 dark:text-slate-400">
                    {row.carbs !== null && row.calories !== null ? (
                      <>{row.carbs}g <span className="text-gray-400 dark:text-slate-500">({pct(row.ratio?.carbsPct)})</span></>
                    ) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
