"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isActiveNav } from "@/lib/utils/nav";
import {
  LayoutDashboard,
  CalendarDays,
  Database,
  Settings2,
  PieChart,
  Zap,
  BarChart2,
} from "lucide-react";
import { SignOutButton } from "@/components/auth/SignOutButton";

const NAV_ITEMS = [
  { href: "/",                   label: "ホーム", icon: LayoutDashboard },
  { href: "/macro",              label: "栄養",          icon: PieChart },
  { href: "/tdee",               label: "TDEE",          icon: Zap },
  { href: "/history",            label: "シーズン",          icon: CalendarDays },
  { href: "/forecast-accuracy",  label: "予測精度",      icon: BarChart2 },
  { href: "/foods",              label: "食品DB",        icon: Database },
  { href: "/settings",           label: "設定",          icon: Settings2 },
];

export function NavBar() {
  const pathname = usePathname();

  return (
    <nav aria-label="メインナビゲーション" className="sticky top-0 z-20 hidden border-b border-slate-200/80 bg-white/80 backdrop-blur-md md:block dark:border-slate-700/60 dark:bg-slate-900/80">
      <div className="mx-auto flex max-w-screen-xl items-center gap-0.5 px-4 py-2.5">
        {/* ロゴ */}
        <div className="mr-2 flex items-center gap-2 lg:mr-5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600">
            <span className="text-[11px] font-black tracking-tight text-white">BC</span>
          </div>
          <span className="hidden text-sm font-bold text-slate-800 dark:text-slate-300 lg:block">Tracker</span>
        </div>

        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = isActiveNav(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`group flex items-center gap-1.5 rounded-xl px-2 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-500 lg:px-3 transition-all duration-150 ${
                active
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                  : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              }`}
            >
              <Icon
                size={16}
                className={`flex-shrink-0 transition-transform duration-150 group-hover:scale-110 ${
                  active ? "text-blue-600" : ""
                }`}
              />
              <span className="hidden sm:inline">{label}</span>
            </Link>
          );
        })}
        <SignOutButton />
      </div>
    </nav>
  );
}
