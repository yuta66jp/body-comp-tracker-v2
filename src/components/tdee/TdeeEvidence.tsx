import type { tdeeEvidence } from "@/lib/utils/tdeeSummary";
import { shortDate } from "@/lib/utils/tdeeStatus";
import { addDaysStr } from "@/lib/utils/date";
import { amount } from "./format";

export interface EvidenceProps {
  today: string;
  evidence: ReturnType<typeof tdeeEvidence>;
  errors: { raw: boolean; estimate: boolean; season: boolean; settings: boolean };
  avgTdee: number | null;
  theoreticalTdee: number | null;
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex flex-wrap justify-between gap-x-2 py-1">
    <dt>{label}</dt><dd className="font-medium tabular-nums">{value}</dd>
  </div>;
}

export function TdeeEvidence({ today, evidence: e, errors, avgTdee, theoreticalTdee }: EvidenceProps) {
  const dates = (start: string, end: string) => shortDate(start, today) + "〜" + shortDate(end, today);
  const box = "rounded-xl bg-slate-50 p-4 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200";
  const title = "mb-2 flex flex-wrap justify-between gap-1 font-semibold";
  const note = "mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300";
  const mealsUnknown = errors.raw || errors.season;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className={box}>
        <h3 className={title}>推定の根拠<small className="font-normal">{dates(e.start, e.end)}</small></h3>
        <dl>
          <Row label="推定できた日" value={errors.estimate ? "—" : e.estimatedDays + "/14日"} />
          <Row label="推定TDEE・7日平均" value={amount(avgTdee, false, " kcal/日")} />
          <Row label="設定値からの推定" value={amount(theoreticalTdee, false, " kcal/日")} />
        </dl>
        <p className={note}>体重の推移と摂取量から消費量を推定します。収支は摂取の7日平均から推定TDEEの14日平均を引いた値です。</p>
        <p className={note}>{errors.settings || errors.raw ? "参考値の算出に必要な情報を取得できませんでした。"
          : theoreticalTdee === null ? "参考値には身長・年齢・性別の設定と体重の記録が必要です。"
          : "設定値からの推定は、現在の設定と直近の体重に基づく参考値です。"}</p>
      </div>
      <div className={box}>
        <h3 className={title}>直近7日の記録<small className="font-normal">{dates(addDaysStr(today, -6) ?? today, today)}</small></h3>
        <dl>
          <Row label="体重の記録" value={errors.raw ? "—" : e.weightDays + "/7日"} />
          <Row label="食事の集計対象" value={mealsUnknown ? "—" : e.foodDays + "/7日"} />
          <Row label="同日に揃った記録" value={mealsUnknown ? "—" : e.pairedDays + "/7日"} />
        </dl>
        {!mealsUnknown && (e.draft > 0 || e.legacy > 0) && <p className={note}>
          {e.draft > 0 && `入力中の${e.draft}日は集計外です。`}
          {e.legacy > 0 && `旧記録${e.legacy}日を含みます。`}
        </p>}
        <p className={note}>{e.confidence.reason}</p>
      </div>
    </div>
  );
}
