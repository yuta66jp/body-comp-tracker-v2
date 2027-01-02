"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Activity, ChevronLeft, ChevronRight, Database, Flag, HeartPulse, Monitor, ShieldCheck, Utensils } from "lucide-react";
import { RowContext, type SettingPage } from "./settingsRow";

const groups = [
  { title: "目標とプロフィール", items: ["season", "macro", "profile"] },
  { title: "アプリとデータ", items: ["health", "security", "theme", "data"] },
] as const;

const rows = {
  season: ["シーズンと体重目標", Flag, "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300"],
  macro: ["摂取目標", Utensils, "bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-300"],
  profile: ["身体情報・活動量", Activity, "bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"],
  health: ["Google Health", HeartPulse, "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"],
  security: ["セキュリティ", ShieldCheck, "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300"],
  theme: ["表示テーマ", Monitor, "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"],
  data: ["記録の確認とCSV", Database, "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"],
} as const;

interface MenuProps {
  panels: Record<SettingPage, ReactNode>;
  summaries: Record<SettingPage, string>;
}

export function resolveSettingPage(url: URL): SettingPage | null {
  if (url.searchParams.has("google_health")) return "health";
  if (url.hash === "#settings-heading-macro") return "macro";
  const name = url.hash.replace(/^#settings-/, "");
  return Object.hasOwn(rows, name) ? name as SettingPage : null;
}

export function SettingsMenu({ panels, summaries }: MenuProps) {
  const [selected, setSelected] = useState<SettingPage | null>(null);
  const [overrides, setOverrides] = useState<Partial<Record<SettingPage, string>>>({});
  const update = useCallback((id: SettingPage, text?: string) => {
    setOverrides(prev => prev[id] === text ? prev : { ...prev, [id]: text });
  }, []);

  const current = useRef<SettingPage | null>(null);
  const show = useCallback((id: SettingPage | null) => {
    const previous = current.current;
    if (previous === id) return;
    current.current = id;
    setSelected(id);
    requestAnimationFrame(() => {
      if (current.current !== id) return;
      const el = document.getElementById(id ? "detail-" + id : "menu-" + previous);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView?.({ block: id ? "start" : "nearest" });
    });
  }, []);

  function open(id: SettingPage | null) {
    if (selected === id) return;
    if (!id && history.state?.fromSettingsList) {
      history.back();
      return;
    }
    const url = new URL(location.href);
    url.searchParams.delete("google_health");
    url.hash = id ? "settings-" + id : "";
    if (id) history.pushState({ fromSettingsList: !selected }, "", url);
    else history.replaceState(null, "", url);
    show(id);
  }

  useEffect(() => {
    function restore() {
      const url = new URL(location.href);
      const page = resolveSettingPage(url);
      // 認可結果は連携詳細の初回通知で消費し、再読込では状態だけを表示する。
      if (url.searchParams.has("google_health")) {
        url.searchParams.delete("google_health");
        url.hash = "settings-health";
        history.replaceState(null, "", url);
      }
      show(page);
    }
    const frame = requestAnimationFrame(restore);
    window.addEventListener("popstate", restore);
    window.addEventListener("hashchange", restore);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("popstate", restore);
      window.removeEventListener("hashchange", restore);
    };
  }, [show]);

  return (
    <RowContext.Provider value={update}>
      <div className="grid min-w-0 items-start gap-6 pb-6 md:grid-cols-[minmax(15rem,28%)_minmax(0,1fr)] lg:gap-8">
        <nav aria-label="設定項目" className={selected ? "hidden md:block" : "block"}>
          <h1 className="mb-5 text-xl font-bold tracking-tight sm:text-2xl">設定</h1>
          {groups.map(group => (
            <section key={group.title} className="mb-5">
              <h2 className="mb-2 px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">{group.title}</h2>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
                {group.items.map(id => {
                  const [label, Icon, color] = rows[id];
                  const active = (selected ?? "season") === id;
                  const summary = overrides[id] ?? summaries[id];
                  return (
                    <button key={id} id={"menu-" + id} type="button" aria-controls={"panel-" + id}
                      aria-current={active ? "page" : undefined} onClick={() => open(id)}
                      className={"flex min-h-16 w-full items-center gap-3 px-3 py-3 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 dark:hover:bg-slate-800 " +
                        (active ? "md:bg-blue-50 md:text-blue-700 dark:md:bg-blue-950/60 dark:md:text-blue-300" : "")}>
                      <span className={"grid size-9 shrink-0 place-items-center rounded-xl " + color}><Icon size={18} aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{label}{id === "macro" && <span className="md:hidden">（カロリー・PFC）</span>}</span>
                        <span className={"mt-0.5 block text-xs " + (summary === "未保存の変更あり" ? "text-amber-700 dark:text-amber-300" : "text-slate-500 dark:text-slate-400")}>{summary}</span>
                      </span>
                      <ChevronRight aria-hidden size={16} className="shrink-0 text-slate-400" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </nav>
        <div className={selected ? "min-w-0" : "hidden min-w-0 md:block"}>
          <button className="mb-3 flex min-h-11 items-center gap-1 text-sm font-semibold text-blue-700 md:hidden dark:text-blue-300"
            aria-label="設定一覧に戻る" type="button" onClick={() => open(null)}><ChevronLeft size={16} />設定</button>
          {groups.flatMap(group => group.items.map(id => (
            <div key={id} id={"panel-" + id} className={(selected ?? "season") === id ? "min-w-0 space-y-4" : "hidden"}>
              <h2 id={"detail-" + id} tabIndex={-1} className="scroll-mt-24 text-xl font-bold tracking-tight outline-none">{rows[id][0]}</h2>
              {(id !== "security" || selected === id) && panels[id]}
            </div>
          )))}
        </div>
      </div>
    </RowContext.Provider>
  );
}
