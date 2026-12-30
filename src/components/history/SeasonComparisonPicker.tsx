"use client";

import { useId, useRef, useState } from "react";
import { ChartNoAxesCombined, ChevronDown, SlidersHorizontal } from "lucide-react";
import type { Season, SeasonPhase } from "@/lib/domain/season";
import {
  updateSeasonSelection,
  type SeasonSelection,
  type SeasonSelectionAction,
} from "@/lib/utils/seasonSelection";

interface PickerRecord {
  season: Pick<Season, "id" | "phase" | "startDate" | "status">;
  seriesLabel: string;
}

interface SeasonComparisonPickerProps {
  records: readonly PickerRecord[];
  selection: SeasonSelection;
  onChange: (next: SeasonSelection) => void;
}

const group = "flex items-stretch gap-0.5 rounded-xl bg-slate-200/75 p-1 dark:bg-slate-800";
const button = "min-h-11 flex-auto whitespace-nowrap rounded-lg px-1 text-sm font-semibold sm:px-2 focus-visible:outline-2 focus-visible:outline-blue-500 md:px-4";
const control = "min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-2 text-sm font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const inactive = "text-slate-600 hover:bg-white/60 dark:text-slate-300 dark:hover:bg-slate-700";

export function SeasonComparisonPicker({ records, selection, onChange }: SeasonComparisonPickerProps) {
  const { phase, baseId, peerId, visibleIds, mode } = selection;
  const [openPhase, setOpenPhase] = useState<SeasonPhase | null>(null);
  // ボタンのフォーカスを維持し、切替が成立したときだけ前フェーズのパネルを閉じる。
  if (openPhase !== null && openPhase !== phase) setOpenPhase(null);
  const panelOpen = openPhase !== null && openPhase === phase;
  const multiButton = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  if (!phase || baseId === null) return null;

  const candidates = records.filter(({ season }) => season.phase === phase).sort((a, b) =>
    b.season.startDate.localeCompare(a.season.startDate) || b.season.id - a.season.id
  );
  const total = candidates.length;
  const phases = (["Cut", "Bulk"] as const).map((value) => ({
    value,
    name: value === "Cut" ? "減量期" : "増量期",
    count: records.filter(({ season }) => season.phase === value).length,
  })).filter(({ count }) => count > 0);
  const modes = [
    { value: "pair", name: "2件比較" },
    { value: "multi", name: "複数選択" },
    { value: "all", name: `全${total}件` },
  ] as const;
  const options = candidates.map(({ season, seriesLabel }) => ({
    id: season.id,
    label: candidates.some((r) => r.seriesLabel === seriesLabel && r.season.id !== season.id)
      ? `${seriesLabel} (#${season.id})`
      : seriesLabel,
  }));

  function change(action: SeasonSelectionAction) {
    onChange(updateSeasonSelection(records, selection, action));
  }

  function closePanel() {
    setOpenPhase(null);
    multiButton.current?.focus();
  }

  return (
    <section
      aria-label="シーズン比較の条件"
      className="min-w-0 space-y-2 text-slate-800 md:space-y-3 dark:text-slate-100"
      onKeyDown={(event) => {
        if (event.key === "Escape" && panelOpen) {
          event.preventDefault();
          closePanel();
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-lg font-bold md:text-xl">
          <ChartNoAxesCombined aria-hidden="true" className="hidden size-7 rounded-lg bg-blue-600 p-1 text-white min-[370px]:block dark:bg-blue-300 dark:text-slate-900" />
          シーズン比較
        </h1>
        {phases.length === 1 ? (
          <span className="text-sm font-medium">{phases[0]!.name} {total}件</span>
        ) : (
          <div role="group" aria-label="比較するフェーズ" className={`${group} max-w-full`}>
            {phases.map(({ value, count, name }) => (
              <button
                key={value}
                type="button"
                aria-pressed={value === phase}
                className={`${button} ${value === phase ? "bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-300" : inactive}`}
                onClick={() => {
                  if (phase !== value) change({ type: "phase", phase: value });
                }}
              >
                {name} <span className="text-xs">{count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {total > 1 && (
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
          {total > 2 && (
            <div role="group" aria-label="比較モード" className={`${group} max-w-full`}>
              {modes.map(({ name, value }) => (
                <button
                  key={value}
                  type="button"
                  ref={value === "multi" ? multiButton : undefined}
                  aria-pressed={mode === value}
                  aria-controls={value === "multi" ? panelId : undefined}
                  aria-expanded={value === "multi" ? panelOpen : undefined}
                  className={`${button} ${mode === value ? "bg-blue-600 text-white shadow-sm dark:bg-blue-300 dark:text-slate-950" : inactive}`}
                  onClick={() => {
                    setOpenPhase(value === "multi" ? phase : null);
                    change({ type: "mode", mode: value });
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}

          <div className="grid min-w-0 grid-cols-2 gap-2 md:w-96 md:gap-3">
            <label className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
              基準
              <select
                aria-label="基準シーズン"
                className={`${control} flex-1 text-ellipsis`}
                value={baseId}
                onChange={(event) => change({ type: "base", id: Number(event.target.value) })}
              >
                {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            {total === 2 ? (
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                <span className="shrink-0">比較先</span>
                <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                  {options.find(({ id }) => id === peerId)?.label}
                </span>
              </div>
            ) : mode === "pair" && !panelOpen ? (
              <label className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                比較先
                <select
                  aria-label="比較先"
                  className={`${control} flex-1 text-ellipsis`}
                  value={peerId ?? ""}
                  onChange={(event) => change({ type: "peer", id: Number(event.target.value) })}
                >
                  {options.filter(({ id }) => id !== baseId)
                    .map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
            ) : (
              <button
                type="button"
                aria-expanded={panelOpen}
                aria-controls={panelId}
                className={`${control} flex items-center justify-center gap-1.5`}
                onClick={() => setOpenPhase(panelOpen ? null : phase)}
              >
                <SlidersHorizontal aria-hidden="true" size={16} className="hidden min-[365px]:block" />
                表示 {visibleIds.length}/{total}件
                <ChevronDown aria-hidden="true" size={15} className={panelOpen ? "rotate-180" : ""} />
              </button>
            )}
          </div>
        </div>
      )}

      {total > 2 && panelOpen && (
        <div id={panelId} className="rounded-2xl border border-slate-200 bg-white px-3 pb-3 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm font-semibold">
            <span aria-live="polite">比較するシーズン（{visibleIds.length}件）</span>
            <button type="button" className="min-h-11 px-1 text-blue-700 dark:text-blue-300" onClick={closePanel}>閉じる</button>
          </div>
          <div role="group" aria-label="表示するシーズン" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {options.map(({ id, label }) => {
              const checked = visibleIds.includes(id);
              return (
                <label
                  key={id}
                  className={`flex min-h-11 min-w-0 items-center gap-2 rounded-lg border px-2 py-1 text-sm has-focus-visible:ring-2 has-focus-visible:ring-blue-500 ${checked ? "border-blue-300 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/50" : "border-slate-200 dark:border-slate-700"}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={id === baseId || (checked && visibleIds.length <= 2)}
                    className="size-4 shrink-0 accent-blue-600"
                    onChange={() => change({ type: "toggle", id })}
                  />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {label}
                    {id === baseId && <span className="ml-1 text-xs font-semibold text-blue-700 dark:text-blue-300">基準</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
