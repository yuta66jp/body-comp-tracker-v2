import { Target, Scale, CalendarCheck, Info } from "lucide-react";
import type { Week } from "@/lib/queries/weeklyForecasts";
import { kg, weekStatus, type performanceFor } from "@/lib/utils/weekMetrics";
import { muted, panel, range, reasonText } from "./presentation";

export function Summary({ perf, latest, openPast }: {
  perf: ReturnType<typeof performanceFor>; latest?: Week; openPast: () => void;
}) {
  if (!perf.count) {
    const status = latest && weekStatus(latest);
    return <div className={panel}>
      <h2 className="font-bold">{!latest ? "予測の記録を収集中です" : status === "評価済み" ? "評価週を収集中です" : status}</h2>
      <p className={"mt-2 " + muted}>{!latest ? "最初の予測と7日分の実測がそろうと、ここに実績が表示されます。" :
        latest.mode !== "served" ? reasonText(latest) + "。最終測定日　" + (latest.observed_until ?? "なし")
          : status === "記録不足" ? `${range(latest)}の実測は${latest.score?.valid_days}/7日分です。`
            : `${latest.week_end}までが対象です。日曜に予測した週を、終了後に7日分の実測で評価します。`}</p>
      <button type="button" className="mt-3 min-h-11 font-semibold text-blue-700 dark:text-blue-300" onClick={openPast}>過去の検証を見る →</button>
    </div>;
  }
  const direction = kg(perf.bias) === "0.00" ? "ほぼ同じ" : perf.bias! > 0 ? "高め" : "低め";
  return <details className="rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 to-white shadow-sm dark:border-slate-700 dark:from-blue-950/40 dark:to-slate-900">
    <summary className="grid cursor-pointer list-none grid-cols-[1.1fr_1.23fr_.85fr] items-stretch divide-x divide-slate-200 py-4 dark:divide-slate-700 sm:grid-cols-3 sm:py-6">
      {[
        { label: "平均のずれ", icon: Target, text: kg(perf.mae), unit: "kg" },
        { label: "予測の偏り", icon: Scale, text: kg(perf.bias, true), unit: "kg" },
        { label: "評価済み", icon: CalendarCheck, text: String(perf.count), unit: "週" },
      ].map(({ label, icon: Icon, text, unit }, i) => <span key={label} className="flex min-w-0 flex-col justify-center gap-1.5 px-1 text-center sm:px-5 sm:text-left md:px-8">
        <span className="flex flex-wrap items-center justify-center gap-1 text-[0.6875rem] font-medium text-slate-600 dark:text-slate-300 sm:justify-start sm:text-sm">
          <Icon size={17} className="mr-1 hidden sm:inline" aria-hidden />{label}
          {i === 0 && <Info size={13} aria-label="指標の見方" />}
        </span>
        <span className="flex flex-wrap items-baseline justify-center gap-x-1 sm:justify-start">
          <strong className={"text-[clamp(1rem,5.3vw,1.25rem)] tracking-tight tabular-nums sm:text-3xl " +
            (i === 0 ? "text-blue-700 dark:text-blue-400 md:text-4xl" : "")}>{text}</strong>
          <span className="text-xs font-medium sm:text-sm">{unit}</span>
          {i === 1 && <span className="w-full text-[0.6875rem] text-slate-600 dark:text-slate-300 sm:ml-1 sm:w-auto sm:text-sm">{direction}</span>}
        </span>
      </span>)}
    </summary>
    <div className={"space-y-1 border-t border-slate-200 p-4 dark:border-slate-700 " + muted}>
      <p>日曜日に予測した7日間の平均と、同じ期間の実測平均を比較します。実測が7日分そろった週が対象です。</p>
      <p>平均のずれは差の絶対値の平均です。偏りは予測から実測を引いた差の平均で、プラスなら高め、マイナスなら低めです。</p>
    </div>
  </details>;
}
