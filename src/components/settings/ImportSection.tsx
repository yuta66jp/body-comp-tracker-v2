"use client";

import { useState, useRef } from "react";
import { useSettingsRow } from "./settingsRow";
import { Upload, FileText, CheckCircle2, AlertCircle, AlertTriangle, Loader2, X } from "lucide-react";
import { fetchClientData } from "@/lib/clientData/fetchJson";
import { parseCSV, deduplicateByLogDate } from "@/lib/utils/csvParser";
import type { ParsedRow, ParseResult } from "@/lib/utils/csvParser";
import { computeImportPreflight, reviewMealImport, type ImportExistingDay } from "@/lib/utils/importPreflight";
import { toJstDateStr } from "@/lib/utils/date";
import { nutritionStateLabels } from "@/lib/utils/nutritionRecord";
import type { ImportPreflightSummary } from "@/lib/utils/importPreflight";
import { importDailyLogs, revalidateAfterImport } from "@/app/actions/importDailyLogs";

const BATCH_SIZE = 50;

const fieldLabels = {
  weight: "体重", calories: "カロリー", protein: "タンパク質", fat: "脂質", carbs: "炭水化物", note: "メモ",
  is_cheat_day: "チートデイ", is_refeed_day: "リフィード", is_eating_out: "外食", is_travel_day: "旅行",
  is_tanning_day: "タンニング", is_posing_day: "ポージング", had_bowel_movement: "便通",
  training_type: "トレーニング部位", work_mode: "勤務区分",
};

function previewValue(value: number | string | null | undefined) {
  if (value === undefined) return "変更なし";
  return value ?? "空欄";
}

function ColumnPreview({ columns }: Pick<ParseResult, "columns">) {
  const included: string[] = [];
  const ignored: string[] = [];
  columns.forEach(({ name, key }, index) => {
    if (!key) ignored.push(name || `${index + 1}列目（列名なし）`);
    else if (key !== "leg_flag") included.push(name === key ? name : `${name} → ${key}`);
  });

  return (
    <div className="space-y-2 break-all rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
      <p><strong>取り込む列（{included.length}）</strong><br />{included.join("、") || "なし"}</p>
      {columns.some(({ key }) => key === "leg_flag") && (
        <p>leg_flag は形式のみ確認します。保存時は training_type から判定し、CSV の値は使いません。</p>
      )}
      {ignored.length > 0 && (
        <p className="text-amber-800 dark:text-amber-300">
          <strong>取り込まない列（{ignored.length}）</strong><br />{ignored.join("、")}
        </p>
      )}
    </div>
  );
}

