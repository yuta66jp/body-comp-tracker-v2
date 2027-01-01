"use client";

import { useState } from "react";
import { Plus, Check } from "lucide-react";
import type { TempFoodItem } from "./Cart";
import { VOLUME_ENABLED } from "@/lib/foodNutrition";

interface TempFoodFormProps {
  form: typeof emptyTempFood;
  onChange: (form: typeof emptyTempFood) => void;
  onAdd: (food: TempFoodItem) => void;
}

function generateTempId(): string {
  return `temp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export const emptyTempFood = {
  name: "",
  grams: "",
  unit: "",
  calories: "",
  protein: "",
  fat: "",
  carbs: "",
};

type FormField = keyof typeof emptyTempFood;

/** 数値フィールドのバリデーション: 空文字 NG、負数 NG、非数値 NG。小数は保持する。 */
export function parseNonNegative(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

export function TempFoodForm({ form, onChange, onAdd }: TempFoodFormProps) {
  const [errors, setErrors] = useState<Partial<Record<FormField, string>>>({});
  const [justAdded, setJustAdded] = useState(false);

  function setField(field: FormField, value: string) {
    onChange({ ...form, [field]: value });
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  function validate(): TempFoodItem | null {
    const next: Partial<Record<FormField, string>> = {};

    if (form.name.trim() === "") {
      next.name = "食品名を入力してください";
    }
    const calories = parseNonNegative(form.calories);
    if (calories === null) next.calories = "0以上の数値を入力してください";

    const protein = parseNonNegative(form.protein);
    if (protein === null) next.protein = "0以上の数値を入力してください";

    const fat = parseNonNegative(form.fat);
    if (fat === null) next.fat = "0以上の数値を入力してください";

    const carbs = parseNonNegative(form.carbs);
    if (carbs === null) next.carbs = "0以上の数値を入力してください";

    if (Object.keys(next).length > 0) {
      setErrors(next);
      return null;
    }

    return {
      tempId: generateTempId(),
      name: form.name.trim(),
      grams: parseNonNegative(form.grams) ?? 0,
      unit: form.unit === "mL" ? "mL" : "g",
      calories: calories!,
      protein: protein!,
      fat: fat!,
      carbs: carbs!,
    };
  }

  function handleSubmit() {
    const food = validate();
    if (!food) return;
    onAdd(food);
    setErrors({});
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1200);
  }

  const inputCls =
    "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-slate-700 dark:focus:ring-blue-900/30";
  const errorInputCls =
    "w-full rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-rose-400 focus:bg-white focus:ring-2 focus:ring-rose-100 placeholder:text-slate-400 dark:border-rose-600/70 dark:bg-rose-900/30 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-rose-500 dark:focus:bg-rose-900/30 dark:focus:ring-rose-900/20";

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}
      className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-700/50 dark:bg-amber-900/20"
    >
      <p className="text-xs text-amber-700 font-medium dark:text-amber-400">
        食品DBに登録しない一時食品。摂取量の栄養値を直接入力してください。
      </p>

      {/* 食品名 */}
      <div>
        <label htmlFor="temp-food-name" className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">食品名 <span className="text-rose-500">*</span></label>
        <input
          id="temp-food-name"
          type="text"
          placeholder="例: サラダチキン (コンビニ)"
          value={form.name}
          onChange={(e) => setField("name", e.target.value)}
          className={errors.name ? errorInputCls : inputCls}
        />
        {errors.name && <p className="mt-1 text-xs text-rose-500">{errors.name}</p>}
      </div>

      <div>
        <label htmlFor="temp-food-grams" className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
          数量（任意・表示のみ）
        </label>
        <div className="flex items-center gap-2">
          <input
            id="temp-food-grams"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            placeholder="200"
            value={form.grams}
            onChange={(e) => setField("grams", e.target.value)}
            className={inputCls + " min-w-0"}
          />
          {VOLUME_ENABLED ? (
            <select aria-label="一時食品の単位" className={inputCls + " max-w-24"}
              value={form.unit || "g"} onChange={event => setField("unit", event.target.value === "mL" ? "mL" : "")}>
              <option value="g">g</option>
              <option value="mL">mL</option>
            </select>
          ) : <span>g</span>}
        </div>
      </div>

      {/* 栄養値（摂取量そのもの） */}
      <div>
        <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">栄養値（この食品の摂取量全体） <span className="text-rose-500">*</span></p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="temp-food-calories" className="mb-1 block text-[11px] text-slate-400 dark:text-slate-500">カロリー (kcal)</label>
            <input
              id="temp-food-calories"
              type="text"
              inputMode="decimal"
              placeholder="350"
              value={form.calories}
              onChange={(e) => setField("calories", e.target.value)}
              className={errors.calories ? errorInputCls : inputCls}
            />
            {errors.calories && <p className="mt-1 text-xs text-rose-500">{errors.calories}</p>}
          </div>
          <div>
            <label htmlFor="temp-food-protein" className="mb-1 block text-[11px] text-slate-400 dark:text-slate-500">たんぱく質 (g)</label>
            <input
              id="temp-food-protein"
              type="text"
              inputMode="decimal"
              placeholder="25"
              value={form.protein}
              onChange={(e) => setField("protein", e.target.value)}
              className={errors.protein ? errorInputCls : inputCls}
            />
            {errors.protein && <p className="mt-1 text-xs text-rose-500">{errors.protein}</p>}
          </div>
          <div>
            <label htmlFor="temp-food-fat" className="mb-1 block text-[11px] text-slate-400 dark:text-slate-500">脂質 (g)</label>
            <input
              id="temp-food-fat"
              type="text"
              inputMode="decimal"
              placeholder="12"
              value={form.fat}
              onChange={(e) => setField("fat", e.target.value)}
              className={errors.fat ? errorInputCls : inputCls}
            />
            {errors.fat && <p className="mt-1 text-xs text-rose-500">{errors.fat}</p>}
          </div>
          <div>
            <label htmlFor="temp-food-carbs" className="mb-1 block text-[11px] text-slate-400 dark:text-slate-500">炭水化物 (g)</label>
            <input
              id="temp-food-carbs"
              type="text"
              inputMode="decimal"
              placeholder="30"
              value={form.carbs}
              onChange={(e) => setField("carbs", e.target.value)}
              className={errors.carbs ? errorInputCls : inputCls}
            />
            {errors.carbs && <p className="mt-1 text-xs text-rose-500">{errors.carbs}</p>}
          </div>
        </div>
        {/* PFC由来kcal 参考表示 */}
        {(() => {
          const p = parseFloat(form.protein);
          const f = parseFloat(form.fat);
          const c = parseFloat(form.carbs);
          if (!Number.isFinite(p) || !Number.isFinite(f) || !Number.isFinite(c)) return null;
          const pfcKcal = Math.round(p * 4 + f * 9 + c * 4);
          return (
            <p className="mt-2 text-xs text-amber-700/70 dark:text-amber-500/70">
              PFC由来kcal: <span className="font-medium">{pfcKcal} kcal</span>
            </p>
          );
        })()}
      </div>

      <button
        type="submit"
        disabled={justAdded}
        className={`flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white transition-colors ${
          justAdded
            ? "bg-green-500 cursor-default dark:bg-green-700"
            : "bg-amber-500 hover:bg-amber-600 dark:bg-amber-700 dark:hover:bg-amber-600"
        }`}
      >
        {justAdded ? (
          <><Check size={14} /> カートに追加しました</>
        ) : (
          <><Plus size={14} /> 一時食品として追加</>
        )}
      </button>
    </form>
  );
}
