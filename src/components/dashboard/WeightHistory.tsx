import { addDaysStr, dateRangeStr } from "@/lib/utils/date";
import type { DashboardDailyLog } from "@/lib/supabase/types";

export function weightHistory(logs: DashboardDailyLog[], today: string) {
  const byDate = new Map(logs.map(log => [log.log_date, log.weight]));
  return dateRangeStr(addDaysStr(today, -13) ?? today, today)
    .map(date => ({ date, weight: byDate.get(date) ?? null }));
}

type History = ReturnType<typeof weightHistory>;

export function WeightHistory({ days }: { days: History }) {
  const values = days.flatMap(({ weight }) => weight === null ? [] : [weight]);
  if (!values.length) return <p className="py-5 text-sm text-slate-500 dark:text-slate-400">直近14日は未測定です</p>;

  const max = Math.ceil(Math.max(...values) * 10) / 10 + 0.1;
  const min = Math.floor(Math.min(...values) * 10) / 10 - 0.1;
  const dateLabel = (i: number) => days[i]?.date.slice(5).replace("-", "/");
  const points = days.map(({ weight }, i) => weight === null ? null : ({
    x: 4 + i * 292 / 13, y: 4 + (max - weight) * 56 / (max - min),
  }));
  const measurements = days.flatMap(({ date, weight }) => weight === null ? [] : [`${date} ${weight.toFixed(1)}kg`]);
  return (
    <figure className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-xs tabular-nums text-slate-600 dark:text-slate-300">
      <div className="flex flex-col justify-between text-right leading-none" aria-hidden>
        <span>{max.toFixed(1)}</span><span>kg</span><span>{min.toFixed(1)}</span>
      </div>
      <svg viewBox="0 0 300 64" preserveAspectRatio="none" className="h-16 w-full text-teal-600 lg:h-20 dark:text-teal-400"
        role="img" aria-label={`直近14日の実測体重、${values.length}件。${measurements.join("、")}`}>
        {[4, 32, 60].map(y => <line key={y} x1={0} x2={300} y1={y} y2={y} stroke="currentColor" strokeDasharray="3 3" opacity=".2" />)}
        {points.map((point, i) => {
          if (!point) return null;
          const prev = points[i - 1];
          return (
            <g key={i}>
              {prev && <>
                <path d={`M${prev.x},${prev.y} L${point.x},${point.y} V64 H${prev.x}Z`} fill="currentColor" opacity=".08" />
                <line x1={prev.x} y1={prev.y} x2={point.x} y2={point.y} stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              </>}
              <circle cx={point.x} cy={point.y} r={0.1} fill="currentColor" stroke="currentColor" strokeWidth={i === 13 ? 7 : 4} vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}
      </svg>
      <figcaption className="col-span-2 mt-0.5 flex flex-wrap justify-between gap-x-1 min-[360px]:col-start-2 min-[360px]:col-span-1">
        <span>{dateLabel(0)}</span><span>実測・直近14日</span><span>{dateLabel(13)}</span>
      </figcaption>
    </figure>
  );
}
