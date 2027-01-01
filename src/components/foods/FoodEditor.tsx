"use client";

import { useState } from "react";
import { categoryLabel, categoryOptions, foodCategory } from "@/lib/foodCategories";
import { foodUnit, VOLUME_ENABLED, type FoodSource, type FoodUnit } from "@/lib/foodNutrition";
import { FoodSourceFields, validSourceUrl } from "./FoodSourceInfo";
import type { FoodMaster } from "@/lib/supabase/types";
import type { MenuEntry } from "@/lib/hooks/useMenuList";
import { NUTRIENT_KEYS } from "@/lib/recipes";
import { convertFood, displayNutrient } from "./foodConversion";
import { insertFood, updateFood } from "@/app/actions/foods";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FoodsDialog, cancelClass, saveClass } from "./FoodsDialog";
import { useDraftGuard } from "./useDraftGuard";
import { usedBy } from "./FoodUsage";

type NewFood = {
  name: string;
  calories: string;
  protein: string;
  fat: string;
  carbs: string;
  category: string;
};

const EMPTY_FOOD: NewFood = {
  name: "",
  calories: "",
  protein: "",
  fat: "",
  carbs: "",
  category: "",
};

export interface FoodDraft {
  original?: FoodMaster;
  copy?: FoodMaster;
  name?: string;
}

function fields(food?: FoodMaster): NewFood {
  if (!food) return EMPTY_FOOD;
  const raw = food.nutrition_source?.label ?? food;
  return { name: food.name, category: food.category ?? "", calories: String(raw.calories ?? ""),
    protein: String(raw.protein ?? ""), fat: String(raw.fat ?? ""), carbs: String(raw.carbs ?? "") };
}

interface EditorProps {
  draft: FoodDraft;
  nested?: boolean;
  foods: FoodMaster[];
  menus: MenuEntry[] | null;
  onClose: () => void;
  onSaved: (food: FoodMaster) => void;
}

