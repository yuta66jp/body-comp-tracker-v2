"use client";

import { useState, useEffect } from "react";
import { Save, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { useSettingsRow } from "./settingsRow";
import { saveSettings } from "@/app/settings/actions";
import { SETTING_GROUPS, type SettingGroup } from "@/lib/schemas/settingsSchema";
import type { Setting } from "@/lib/supabase/types";

interface SettingsFormProps {
  initialSettings: Setting[];
  group?: SettingGroup;
}

type FieldType = "number" | "text" | "date" | "select";

interface FieldMeta {
  label: string;
  unit?: string;
  type: FieldType;
  options?: string[];       // type === "select" のみ
  optionLabels?: string[];  // options の表示ラベル（省略時は options をそのまま使用）
  placeholder?: string;
}

const FIELDS: Record<string, FieldMeta> = {
  sex:               { label: "性別", type: "select", options: ["male", "female", ""], optionLabels: ["男性", "女性", "未設定"] },
  height_cm:         { label: "身長", unit: "cm", type: "number", placeholder: "170" },
  age:               { label: "年齢", unit: "歳", type: "number", placeholder: "30" },
  activity_factor:   { label: "活動係数", unit: "1.2〜2.5", type: "number", placeholder: "例 1.55" },
};

const MACRO_TARGET_FIELDS: Record<string, FieldMeta> = {
  target_calories_kcal: { label: "目標カロリー", unit: "kcal", type: "number", placeholder: "2000" },
  target_protein_g:     { label: "目標タンパク質", unit: "g", type: "number", placeholder: "150" },
  target_fat_g:         { label: "目標脂質", unit: "g", type: "number", placeholder: "60" },
  target_carbs_g:       { label: "目標炭水化物", unit: "g", type: "number", placeholder: "200" },
};

/** PFC由来kcal = P×4 + F×9 + C×4 。いずれか未入力なら null */
function calcPfcDerivedKcal(values: Record<string, string>): number | null {
  const p = parseFloat(values["target_protein_g"] ?? "");
  const f = parseFloat(values["target_fat_g"] ?? "");
  const c = parseFloat(values["target_carbs_g"] ?? "");
  if (!Number.isFinite(p) || !Number.isFinite(f) || !Number.isFinite(c)) return null;
  return Math.round(p * 4 + f * 9 + c * 4);
}

const inputCls =
  "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-700 dark:focus:ring-blue-900/40 dark:placeholder:text-slate-500";

// ─── フィールド描画ヘルパー ────────────────────────────────────────────────────

function FieldItem({
  id,
  meta,
  value,
  error,
  onChange,
}: {
  id: string;
  meta: FieldMeta;
  value: string;
  error?: string;
  onChange: (val: string) => void;
}) {
  return (
    <div>
      {meta.type !== "select" && <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-200">
        {meta.label}
        {meta.unit && <span className="ml-1 normal-case font-normal text-slate-600 dark:text-slate-300">({meta.unit})</span>}
      </label>}

      {meta.type === "select" ? (
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold">{meta.label}</legend>
          <div className="flex flex-wrap gap-2">
            {meta.options!.map((opt, i) => (
              <label key={opt} className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 px-2 text-sm has-checked:border-blue-500 has-checked:bg-blue-50 has-focus-visible:outline-2 dark:border-slate-600 dark:has-checked:bg-blue-950">
                <input type="radio" name={id} id={i === 0 ? id : id + "-" + i}
                  value={opt} checked={value === opt} aria-describedby={error ? id + "-error" : undefined}
                  onChange={() => onChange(opt)} className="accent-blue-600" />
                {meta.optionLabels?.[i] ?? opt}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <input
          id={id}
          aria-invalid={!!error}
          aria-describedby={[id === "setting-activity_factor" && "activity-hint", error && id + "-error"].filter(Boolean).join(" ") || undefined}
          type={meta.type}
          step={meta.type === "number" ? "any" : undefined}
          placeholder={meta.placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputCls} ${error ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : ""}`}
        />
      )}
      {error && (
        <p id={id + "-error"} className="mt-1 text-xs text-rose-700 dark:text-rose-300">{error}</p>
      )}
    </div>
  );
}

// ─── メインコンポーネント ────────────────────────────────────────────────────

export function SettingsForm({ initialSettings, group }: SettingsFormProps) {
  if (group) return <SettingFields initialSettings={initialSettings} group={group} />;
  return (
    <div className="space-y-5">
      <SettingFields group="profile" initialSettings={initialSettings} />
      <SettingFields group="macro" initialSettings={initialSettings} />
    </div>
  );
}

function SettingFields({ initialSettings, group }: SettingsFormProps & { group: SettingGroup }) {
  const profile = group === "profile";
  const name = profile ? "身体情報" : "摂取目標";
  const fields = profile ? FIELDS : MACRO_TARGET_FIELDS;
  const keys = SETTING_GROUPS[group];
  const incoming = Object.fromEntries(initialSettings.map(s => [
    s.key, s.value_num !== null ? String(s.value_num) : (s.value_str ?? ""),
  ]));
  const signature = JSON.stringify(keys.map(k => incoming[k] ?? ""));
  const [source, setSource] = useState(signature);
  const [saved, setSaved] = useState<Record<string, string>>(incoming);
  const [values, setValues] = useState(saved);
  const [copiedLegacy, setCopiedLegacy] = useState(false);
  if (source !== signature) {
    // 再取得で更新するのはまだ編集していない欄だけ。取り消し先には最新値を使う。
    const next = { ...incoming };
    for (const key of keys) {
      // 再取得時に現行目標が設定済みなら、旧値の転記で上書きしない。
      if (copiedLegacy && key === "target_calories_kcal" && incoming[key]) {
        setCopiedLegacy(false);
        continue;
      }
      if ((values[key] ?? "") !== (saved[key] ?? "")) next[key] = values[key] ?? "";
    }
    setValues(next);
    setSaved(incoming);
    setSource(signature);
  }
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const changed = keys.filter(k => (values[k] ?? "") !== (saved[k] ?? ""));
  const cleared = changed.filter(k => values[k] === "").map(k => fields[k]!.label);
  const legacy = initialSettings.find(s => s.key === "goal_calories")?.value_num;
  const pending = status === "saving";
  const pfc = profile ? null : calcPfcDerivedKcal(values);
  const calories = parseFloat(values.target_calories_kcal ?? "");
  const gap = pfc === null ? 0 : Math.abs(calories - pfc);

  const summary = profile ? undefined : saved.target_calories_kcal
    ? Number(saved.target_calories_kcal).toLocaleString("ja-JP") + " kcal / 日"
    : legacy != null ? "栄養のみ旧目標 " + legacy.toLocaleString("ja-JP") + " kcal" : "カロリー未設定";
  useSettingsRow(group, changed.length ? "未保存の変更あり" : summary);

  useEffect(() => {
    if (status !== "saved") return;
    const timer = setTimeout(() => setStatus("idle"), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (status !== "error") return;
    const key = keys.find(k => errors[k]);
    if (key) document.getElementById("setting-" + key)?.focus();
  }, [status, errors, keys]);

  async function handleSave() {
    if (pending || !changed.length) return;
    setStatus("saving");
    setErrors({});
    try {
      const result = await saveSettings({
        group, values: Object.fromEntries(changed.map(k => [k, values[k]])),
      });
      if (!result.ok) {
        setErrors(Object.fromEntries((result.errors ?? []).map(e => [e.field, e.message])));
        setMessage(result.errors?.some(e => keys.some(k => k === e.field)) ? "保存に失敗しました。入力欄を確認してください。" : result.error);
        setStatus("error");
        return;
      }
      setCopiedLegacy(false);
      setSaved(values);
      setStatus("saved");
    } catch {
      setMessage("保存に失敗しました。もう一度お試しください。");
      setStatus("error");
    }
  }

  function field(key: string) {
    return (
      <FieldItem key={key} id={"setting-" + key} meta={fields[key]!} value={values[key] ?? ""} error={errors[key]}
        onChange={val => {
          if (key === "target_calories_kcal") setCopiedLegacy(false);
          setValues(prev => ({ ...prev, [key]: val }));
          setErrors(prev => ({ ...prev, [key]: "" }));
          setStatus("idle");
        }} />
    );
  }

  return (
    <section className="min-w-0 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-700 dark:bg-slate-900">
      <div role="region" aria-labelledby={"settings-heading-" + group}>
        <h3 id={"settings-heading-" + group} className="text-sm font-semibold">
          {profile ? "身体情報と活動係数" : "1日の摂取目標"}
        </h3>
        <p className="mb-4 mt-1 text-sm text-slate-500 dark:text-slate-400">
          {profile ? "性別・身長・年齢・活動係数を最新の記録体重と合わせて、理論TDEEの計算に使用します。" : "ホームと栄養ページで、摂取量と目標の差を表示します。"}
        </p>
        <fieldset disabled={pending} className="min-w-0">
          {profile ? (
            <div className="space-y-5">
              {field("sex")}
              <div className="grid grid-cols-2 gap-3">{field("height_cm")}{field("age")}</div>
              <div className="border-t pt-4 dark:border-slate-700">
                {field("activity_factor")}
                <p id="activity-hint" className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  空欄の場合は未設定のまま、計算に1.55を使用します。
                </p>
              </div>
            </div>
          ) : (
            <>
              {field("target_calories_kcal")}
              {legacy != null && !saved.target_calories_kcal && (
                <div className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  <p>旧目標の{legacy.toLocaleString("ja-JP")} kcalは栄養ページのみで使用中です。</p>
                  {!values.target_calories_kcal && (
                    <button type="button" className="min-h-11 font-semibold text-blue-700 dark:text-blue-300"
                      onClick={() => {
                        setValues(prev => ({ ...prev, target_calories_kcal: String(legacy) }));
                        setCopiedLegacy(true);
                        setStatus("idle");
                        setErrors(prev => ({ ...prev, target_calories_kcal: "" }));
                      }}>
                      旧目標を入力欄に反映
                    </button>
                  )}
                  {copiedLegacy && <p role="status">入力欄に反映しました。「摂取目標を保存」でホームにも適用されます。</p>}
                </div>
              )}
              {legacy != null && saved.target_calories_kcal && values.target_calories_kcal === "" && (
                <p className="mt-2 text-sm">保存後、栄養ページでは旧目標の{legacy.toLocaleString("ja-JP")} kcalが使われます。</p>
              )}
              <h4 className="mb-3 mt-5 border-t pt-4 text-sm font-semibold dark:border-slate-700">PFCの目標量</h4>
              <div className="grid gap-3 sm:grid-cols-3">{keys.slice(1).map(field)}</div>
            </>
          )}
        </fieldset>
        {cleared.length > 0 && (
          <p role="status" className="mt-3 text-sm text-amber-800 dark:text-amber-300">保存すると「{cleared.join("・")}」は未設定になります。</p>
        )}
        {pfc !== null && (
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">PFCから計算した熱量　<span>{pfc} kcal</span></p>
        )}
        {Number.isFinite(gap) && gap > 100 && (
          <p role="status" className="mt-2 text-sm text-amber-700 dark:text-amber-300">
            目標カロリー（{Math.round(calories)} kcal）とPFCの熱量（{pfc} kcal）では、
            {calories > (pfc ?? 0) ? "目標カロリー" : "PFCの熱量"}が{Math.round(gap)} kcal多くなっています。入力値をご確認ください。そのまま保存できます。
          </p>
        )}
        {status === "error" && <p role="alert" tabIndex={-1} className="mt-3 text-sm text-rose-600 dark:text-rose-300"><AlertCircle className="inline" size={15} /> {message}</p>}
        {status === "saved" && <p role="status" className="mt-3 text-sm text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="inline" size={15} /> {name}を保存しました</p>}
        {changed.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <button type="button" disabled={pending} className="min-h-11 rounded-xl border px-3 text-sm"
              onClick={() => { setValues(saved); setCopiedLegacy(false); setStatus("idle"); setErrors({}); }}>
              取り消す
            </button>
            <button type="button" disabled={pending} onClick={handleSave}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
              {pending ? <><Loader2 size={14} className="animate-spin" /> 保存中...</> : <><Save size={14} /> {name}を保存</>}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
