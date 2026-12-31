"use client";

import { useState, type ReactNode } from "react";
import { ChevronRight, ClipboardCheck, Download, Upload } from "lucide-react";

const entries = [
  ["quality", "記録の確認", ClipboardCheck],
  ["output", "CSVの書き出し", Download],
  ["input", "CSVの取り込み", Upload],
] as const;

export function SettingsData({ summary, quality, output, input }: {
  summary: string | null;
  quality: ReactNode;
  output: ReactNode;
  input: ReactNode;
}) {
  const [selected, setSelected] = useState<typeof entries[number][0] | null>(null);
  const hints = { quality: summary, output: "日次記録・食品マスタ・予測データ", input: "日次記録の追加と更新" };
  const panels = { quality, output, input };
  function choose(id: typeof selected) {
    const focus = id ? "records-back" : "records-" + selected;
    setSelected(id);
    requestAnimationFrame(() => document.getElementById(focus)?.focus());
  }

  return (
    <div className="space-y-4">
      {!selected && (
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
          {entries.map(([id, name, Icon]) => id === "quality" && summary === null ?
            <div key={id}>{quality}</div> : (
              <button key={id} id={"records-" + id} type="button" onClick={() => choose(id)}
                className="flex w-full items-center gap-3 rounded-xl px-4 py-5 text-left hover:bg-blue-50 dark:hover:bg-blue-950">
                <Icon aria-hidden size={19} className="shrink-0 text-blue-600 dark:text-blue-300" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{name}</span>
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">{hints[id]}</span>
                </span>
                <ChevronRight aria-hidden size={16} />
              </button>
            ))}
        </div>
      )}
      {selected && <button id="records-back" type="button" onClick={() => choose(null)}
        className="min-h-11 text-sm font-medium text-blue-700 dark:text-blue-300">記録とCSVの一覧に戻る</button>}
      {entries.map(([id]) => (id !== "quality" || summary !== null || selected === id) && (
        <div key={id} className={selected === id ? "min-w-0" : "hidden"}>{panels[id]}</div>
      ))}
    </div>
  );
}
