"use client";
/**
 * ThemeSection — 設定画面のテーマ切り替えセクション
 *
 * ライト・システム・ダークの選択を現在のブラウザで即時反映する。
 */

import { Sun, Monitor, Moon } from "lucide-react";
import { useSettingsRow } from "./settingsRow";
import { useTheme } from "@/lib/hooks/useTheme";
import type { Theme } from "@/lib/hooks/useTheme";

const OPTIONS: { value: Theme; label: string; icon: React.ReactNode }[] = [
  { value: "light",  label: "ライト",   icon: <Sun  size={14} /> },
  { value: "system", label: "システム", icon: <Monitor size={14} /> },
  { value: "dark",   label: "ダーク",   icon: <Moon size={14} /> },
];

export function ThemeSection() {
  const { theme, setTheme } = useTheme();
  useSettingsRow("theme", OPTIONS.find(option => option.value === theme)?.label);
  return (
    <fieldset className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-700 dark:bg-slate-900">
      <legend className="sr-only">テーマ選択</legend>
      <h3 className="font-semibold">このブラウザの表示</h3>
      <p className="mb-5 mt-1 text-sm text-slate-600 dark:text-slate-300">
        選ぶとこのブラウザにすぐ反映されます。「システム」は端末の配色に合わせて切り替わります。
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] gap-3">
        {OPTIONS.map(({ value, label, icon }) => (
          <label key={value} className="cursor-pointer rounded-xl border border-slate-300 p-2 has-checked:border-blue-600 has-checked:ring-1 has-checked:ring-blue-600 has-focus-visible:outline-2 has-focus-visible:outline-offset-4 dark:border-slate-600 dark:has-checked:border-blue-400">
            <span aria-hidden className={"mb-3 block rounded-lg border border-slate-200 p-2 " +
              (value === "dark" ? "bg-slate-900" : value === "system" ? "bg-linear-to-r from-white from-50% to-slate-900 to-50%" : "bg-white")}>
              <span className="mb-2 block h-2 w-1/3 rounded-full bg-blue-500" />
              <span className="block h-6 rounded border border-slate-400/40 bg-slate-400/20" />
              <span className="mt-2 block h-1.5 w-2/3 rounded-full bg-slate-400" />
            </span>
            <span className="flex flex-wrap items-center justify-center gap-1.5 text-sm font-medium">
              <input type="radio" name="theme" value={value} checked={theme === value}
                onChange={() => setTheme(value)} className="size-4 accent-blue-600" />
              <span aria-hidden>{icon}</span>{label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
