"use client";

import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { isValidDateParam, toJstDateStr } from "@/lib/utils/date";

function todayStr() { return toJstDateStr(); }
function firstOfMonthStr() {
  // JST 基準で今月1日を返す
  const today = toJstDateStr();
  return today.slice(0, 7) + "-01";
}

const kinds = {
  daily_logs: "日次記録・Google Health",
  food_master: "食品マスタ",
  predictions: "予測データ",
};

export function ExportSection() {
  const [table, setTable] = useState<keyof typeof kinds>("daily_logs");
  const [review, setReview] = useState(false);
  const [checked, setChecked] = useState(false);
  const startInput = useRef<HTMLInputElement>(null);
  const endInput = useRef<HTMLInputElement>(null);
  const [start, setStart] = useState(firstOfMonthStr);
  const [end, setEnd] = useState(todayStr);

  const daily = table === "daily_logs";
  const startError = daily && !isValidDateParam(start);
  const endError = daily && (!isValidDateParam(end) || (!startError && start > end));

  function check() {
    setChecked(true);
    if (startError) startInput.current?.focus();
    else if (endError) endInput.current?.focus();
    else setReview(true);
  }

  function download() {
    if (!review || startError || endError) return;
    const params = new URLSearchParams({ table });
    if (table === "daily_logs") {
      params.set("start", start);
      params.set("end", end);
    }
    const url = `/api/export?${params.toString()}`;
    const a = document.createElement("a");
    a.href = url;
    a.click();
  }

  const field = "mt-2 min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-transparent px-3 dark:border-slate-600";
  return (
    <section className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm sm:p-6 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="text-base font-semibold">CSVの書き出し</h3>
      <label className="block">書き出すデータ
        <select value={table} className={field} onChange={e => {
          setTable(e.target.value as keyof typeof kinds);
          setReview(false);
          setChecked(false);
        }}>
          {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {daily ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="min-w-0">開始日
              <input ref={startInput} type="date" value={start} required className={field}
                aria-invalid={checked && startError} aria-describedby={checked && startError ? "date-error" : undefined}
                onChange={e => { setStart(e.target.value); setReview(false); }} />
            </label>
            <label className="min-w-0">終了日
              <input ref={endInput} type="date" value={end} required className={field}
                aria-invalid={checked && endError} aria-describedby={checked && endError ? "date-error" : undefined}
                onChange={e => { setEnd(e.target.value); setReview(false); }} />
            </label>
          </div>
          {checked && (startError || endError) && (
            <p id="date-error" role="alert" className="text-rose-700 dark:text-rose-300">
              {startError || !isValidDateParam(end) ? "開始日と終了日を入力してください。" : "終了日は開始日以降の日付を選択してください。"}
            </p>
          )}
          <p>開始日・終了日を含みます。Google Healthの連携データは出力専用で、CSVからは復元できません。</p>
        </>
      ) : <p>登録されている{ kinds[table] }を全件書き出します。</p>}
      {review && (
        <p role="status" className="rounded-xl bg-blue-50 p-4 dark:bg-blue-950">
          {kinds[table]}　{daily ? start + " 〜 " + end : "全件"}
        </p>
      )}
      <button type="button" className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 font-semibold text-white sm:w-auto"
        onClick={review ? download : check}>
        <Download size={16} aria-hidden />{review ? "CSVを書き出す" : "書き出し内容を確認"}
      </button>
    </section>
  );
}