export function ImportSection() {
  const fileRef = useRef<HTMLInputElement>(null);
  // 同名のファイルを選び直した場合も、以前の読み込み・照合結果を破棄する。
  const selectionRef = useRef(0);
  const importingRef = useRef(false);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<"success" | "error" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importCount, setImportCount] = useState<{ saved: number; skipped: number; unknown: number; remaining: number } | null>(null);

  // 事前集計 (preflight)
  const [preflight, setPreflight] = useState<(ImportPreflightSummary & { selection: number; legacyCount: number; clearedFields: string[]; updateDates: string[] }) | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  // 同一 CSV 内の同日重複行数（log_date 単位で重複排除した際に除去された行数）
  const [csvDuplicateCount, setCsvDuplicateCount] = useState(0);
  // 確認ステップ
  const [confirming, setConfirming] = useState(false);

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || importingRef.current) return;
    const selection = ++selectionRef.current;
    setFileName(file.name);
    setParsed(null);
    setPreflightLoading(false);
    setResult(null);
    setErrorMsg(null);
    setProgress(null);
    setPreflight(null);
    setConfirming(false);
    setImportCount(null);
    setCsvDuplicateCount(0);

    const reader = new FileReader();
    reader.onerror = () => {
      if (selection !== selectionRef.current) return;
      setParsed({ columns: [], rows: [], errors: ["ファイルを読み込めませんでした。選び直してください。"] });
    };
    reader.onload = (ev) => {
      if (selection !== selectionRef.current) return;
      const text = ev.target?.result as string;
      const parseResult = parseCSV(text);
      // 同一 CSV 内に同じ log_date が複数行ある場合、最後の行を採用して重複排除する。
      // これにより preflight 件数・プレビュー key・実保存件数が一致する。
      const { deduped, duplicateCount } = deduplicateByLogDate(parseResult.rows);
      setCsvDuplicateCount(duplicateCount);
      const deduped_result: ParseResult = { ...parseResult, rows: deduped };
      setParsed(deduped_result);
      if (deduped.length > 0) {
        void runPreflight(selection, deduped, deduped_result.errors.length);
      }
    };
    reader.readAsText(file, "utf-8");
  }

  /**
   * 既存の日付と食事状態を取得して事前集計を計算する。
   * 結果は preflight state に格納し、UI がサマリーを表示できるようにする。
   *
   * 全件取得ではなく CSV の日付範囲（minDate〜maxDate）に絞り込んで取得する。
   * これにより蓄積件数が増えてもクライアント転送量が CSV 件数に比例する範囲に収まる。
   * CSV 件数に対して最小限の既存データだけを見る方式。
   */
  async function runPreflight(
    selection: number,
    candidates: ParsedRow[],
    errorCount: number
  ): Promise<void> {
    setPreflightLoading(true);
    try {
      const dates = candidates.map((r) => r.log_date).sort();
      const minDate = dates[0]!;
      const maxDate = dates[dates.length - 1]!;
      const params = new URLSearchParams({
        resource: "daily_log_dates",
        start: minDate,
        end: maxDate,
      });
      const data = await fetchClientData<ImportExistingDay[]>(`/api/client-data?${params}`);
      if (selection !== selectionRef.current) return;
      const existingDates = new Set(data.map(r => r.log_date));
      const { accepted: rows, errors, legacyCount } = reviewMealImport(candidates, data, toJstDateStr());
      if (errors.length) {
        setParsed(current => current && { ...current, rows, errors: [...current.errors, ...errors] });
      }
      const updates = rows.filter(row => existingDates.has(row.log_date));
      const clearedFields = (Object.keys(fieldLabels) as (keyof typeof fieldLabels)[])
        .filter(key => updates.some(row => row[key] === null || (key.startsWith("is_") && row[key] === false)))
        .map(key => fieldLabels[key]);
      setPreflight({
        ...computeImportPreflight(rows, errorCount + errors.length, existingDates), selection, clearedFields, legacyCount,
        updateDates: updates.map(row => row.log_date).sort(),
      });
    } catch (error) {
      if (selection !== selectionRef.current) return;
      setErrorMsg(
        "既存データの取得に失敗しました: " +
        (error instanceof Error ? error.message : "unknown error")
      );
      setResult("error");
    } finally {
      if (selection === selectionRef.current) setPreflightLoading(false);
    }
  }

  function reset() {
    if (importingRef.current) return;
    selectionRef.current++;
    setParsed(null);
    setFileName(null);
    setResult(null);
    setErrorMsg(null);
    setProgress(null);
    setPreflight(null);
    setPreflightLoading(false);
    setConfirming(false);
    setImportCount(null);
    setCsvDuplicateCount(0);
    requestAnimationFrame(() => fileRef.current?.focus());
  }

  async function handleImport() {
    if (importingRef.current || !parsed || !parsed.rows.length || !confirming ||
        preflightLoading || preflight?.selection !== selectionRef.current) return;
    importingRef.current = true;
    setConfirming(false);
    const total = parsed.rows.length;
    setProgress({ done: 0, total });
    let saved = 0;
    let skipped = 0;
    let unknown = 0;
    let failure = "";
    let refreshError = "";

    for (let i = 0; i < total; i += BATCH_SIZE) {
      const batch = parsed.rows.slice(i, i + BATCH_SIZE);
      try {
        const res = await importDailyLogs(batch);
        saved += res.count;
        skipped += res.skipped;
        if (!res.ok) {
          unknown = res.unknown;
          failure = res.message;
          break;
        }
        setProgress({ done: i + batch.length, total });
      } catch {
        // サーバーから結果を受け取れなかったバッチは、全行が保存済みの可能性もある。
        unknown = batch.length;
        failure = "通信が途切れたため、取り込みを停止しました。";
        break;
      }
    }

    if (saved > 0 || unknown > 0) {
      try {
        const refresh = await revalidateAfterImport();
        if (!refresh.ok) refreshError = refresh.message;
      } catch {
        refreshError = "ページを再読み込みしてください。";
      }
    }
    setImportCount({ saved, skipped, unknown, remaining: total - saved - skipped - unknown });
    setErrorMsg(failure
      ? failure + (refreshError ? " 表示を更新できませんでした。" + refreshError : "")
      : refreshError || null);
    setResult(failure ? "error" : "success");
    setProgress(null);
    importingRef.current = false;
  }

  const today = toJstDateStr();
  const isImporting = progress !== null;
  useSettingsRow("data", isImporting ? "CSVを取り込み中…" : undefined);

  return (
    <div className="min-w-0 [overflow-wrap:anywhere] rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
      <h2 className="mb-5 text-sm font-semibold text-slate-700 dark:text-slate-200">CSVの取り込み</h2>

      {/* ファイル選択エリア */}
      {!parsed ? (
        <label className="flex cursor-pointer focus-within:ring-2 focus-within:ring-blue-500 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 px-6 py-10 transition-colors hover:border-blue-400 hover:bg-blue-50 dark:border-slate-600 dark:bg-slate-800 dark:hover:border-blue-500 dark:hover:bg-blue-900/20">
          <Upload size={28} className="text-slate-400 dark:text-slate-500" />
          <div className="text-center">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">CSV ファイルを選択</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">日付ごとに既存の記録と照合します。確定まで保存されません。</p>
          </div>
          <input ref={fileRef} type="file" accept=".csv,text/csv" aria-label="CSV ファイルを選択" className="sr-only" onChange={handleFile} />
        </label>
      ) : (
        <div className="space-y-4">
          {/* ファイル情報 */}
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <FileText size={16} className="flex-shrink-0 text-slate-400 dark:text-slate-500" />
              <span className="truncate text-sm font-medium text-slate-700 dark:text-slate-200">{fileName}</span>
            </div>
            <button aria-label="ファイル選択を解除" disabled={isImporting} onClick={reset} className="ml-1 grid size-11 place-items-center disabled:opacity-40 flex-shrink-0 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
              <X size={16} />
            </button>
          </div>

          {parsed.columns.length > 0 && <ColumnPreview columns={parsed.columns} />}

          {/* 事前集計サマリー（照合中 or 結果表示） */}
          {parsed.rows.length > 0 && (
            preflightLoading ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500">
                <Loader2 size={14} className="animate-spin" />
                <span>既存データと照合中...</span>
              </div>
            ) : preflight ? (
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-700 dark:bg-slate-900">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">インポート内容</p>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,4.5rem),1fr))] gap-1 text-center">
                  <div className="rounded-lg bg-emerald-50 px-2 py-2 dark:bg-emerald-900/20">
                    <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{preflight.newCount.toLocaleString()}</p>
                    <p className="text-xs text-emerald-600 dark:text-emerald-400">新規追加</p>
                  </div>
                  <div className={`rounded-lg px-2 py-2 ${preflight.updateCount > 0 ? "bg-amber-50 dark:bg-amber-900/20" : "bg-slate-50 dark:bg-slate-800"}`}>
                    <p className={`text-lg font-bold ${preflight.updateCount > 0 ? "text-amber-700 dark:text-amber-400" : "text-slate-400 dark:text-slate-500"}`}>
                      {preflight.updateCount.toLocaleString()}
                    </p>
                    <p className={`text-xs ${preflight.updateCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-slate-400 dark:text-slate-500"}`}>
                      既存更新
                    </p>
                  </div>
                  <div className={`rounded-lg px-2 py-2 ${preflight.skipCount > 0 ? "bg-rose-50 dark:bg-rose-900/20" : "bg-slate-50 dark:bg-slate-800"}`}>
                    <p className={`text-lg font-bold ${preflight.skipCount > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-400 dark:text-slate-500"}`}>
                      {preflight.skipCount.toLocaleString()}
                    </p>
                    <p className={`text-xs ${preflight.skipCount > 0 ? "text-rose-500 dark:text-rose-400" : "text-slate-400 dark:text-slate-500"}`}>
                      スキップ
                    </p>
                  </div>
                </div>
                {preflight.dateRange && (
                  <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
                    対象期間: {preflight.dateRange.from} 〜 {preflight.dateRange.to}
                  </p>
                )}
                {parsed.columns.some(({ key }) => key === "calories") && (
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                    旧記録として週集計に含まれる食事　{preflight.legacyCount}件
                    <br />状態を指定しない場合、新規の食事は旧記録、確定済みの食事の変更は入力中になります。未来日は予定です。
                  </p>
                )}
                {preflight.clearedFields.length > 0 && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                    既存日の消去・解除対象　{preflight.clearedFields.join("、")}
                  </p>
                )}
              </div>
            ) : null
          )}

          {/* パースエラー詳細 */}
          {parsed.errors.length > 0 && (
            <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 dark:border-amber-700/50 dark:bg-amber-900/20">
              <p className="text-xs font-semibold text-amber-700 mb-1 dark:text-amber-400">
                スキップされた行（{parsed.errors.length} 件）
              </p>
              <ul className="space-y-0.5 max-h-24 overflow-y-auto">
                {parsed.errors.map((e) => (
                  <li key={e} className="text-xs text-amber-600 dark:text-amber-400">{e}</li>
                ))}
              </ul>
            </div>
          )}

          {/* CSV 内の同日重複通知 */}
          {csvDuplicateCount > 0 && (
            <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-700 dark:border-amber-700/50 dark:bg-amber-900/20 dark:text-amber-400">
              <p className="font-semibold mb-0.5">
                同じ日付の行が {csvDuplicateCount} 件重複していました
              </p>
              <p>各日付の最終値（最後に出現した行の値）を採用しました。件数はその後の数値に反映されています。</p>
            </div>
          )}

          {/* 有効なデータがない場合 */}
          {parsed.rows.length === 0 && parsed.errors.length === 0 && (
            <p className="text-sm text-slate-400 dark:text-slate-500">有効なデータが見つかりませんでした。</p>
          )}

          {/* プレビュー（最初の3行） */}
          {parsed.rows.length > 0 && (
            <div role="region" tabIndex={0} aria-label="CSVの先頭3件までのプレビュー" className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-700">
              <table className="w-full min-w-[28rem] text-xs">
                <thead className="bg-slate-50 border-b border-slate-100 dark:bg-slate-800 dark:border-slate-700">
                  <tr>
                    {["日付", "体重", "kcal", "食事状態", "P", "F", "C", "メモ"].map((h) => (
                      <th key={h} className="px-3 py-2 text-left font-semibold text-slate-400 dark:text-slate-500">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 dark:divide-slate-700/60">
                  {parsed.rows.slice(0, 3).map((r, i) => (
                    <tr key={`${r.log_date}-${i}`} className="dark:bg-slate-900">
                      <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">{r.log_date}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{previewValue(r.weight)}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{previewValue(r.calories)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600 dark:text-slate-300">
                        {r.log_date > today && r.calories ? "予定" :
                          r.nutrition_status ? nutritionStateLabels[r.nutrition_status] : r.nutrition_status === null ? "空欄" : "指定なし"}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{previewValue(r.protein)}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{previewValue(r.fat)}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{previewValue(r.carbs)}</td>
                      <td className="max-w-48 px-3 py-2 text-slate-500 dark:text-slate-400">{previewValue(r.note)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {parsed.rows.length > 3 && (
                <p className="px-3 py-1.5 text-xs text-slate-400 dark:text-slate-500">…他 {parsed.rows.length - 3} 件</p>
              )}
            </div>
          )}

          {/* 確認パネル（confirming=true のとき表示） */}
          {confirming && preflight && (
            <div className={`rounded-xl border px-4 py-4 ${
              preflight.updateCount > 0
                ? "border-amber-200 bg-amber-50 dark:border-amber-700/50 dark:bg-amber-900/20"
                : "border-blue-100 bg-blue-50 dark:border-blue-800/50 dark:bg-blue-900/20"
            }`}>
              <div className="flex items-start gap-2">
                {preflight.updateCount > 0 ? (
                  <AlertTriangle size={16} className="mt-0.5 flex-shrink-0 text-amber-600 dark:text-amber-400" />
                ) : (
                  <Upload size={16} className="mt-0.5 flex-shrink-0 text-blue-500 dark:text-blue-400" />
                )}
                <div className="text-sm">
                  {preflight.updateCount > 0 ? (
                    <>
                      <p className="font-semibold text-amber-700 dark:text-amber-400">
                        {preflight.updateCount.toLocaleString()} 件の既存データが上書きされます
                      </p>
                      <p className="mt-1 max-h-28 overflow-y-auto text-xs" tabIndex={0}>上書き対象日　{preflight.updateDates.join("、")}</p>
                      <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                        CSVにない列は保持します。食事状態と未来日の体重を除き、空欄は既存値を消去し、タグは空欄・false・0で解除します。
                      </p>
                      <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                        この操作は取り消せません。新規 {preflight.newCount} 件の追加と合わせて実行します。
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-blue-700 dark:text-blue-400">
                        {preflight.newCount.toLocaleString()} 件の新規データを追加します
                      </p>
                      <p className="mt-0.5 text-xs text-blue-500 dark:text-blue-400">
                        既存データへの上書きはありません。
                      </p>
                    </>
                  )}
                </div>
              </div>
              <p className="mt-2 text-xs">実行後は中止できません。完了までこの画面を開いたままにしてください。</p>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <button
                  onClick={() => setConfirming(false)}
                  className="min-h-11 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700"
                >
                  確認に戻る
                </button>
                <button
                  onClick={handleImport}
                  className={`flex min-h-11 items-center gap-2 rounded-xl px-5 py-2 text-sm font-semibold text-white ${
                    preflight.updateCount > 0
                      ? "bg-amber-700 hover:bg-amber-800"
                      : "bg-blue-600 hover:bg-blue-700"
                  }`}
                >
                  <Upload size={14} />
                  {parsed.rows.length.toLocaleString()}件を取り込む
                </button>
              </div>
            </div>
          )}

          {/* 進捗バー */}
          {progress && (
            <div role="status">
              <div className="mb-1 flex justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>インポート中...</span>
                <span>{progress.done} / {progress.total}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                <div
                  className="h-full rounded-full bg-blue-500 transition-all duration-300"
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
            </div>
          )}

          {/* 結果 */}
          {result === "success" && importCount && (
            <div role="status" className="space-y-2">
              <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-100 px-4 py-3 text-sm font-medium text-emerald-600 dark:bg-emerald-900/20 dark:border-emerald-700/50 dark:text-emerald-400">
                <CheckCircle2 size={16} />
                <span>
                  {importCount.saved.toLocaleString()} 件をインポートしました
                  {importCount.skipped > 0 && (
                    <span className="ml-1 text-amber-600 dark:text-amber-400">（{importCount.skipped.toLocaleString()} 件はスキップ）</span>
                  )}
                </span>
              </div>
              {errorMsg && (
                <p role="alert" className="text-sm text-amber-700 dark:text-amber-400">
                  保存後の表示を更新できませんでした。取り込み直さず、ページを再読み込みしてください。{errorMsg}
                </p>
              )}
            </div>
          )}
          {result === "error" && (
            <div role="alert" className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-100 px-4 py-3 text-sm text-rose-700 dark:bg-rose-900/20 dark:border-rose-700/50 dark:text-rose-400">
              <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">{importCount ? "インポートを途中で停止しました" : "インポートに失敗しました"}</p>
                {errorMsg && <p className="mt-0.5 text-xs">{errorMsg}</p>}
                {importCount && (
                  <>
                    <p className="mt-1">保存済み {importCount.saved} 件、スキップ {importCount.skipped} 件、未処理 {importCount.remaining} 件、結果不明 {importCount.unknown} 件</p>
                    <p className="mt-1 text-xs">保存済みの行は取り消されません。記録を確認してから、必要な行だけを選び直してください。</p>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ボタンエリア */}
          {parsed.rows.length > 0 && !importCount && !confirming && (
            <div className="flex flex-wrap justify-end gap-3">
              <button
                onClick={reset}
                disabled={isImporting}
                className="min-h-11 disabled:opacity-40 rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                キャンセル
              </button>
              <button
                onClick={() => setConfirming(true)}
                disabled={isImporting || preflightLoading || !preflight}
                className="flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                {isImporting
                  ? <><Loader2 size={14} className="animate-spin" /> インポート中...</>
                  : preflightLoading
                    ? <><Loader2 size={14} className="animate-spin" /> 照合中...</>
                    : <><Upload size={14} /> インポートを確認</>}
              </button>
            </div>
          )}
          {importCount && (
            <div className="flex justify-end">
              <button onClick={reset} className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-400 dark:hover:bg-slate-800">
                別のファイルを読み込む
              </button>
            </div>
          )}
        </div>
      )}

      <p className="mt-4 text-xs text-slate-600 dark:text-slate-300">Google Health の9列（歩数・睡眠・HRV・安静時心拍数・取得元・同期日時）は出力専用で、CSV から復元できません。</p>
      <details className="mt-3 rounded-xl bg-slate-50 px-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <summary className="cursor-pointer py-3 font-medium">CSVのサンプルと列の扱い</summary>
        <div className="space-y-2 pb-3 text-xs">
          <code className="block">log_date,weight,calories,protein,fat,carbs,nutrition_status,note<br />2026-04-01,70,2200,150,60,265,confirmed,サンプル</code>
          <p>食事状態（nutrition_status）は入力中なら draft、確定済みなら confirmed を指定します。空欄・列なしでは状態を指定しません。</p>
          <p>CSVにない列は保持します。食事状態と未来日の体重を除き、空欄は既存値を消去し、行動タグは空欄・false・0で解除します。</p>
          <p>カロリーとPFCがすべて0の場合は食事未記録として扱います。</p>
          <p>メモ（note）はダブルクォートで囲むと改行も取り込めます。同じ日付では最後の有効な行を使います。</p>
        </div>
      </details>
    </div>
  );
}