export function FoodEditor({ draft, nested, foods, menus, onClose, onSaved }: EditorProps) {
  const { original, copy } = draft;
  const initial = fields(original);
  const [form, setForm] = useState<NewFood>(() => copy
    ? { ...fields(copy), name: copy.name + "（コピー）" }
    : { ...initial, name: draft.name ?? initial.name });
  const initialSource = original?.nutrition_source ?? null;
  const [source, setSource] = useState<FoodSource | null>(initialSource);
  const [reviewed, setReviewed] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const initialLabel = (original ?? copy)?.nutrition_source?.label;
  const initialUnit = foodUnit(original ?? copy ?? {});
  const [unit, setUnit] = useState(initialUnit);
  const [packaged, setPackaged] = useState(!!initialLabel);
  const [weight, setWeight] = useState(String(initialLabel?.amount ?? ""));
  const [switching, setSwitching] = useState<"basis" | FoodUnit | null>(null);
  const conversion = convertFood(form, packaged ? weight : undefined, unit);
  const label = conversion.label;
  const sameLabel = initialLabel && label && initialLabel.amount === label.amount && initialLabel.unit === label.unit
    && NUTRIENT_KEYS.every(key => initialLabel[key] === label[key]);
  const changed = !!original && !!conversion.values && !sameLabel && NUTRIENT_KEYS.some(key => original[key] !== conversion.values[key]);
  const labelChanged = !sameLabel && !!(initialLabel || label);
  const review = conversion.values && (changed || labelChanged) && initialSource && initialSource.kind !== "unset" && source
    ? JSON.stringify([source, conversion.values, label]) : "";
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [newCategoryMode, setNewCategoryMode] = useState(false);
  const categories = categoryOptions(foods, true);
  const selectedCategory = foodCategory(form.category);
  let newCategory = "__NEW__";
  while (categories.some(item => item.label === newCategory)) newCategory += "_";
  const references = original ? usedBy(menus, original.name) : [];
  const dirty = source !== initialSource || unit !== initialUnit || weight !== String(initialLabel?.amount ?? "")
    || (Object.keys(form) as (keyof NewFood)[]).some(key =>
      form[key] !== (nested && key === "name" ? draft.name : initial[key]));
  const guard = useDraftGuard(dirty, isSaving, onClose);

  function requestSwitch(next: "basis" | FoodUnit) {
    if (weight || NUTRIENT_KEYS.some(key => form[key]) || (next !== "basis" && source)) setSwitching(next);
    else switchBasis(next);
  }

  function switchBasis(next: "basis" | FoodUnit) {
    setForm({ ...EMPTY_FOOD, name: form.name, category: form.category });
    if (next === "basis") setPackaged(!packaged);
    else {
      setUnit(next);
      setSource(null);
    }
    setWeight("");
    setSwitching(null);
    setInvalid("");
    setError(null);
  }

  function report(field: string, message: string) {
    setInvalid(field);
    setError(message);
    const input = document.getElementById("food-" + field);
    const details = input?.closest("details");
    if (details) details.open = true;
    input?.focus();
  }

  async function handleAdd(confirmed = false) {
    if (isSaving) return;
    setError(null);
    if (!form.name.trim()) return report("name", "食品名は必須です");
    if (!original && foods.some(food => food.name === form.name.trim())) {
      return report("name", "同じ名前の単品が登録されています。別の名前で登録してください。");
    }

    if (!conversion.values) return report(conversion.field, conversion.error);
    const parsedNums = { ...conversion.values };
    // 分類・出典のみを編集したとき、再計算による浮動小数点の差まで書き戻さない。
    if (original && sameLabel) {
      for (const key of NUTRIENT_KEYS) parsedNums[key] = original[key] ?? parsedNums[key];
    }
    if (source?.foodNumber && !/^\d{5}$/.test(source.foodNumber)) {
      return report("source-foodNumber", "食品番号は半角数字5桁で入力してください。");
    }
    if (source?.url && !validSourceUrl(source.url)) {
      return report("source-url", "参照URLはhttpまたはhttpsで始まるURLを入力してください。");
    }
    if (review && review !== reviewed) return report("review", "変更した栄養値の出典を再確認するか、出典を解除してください。");
    if (changed) {
      if (!references) return setError("使用先を確認できません。セットの一覧を再取得してください。");
      if (references.length && !confirmed) return setConfirmUpdate(true);
    }

    setInvalid("");
    setIsSaving(true);
    const nutritionSource: FoodSource | null = label ? { kind: "unset", ...source, label }
      : source && (source.kind !== "unset" || !source.label) ? { ...source } : null;
    if (!label && nutritionSource) delete nutritionSource.label;
    const payload = {
      name: original?.name ?? form.name.trim(),
      ...parsedNums,
      category: form.category.trim() || null,
      unit,
      nutrition_source: nutritionSource,
    };
    const result = await (original ? updateFood(original.name, payload, original) : insertFood(payload))
      .catch(() => ({ error: "食品を保存できませんでした。再試行してください。" }));
    setIsSaving(false);
    if (result.error) return setError(result.error);
    onSaved({ ...original, ...payload } as FoodMaster);
  }

  return (
    <FoodsDialog title={original ? "単品を編集" : copy ? "単品を複製" : "単品を新規登録"} busy={isSaving}
      onClose={() => guard.request()} confirm={guard.dialog || (switching && (
        <ConfirmDialog label="栄養表示の基準を変更" cancelLabel="キャンセル" confirmLabel="切り替える"
          message={(switching !== "basis" ? "単位を変更すると表示量・栄養値・出典" : packaged ? "内容量と栄養値" : "栄養値")
            + "をクリアします。食品名とカテゴリは残ります。"}
          onCancel={() => setSwitching(null)} onConfirm={() => switchBasis(switching)} />
      )) || (confirmUpdate && (
        <ConfirmDialog label="栄養値の変更を確認" cancelLabel="編集に戻る" confirmLabel="変更を保存"
          message={"使用中のセット " + references?.length + "件の栄養値に反映されます。登録済みの料理・過去の食事記録は変わりません。"}
          onCancel={() => setConfirmUpdate(false)} onConfirm={() => { setConfirmUpdate(false); void handleAdd(true); }} />
      ))}
      footer={<>
        <button type="button" disabled={isSaving} className={cancelClass} onClick={() => guard.request()}>キャンセル</button>
        <button type="button" onClick={() => void handleAdd()} disabled={isSaving} className={saveClass}>{isSaving ? "保存中..." : "保存"}</button>
      </>}>
      <fieldset disabled={isSaving} onKeyDown={guard.onKeyDown} className="min-w-0">
        {nested && <p className="mb-3 text-xs">登録した単品は、元の料理・セットの編集を取り消しても残ります。戻ってから材料に追加してください。</p>}
        {copy?.nutrition_source && copy.nutrition_source.kind !== "unset" && <p className="mb-3 text-xs">複製では元の食品の出典や確認日を引き継ぎません。</p>}
        {original && <p className="mb-3 text-xs">名前は固定です。別の商品として残す場合は「複製」を使ってください。
          {references ? "使用中のセット " + references.length + "件" : "使用先を確認できません。"}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="food-name" className="mb-1 block text-xs">食品名</label>
            <input id="food-name" required readOnly={!!original} value={form.name}
              aria-invalid={invalid === "name"} aria-describedby={invalid === "name" ? "food-error" : undefined}
              onChange={e => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 read-only:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:read-only:bg-slate-900" />
          </div>
          {/* カテゴリ（既存から選択 or 新規入力） */}
          <div>
            <label htmlFor="food-category" className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">カテゴリ（任意）</label>
            {!newCategoryMode ? (
              <select id="food-category" aria-label="カテゴリ"
                value={selectedCategory.id ? selectedCategory.label : ""}
                onChange={(e) => {
                  if (e.target.value === newCategory) {
                    setNewCategoryMode(true);
                    setForm((prev) => ({ ...prev, category: "" }));
                  } else {
                    setForm((prev) => ({ ...prev, category: e.target.value }));
                  }
                }}
                className="w-full rounded-lg border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 px-2 py-1.5 text-sm outline-none focus:border-blue-400"
              >
                <option value="">未分類</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.label}>{categoryLabel(cat)}</option>
                ))}
                <option value={newCategory}>＋ 新規カテゴリ...</option>
              </select>
            ) : (
              <div className="flex gap-1">
                <input
                  type="text"
                  id="food-category" aria-label="新しいカテゴリ名" placeholder="新しいカテゴリ名"
                  value={form.category}
                  autoFocus
                  onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 px-2 py-1.5 text-sm outline-none focus:border-blue-400"
                />
                <button
                  type="button"
                  onClick={() => { setNewCategoryMode(false); setForm((prev) => ({ ...prev, category: "" })); }}
                  className="shrink-0 rounded-lg border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-700 dark:text-slate-300 px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-600"
                  title="既存から選択に戻る"
                >
                  戻る
                </button>
              </div>
            )}
          </div>
        </div>
        <h3 className="mb-2 mt-5 font-semibold">栄養表示の基準</h3>
        {VOLUME_ENABLED && <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="food-unit">基準単位</label>
          <select id="food-unit" disabled={!!original} value={unit}
            onChange={event => requestSwitch(event.target.value as FoodUnit)}
            className="rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-600 dark:bg-slate-800">
            <option value="g">g（重量）</option>
            <option value="mL">mL（容量）</option>
          </select>
          {original && <p>単位を変える場合は「複製」から別名で登録してください。</p>}
        </div>}
        <div role="group" aria-label="栄養表示の基準" className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {["100" + unit + "あたり", "1包装あたり"].map((text, i) => (
            <button type="button" key={text} aria-pressed={packaged === (i === 1)}
              className="min-h-11 flex-1 rounded-lg aria-pressed:bg-white aria-pressed:font-semibold aria-pressed:text-blue-700 aria-pressed:shadow-sm dark:aria-pressed:bg-slate-700 dark:aria-pressed:text-blue-200"
              onClick={() => {
                if (packaged === (i === 1)) return;
                requestSwitch("basis");
              }}>{text}</button>
          ))}
        </div>
        {packaged && <div className="mt-3">
          <label htmlFor="food-weight" className="mb-1 block text-xs">1包装の内容量 ({unit})</label>
          <p className="mb-1 text-xs">1食分などの表示も、その量と栄養値を入力できます。</p>
          <input id="food-weight" required type="number" min="0" step="any" inputMode="decimal"
            value={weight} onChange={e => setWeight(e.target.value)}
            aria-invalid={invalid === "weight"} aria-describedby={invalid === "weight" ? "food-error" : undefined}
            className="w-full rounded-xl border border-slate-200 px-3 dark:border-slate-600 dark:bg-slate-800" />
        </div>}
        <h3 className="mb-2 mt-4 font-semibold">{packaged ? "表示量" : "100" + unit}あたりの栄養値</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {NUTRIENT_KEYS.map(field => (
            <div key={field}>
              <label htmlFor={"food-" + field} className="mb-1 block text-xs">
                {{ calories: "kcal", protein: "P (g)", fat: "F (g)", carbs: "C (g)" }[field]}
              </label>
              <input required id={"food-" + field} type="number" step="any" min="0" inputMode="decimal"
                aria-invalid={invalid === field} aria-describedby={invalid === field ? "food-error" : undefined}
                value={form[field]} onChange={e => setForm({ ...form, [field]: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-2 dark:border-slate-600 dark:bg-slate-800" />
            </div>
          ))}
        </div>
        {packaged ? <div aria-live="polite" className="mt-4 space-y-1 rounded-xl bg-blue-50 p-3 text-sm text-blue-950 dark:bg-blue-950 dark:text-blue-100">
          <h3 className="font-semibold">100{unit}換算・保存する値</h3>
          {conversion.values ? <p>{displayNutrient(conversion.values.calories)} kcal ・ P {displayNutrient(conversion.values.protein)}g F {displayNutrient(conversion.values.fat)}g C {displayNutrient(conversion.values.carbs)}g</p>
            : <p>表示量（{unit}）とすべての栄養値を入力してください。{!VOLUME_ENABLED && "mLのみの表示は換算できません。"}</p>}
          {conversion.values && NUTRIENT_KEYS.some(key => Number(conversion.values[key].toFixed(2)) !== conversion.values[key]) &&
            <p className="text-xs">小数は表示用に丸めています。保存には換算した値をそのまま使います。</p>}
        </div> : <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">
          {conversion.values ? "PFCからの参考値　" + Math.round(conversion.values.protein * 4 + conversion.values.fat * 9 + conversion.values.carbs * 4) + " kcal" : "栄養表示が0の項目は「0」を入力してください。"}
        </p>}
        <FoodSourceFields source={source} change={setSource} invalid={invalid} />
        {review && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <p>栄養表示が変わりました。出典・補足情報を確認し、必要に応じて更新または解除してください。</p>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" id="food-review" checked={reviewed === review}
              onChange={event => setReviewed(event.target.checked ? review : "")}
              aria-invalid={invalid === "review"} aria-describedby={invalid === "review" ? "food-error" : undefined} />
            変更後の栄養値の出典を確認しました
          </label>
        </div>}
        {error && <p id="food-error" role="alert" className="mt-2 text-sm text-rose-600">{error}</p>}
      </fieldset>
    </FoodsDialog>
  );
}
