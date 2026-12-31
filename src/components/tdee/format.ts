import type { TdeeDay } from "@/lib/utils/tdeeTimeline";
import { getBalanceStatus, isBalanced, type CurrentPhase } from "@/lib/utils/energyBalance";

export const barLabels = { good: "目標と同じ方向", neutral: "ほぼ均衡", bad: "逆方向", unknown: "方向未判定" };

export function balanceBar(row: TdeeDay) {
  if (row.balance === null) return null;
  if (!row.phase && !isBalanced(row.balance)) return "unknown";
  return getBalanceStatus(row.balance, row.phase);
}

export function amount(value: number | null, signed = false, unit = "") {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value) || 0;
  const sign = signed && rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return sign + Math.abs(rounded).toLocaleString("ja-JP") + unit;
}

export function balanceInk(value: number | null, phase: CurrentPhase | null) {
  const status = value === null ? "neutral" : getBalanceStatus(value, phase);
  if (status === "good") return "text-emerald-700 dark:text-emerald-300";
  if (status === "bad") return "text-rose-700 dark:text-rose-300";
  return "text-slate-700 dark:text-slate-200";
}
