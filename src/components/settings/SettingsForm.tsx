"use client";

import { useState, useEffect } from "react";
import { Save, CheckCircle2, AlertCircle, Loader2, ChevronDown } from "lucide-react";
import { saveSettings } from "@/app/settings/actions";
import { SETTING_GROUPS, type SettingGroup } from "@/lib/schemas/settingsSchema";
import type { Setting } from "@/lib/supabase/types";

interface SettingsFormProps {
  initialSettings: Setting[];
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
  sex:               { label: "性別", type: "select", options: ["male", "female"], optionLabels: ["男性", "女性"] },
  height_cm:         { label: "身長", unit: "cm", type: "number", placeholder: "170" },
  age:               { label: "年齢", unit: "歳", type: "number", placeholder: "30" },
  activity_factor:   { label: "活動係数", unit: "1.2〜1.9", type: "number", placeholder: "1.55" },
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

// ─── アコーディオン セクション ────────────────────────────────────────────────

interface FormSectionProps {
  id: string;
  title: string;
  subtitle?: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  border?: boolean;
}

function FormSection({ id, title, subtitle, isOpen, onToggle, children, border = true }: FormSectionProps) {
  const panelId = `settings-panel-${id}`;
  const headingId = `settings-heading-${id}`;
  return (
    <div className={border ? "mt-5 border-t border-slate-100 pt-5 dark:border-slate-700" : ""}>
      <div className="flex items-start justify-between">
        <div>
          <h2 id={headingId} className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          aria-controls={panelId}
          aria-label={`${title}を${isOpen ? "閉じる" : "開く"}`}
          className="sm:hidden ml-3 flex-shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-slate-700 dark:hover:text-slate-300"
        >
          <ChevronDown
            size={16}
            className={`transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
          />
        </button>
      </div>
      <div
        id={panelId}
        role="region"
        aria-labelledby={headingId}
        className={`mt-4 ${!isOpen ? "hidden sm:block" : ""}`}
      >
        {children}
      </div>
    </div>
  );
}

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
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
        {meta.label}
        {meta.unit && <span className="ml-1 normal-case font-normal text-slate-300 dark:text-slate-600">({meta.unit})</span>}
      </label>

      {meta.type === "select" ? (
        <div role="radiogroup" aria-label={meta.label} className="flex gap-2">
          {meta.options!.map((opt, i) => (
            <button
              key={opt}
              id={i === 0 ? id : undefined}
              aria-describedby={error ? id + "-error" : undefined}
              type="button"
              role="radio"
              aria-checked={value === opt}
              onClick={() => onChange(opt)}
              className={`flex-1 rounded-xl border py-2.5 text-sm font-semibold transition-all ${
                value === opt
                  ? opt === "Cut"
                    ? "border-blue-400 bg-blue-600 text-white shadow-sm dark:border-blue-600 dark:bg-blue-900/30 dark:text-blue-300"
                    : "border-emerald-400 bg-emerald-600 text-white shadow-sm dark:border-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300"
                  : "border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-400 dark:hover:border-slate-500 dark:hover:bg-slate-600"
              }`}
            >
              {meta.optionLabels?.[i] ?? opt}
            </button>
          ))}
        </div>
      ) : (
        <input
          id={id}
          aria-invalid={!!error}
          aria-describedby={error ? id + "-error" : undefined}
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

export function SettingsForm({ initialSettings }: SettingsFormProps) {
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
  if (source !== signature) {
    // 再取得で更新するのはまだ編集していない欄だけ。取り消し先には最新値を使う。
    const next = { ...incoming };
    for (const key of keys) {
      if ((values[key] ?? "") !== (saved[key] ?? "")) next[key] = values[key] ?? "";
    }
    setValues(next);
    setSaved(incoming);
    setSource(signature);
  }
  const [open, setOpen] = useState(profile);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const changed = keys.filter(k => (values[k] ?? "") !== (saved[k] ?? ""));
  const pending = status === "saving";
  const pfc = profile ? null : calcPfcDerivedKcal(values);
  const calories = parseFloat(values.target_calories_kcal ?? "");
  const gap = pfc === null ? 0 : Math.abs(calories - pfc);

  useEffect(() => {
    if (profile || window.location.hash !== "#settings-heading-macro") return;
    const frame = requestAnimationFrame(() => {
      setOpen(true);
      document.getElementById("settings-heading-macro")?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [profile]);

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
        setOpen(true);
        setErrors(Object.fromEntries((result.errors ?? []).map(e => [e.field, e.message])));
        setMessage(result.errors?.some(e => keys.some(k => k === e.field)) ? "保存に失敗しました。入力欄を確認してください。" : result.error);
        setStatus("error");
        return;
      }
      setSaved(values);
      setStatus("saved");
    } catch {
      setOpen(true);
      setMessage("保存に失敗しました。もう一度お試しください。");
      setStatus("error");
    }
  }

  return (
    <section className="min-w-0 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-700 dark:bg-slate-900">
      <FormSection id={profile ? "body" : "macro"} border={false}
        title={profile ? "目標・身体情報" : "目標マクロ"}
        subtitle={profile ? "性別・身長・年齢・活動係数" : "Macro 画面の差分表示に使用します"}
        isOpen={open} onToggle={() => setOpen(!open)}>
        <fieldset disabled={pending} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          {keys.map(key => (
            <FieldItem id={"setting-" + key} key={key} meta={fields[key]!} value={values[key] ?? ""} error={errors[key]}
              onChange={val => {
                setValues(prev => ({ ...prev, [key]: val }));
                setErrors(prev => ({ ...prev, [key]: "" }));
                setStatus("idle");
              }} />
          ))}
        </fieldset>
        {pfc !== null && (
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">PFC由来kcal: <span>{pfc} kcal</span></p>
        )}
        {Number.isFinite(gap) && gap > 100 && (
          <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
            目標カロリー ({Math.round(calories)} kcal) と PFC由来kcal ({pfc} kcal) の差が {Math.round(gap)} kcal あります。どちらを正として管理するか確認してください。
          </p>
        )}
        {status === "error" && <p role="alert" tabIndex={-1} className="mt-3 text-sm text-rose-600 dark:text-rose-300"><AlertCircle className="inline" size={15} /> {message}</p>}
        {status === "saved" && <p role="status" className="mt-3 text-sm text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="inline" size={15} /> {name}を保存しました</p>}
        {changed.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <button type="button" disabled={pending} className="min-h-11 rounded-xl border px-3 text-sm"
              onClick={() => { setValues(saved); setStatus("idle"); setErrors({}); }}>
              取り消す
            </button>
            <button type="button" disabled={pending} onClick={handleSave}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
              {pending ? <><Loader2 size={14} className="animate-spin" /> 保存中...</> : <><Save size={14} /> {name}を保存</>}
            </button>
          </div>
        )}
      </FormSection>
    </section>
  );
}
