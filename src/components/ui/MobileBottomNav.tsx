"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import {
  LayoutDashboard,
  PieChart,
  Zap,
  CalendarDays,
  MoreHorizontal,
  X,
  BarChart2,
  Database,
  Settings2,
} from "lucide-react";
import { isActiveNav } from "@/lib/utils/nav";
import { SignOutButton } from "@/components/auth/SignOutButton";

const PRIMARY_TABS = [
  { href: "/",        label: "ホーム",  icon: LayoutDashboard },
  { href: "/macro",   label: "栄養",    icon: PieChart },
  { href: "/tdee",    label: "TDEE",    icon: Zap },
  { href: "/history", label: "シーズン",    icon: CalendarDays },
] as const;

const MORE_ITEMS = [
  { href: "/forecast-accuracy", label: "予測精度", icon: BarChart2 },
  { href: "/foods",             label: "食品DB",   icon: Database },
  { href: "/settings",          label: "設定",     icon: Settings2 },
] as const;

export function MobileBottomNav() {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  const triggerRef   = useRef<HTMLButtonElement>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);
  const sheetRef     = useRef<HTMLDivElement>(null);

  const moreActive = MORE_ITEMS.some((item) => isActiveNav(pathname, item.href));

  // Escape キーでシートを閉じ、トリガーボタンにフォーカスを戻す
  useEffect(() => {
    if (!moreOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [moreOpen]);

  // シートが開いたとき最初のリンクにフォーカス
  useEffect(() => {
    if (moreOpen) {
      firstLinkRef.current?.focus();
    }
  }, [moreOpen]);

  // body スクロール抑止: シート表示中に背景がスクロールしないようにする
  useEffect(() => {
    if (moreOpen) {
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [moreOpen]);

  // フォーカストラップ: Tab / Shift+Tab でシート外へフォーカスが抜けないようにする
  useEffect(() => {
    if (!moreOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const sheet = sheetRef.current;
      if (!sheet) return;
      const focusable = Array.from(
        sheet.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [moreOpen]);

  function closeSheet() {
    setMoreOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <>
      {/* ── More sheet ───────────────────────────────────────────────── */}
      {moreOpen && (
        <>
          {/* backdrop — タップで閉じる・半透明 dim で開閉を視覚的に示す */}
          <div
            className="fixed inset-0 z-30 bg-black/30"
            onClick={closeSheet}
            aria-hidden="true"
          />
          {/* sheet 本体。role="dialog" + aria-modal でスクリーンリーダーに認識させる */}
          <div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="その他のページ"
            className="fixed left-0 right-0 z-40 border-t border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900"
            style={{
              bottom:
                "calc(var(--bottom-nav-height, 56px) + env(safe-area-inset-bottom, 0px))",
            }}
          >
            <div className="mx-auto flex max-w-screen-xl flex-col px-4 py-2">
              {MORE_ITEMS.map(({ href, label, icon: Icon }, index) => {
                const active = isActiveNav(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    ref={index === 0 ? firstLinkRef : undefined}
                    aria-current={active ? "page" : undefined}
                    onClick={closeSheet}
                    className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-colors ${
                      active
                        ? "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                        : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon size={18} className={active ? "text-blue-600" : ""} />
                    {label}
                  </Link>
                );
              })}
              <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-700">
                <div className="flex items-center justify-between rounded-xl px-3 py-2">
                  <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
                    ログアウト
                  </span>
                  <SignOutButton />
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── Bottom tab bar ───────────────────────────────────────────── */}
      <nav
        aria-label="モバイルナビゲーション"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden dark:border-slate-700 dark:bg-slate-900/95"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="mx-auto flex max-w-screen-xl items-stretch">
          {/* 主要タブ */}
          {PRIMARY_TABS.map(({ href, label, icon: Icon }) => {
            const active = isActiveNav(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex flex-auto flex-col items-center justify-center gap-0.5 px-0.5 py-2 text-xs min-[360px]:flex-1 font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 ${
                  active
                    ? "text-blue-700 dark:text-blue-300"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Icon
                  size={20}
                  className={`flex-shrink-0 ${active ? "text-blue-600" : ""}`}
                />
                <span>{label}</span>
              </Link>
            );
          })}

          {/* その他ボタン */}
          <button
            ref={triggerRef}
            type="button"
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            aria-label="その他のナビゲーションを開く"
            onClick={() => setMoreOpen((prev) => !prev)}
            className={`flex flex-auto flex-col items-center justify-center gap-0.5 px-0.5 py-2 text-xs min-[360px]:flex-1 font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 ${
              moreActive || moreOpen
                ? "text-blue-700 dark:text-blue-300"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            {moreOpen ? (
              <X size={20} />
            ) : (
              <MoreHorizontal
                size={20}
                className={moreActive ? "text-blue-600" : ""}
              />
            )}
            <span>その他</span>
          </button>
        </div>
      </nav>
    </>
  );
}
