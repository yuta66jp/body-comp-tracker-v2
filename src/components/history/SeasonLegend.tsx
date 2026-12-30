import { Eye, EyeOff, LockKeyhole } from "lucide-react";

export interface SeasonSeries {
  id: number;
  name: string;
  index: number;
}

const colors = [
  "text-blue-600 dark:text-blue-300", "text-teal-700 dark:text-teal-300",
  "text-violet-600 dark:text-violet-300", "text-amber-700 dark:text-amber-400",
  "text-rose-600 dark:text-rose-300", "text-sky-700 dark:text-sky-300",
  "text-lime-700 dark:text-lime-300", "text-fuchsia-700 dark:text-fuchsia-300",
];
const patterns = ["9 3", "7 3", "2 3", "10 3 2 3", "5 3", "1 4", "8 4 1 4"];
export const seriesColor = (index: number) => colors[index % colors.length]!;
export const seriesPattern = (index: number, base: boolean) =>
  base ? undefined : patterns[index % patterns.length];

export function SeriesMark({ index, base }: { index: number; base: boolean }) {
  const shape = index % 5;
  return (
    <g fill="currentColor" strokeWidth="1.3" className="stroke-white dark:stroke-slate-900">
      {base || shape === 0 ? <circle r={base ? 5.5 : 4} />
        : shape === 1 ? <rect x="-4" y="-4" width="8" height="8" rx="1" />
        : shape === 2 ? <polygon points="0,-6 6,0 0,6 -6,0" />
        : <polygon points="0,-6 5,4 -5,4" transform={shape === 4 ? "rotate(180)" : undefined} />}
    </g>
  );
}

export function SeasonLegend({ series, base, checked, locked, onToggle }: {
  series: SeasonSeries;
  base: boolean;
  checked: boolean;
  locked: boolean;
  onToggle: (id: number) => void;
}) {
  const Icon = base ? LockKeyhole : checked ? Eye : EyeOff;
  return (
    <button type="button" className="flex min-h-11 w-full items-center gap-1.5 text-left text-xs font-medium enabled:hover:text-blue-600 focus-visible:outline-blue-500 sm:text-sm"
      disabled={locked} aria-pressed={checked}
      aria-label={series.name + (base ? "（基準）" : locked ? "（比較先）" : checked ? "を非表示" : "を表示")}
      onClick={() => onToggle(series.id)}>
      <Icon size={15} aria-hidden="true" className="shrink-0 text-slate-500 dark:text-slate-300" />
      <svg aria-hidden="true" width="26" height="14" className={`shrink-0 ${seriesColor(series.index)} ${checked ? "" : "opacity-40"}`}>
        <line x1="0" x2="26" y1="7" y2="7" stroke="currentColor" strokeDasharray={seriesPattern(series.index, base)} strokeWidth={base ? 3 : 2} />
        <g transform="translate(13 7)"><SeriesMark index={series.index} base={base} /></g>
      </svg>
      <span className="min-w-0 [overflow-wrap:anywhere]">{series.name}</span>
    </button>
  );
}
