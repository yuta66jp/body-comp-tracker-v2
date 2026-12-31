"use client";

import { useState } from "react";
import type { FoodMaster } from "@/lib/supabase/types";
import type { MenuEntry } from "@/lib/hooks/useMenuList";
import { NUTRIENT_KEYS } from "@/lib/recipes";
import { parseStrictNumber } from "@/lib/utils/parseNumber";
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
  return food ? { name: food.name, category: food.category ?? "", calories: String(food.calories ?? ""),
    protein: String(food.protein ?? ""), fat: String(food.fat ?? ""), carbs: String(food.carbs ?? "") } : EMPTY_FOOD;
}

interface EditorProps {
  draft: FoodDraft;
  foods: FoodMaster[];
  menus: MenuEntry[] | null;
  onClose: () => void;
  onSaved: (food: FoodMaster) => void;
}

export function FoodEditor({ draft, foods, menus, onClose, onSaved }: EditorProps) {
  const { original, copy } = draft;
  const initial = fields(original);
  const [form, setForm] = useState<NewFood>(() => copy
    ? { ...fields(copy), name: copy.name + "（コピー）" }
    : { ...initial, name: draft.name ?? initial.name });
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [newCategoryMode, setNewCategoryMode] = useState(false);
  const categories = Array.from(new Set(foods.map(food => food.category).filter((c): c is string => !!c))).sort();
  const newCategory = categories.reduce((value, category) => value === category ? value + "_" : value, "__NEW__");
  const references = original ? usedBy(menus, original.name) : [];
  const dirty = (Object.keys(form) as (keyof NewFood)[]).some(key => form[key] !== initial[key]);
  const guard = useDraftGuard(dirty, isSaving, onClose);

  function report(field: string, message: string) {
    setInvalid(field);
    setError(message);
    document.getElementById("food-" + field)?.focus();
  }

  async function handleAdd(confirmed = false) {
    if (isSaving) return;
    setError(null);
    if (!form.name.trim()) return report("name", "食品名は必須です");
    if (!original && foods.some(food => food.name === form.name.trim())) {
      return report("name", "同じ名前の単品が登録されています。別の名前で登録してください。");
    }

    // calories / protein / fat / carbs は必須。空文字や NaN はエラー
    const numFields = ["calories", "protein", "fat", "carbs"] as const;
    const labelMap: Record<string, string> = {
      calories: "kcal",
      protein: "P (g)",
      fat: "F (g)",
      carbs: "C (g)",
    };
    const parsedNums: Record<string, number> = {};
    for (const field of numFields) {
      const v = parseStrictNumber(form[field], { min: 0 });
      if (v === null) {
        return report(field,
          form[field].trim() === ""
            ? `${labelMap[field]} は必須です`
            : `${labelMap[field]} には 0 以上の数値を入力してください`
        );
      }
      parsedNums[field] = v;
    }

    if (original && NUTRIENT_KEYS.some(key => original[key] !== parsedNums[key])) {
      if (!references) return setError("使用先を確認できません。セットの一覧を再取得してください。");
      if (references.length && !confirmed) return setConfirmUpdate(true);
    }

    setInvalid("");
    setIsSaving(true);
    const payload = {
      name: original?.name ?? form.name.trim(),
      calories: parsedNums.calories!,
      protein: parsedNums.protein!,
      fat: parsedNums.fat!,
      carbs: parsedNums.carbs!,
      category: form.category.trim() || null,
    };
    const result = await (original ? updateFood(original.name, payload) : insertFood(payload))
      .catch(() => ({ error: "食品を保存できませんでした。再試行してください。" }));
    setIsSaving(false);
    if (result.error) return setError(result.error);
    onSaved({ ...original, ...payload } as FoodMaster);
  }

  return (
    <FoodsDialog title={original ? "単品を編集" : copy ? "単品を複製" : "新規食品を追加 (100g あたり)"} busy={isSaving}
      onClose={() => guard.request()} confirm={guard.dialog || (confirmUpdate && (
        <ConfirmDialog label="栄養値の変更を確認" cancelLabel="編集に戻る" confirmLabel="変更を保存"
          message={"使用中のセット " + references?.length + "件の栄養値に反映されます。登録済みの料理・過去の食事記録は変わりません。"}
          onCancel={() => setConfirmUpdate(false)} onConfirm={() => { setConfirmUpdate(false); void handleAdd(true); }} />
      ))}
      footer={<>
        <button type="button" disabled={isSaving} className={cancelClass} onClick={() => guard.request()}>キャンセル</button>
        <button type="button" onClick={() => void handleAdd()} disabled={isSaving} className={saveClass}>{isSaving ? "保存中..." : "保存"}</button>
      </>}>
      <fieldset disabled={isSaving} onKeyDown={guard.onKeyDown} className="min-w-0">
        {original && <p className="mb-3 text-xs">名前は固定です。別の商品として残す場合は「複製」を使ってください。
          {references ? "使用中のセット " + references.length + "件" : "使用先を確認できません。"}</p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {(["name", "calories", "protein", "fat", "carbs"] as const).map((field) => (
            <div key={field}>
              <label htmlFor={"food-" + field} className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                {{ name: "食品名", calories: "kcal", protein: "P (g)", fat: "F (g)", carbs: "C (g)" }[field]}
              </label>
              <input
                readOnly={field === "name" && !!original} required id={"food-" + field} aria-invalid={invalid === field} aria-describedby={invalid === field ? "food-error" : undefined}
                type={field === "name" ? "text" : "number"}
                step="any"
                min="0"
                value={form[field]}
                onChange={(e) => setForm((prev) => ({ ...prev, [field]: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white read-only:bg-slate-100 dark:read-only:bg-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 px-2 py-1.5 text-sm outline-none focus:border-blue-400"
              />
            </div>
          ))}

          {/* カテゴリ（既存から選択 or 新規入力） */}
          <div>
            <label htmlFor="food-category" className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">カテゴリ（任意）</label>
            {!newCategoryMode ? (
              <select id="food-category" aria-label="カテゴリ"
                value={form.category}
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
                <option value="">なし</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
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
        {/* PFC由来kcal 参考表示 */}
        {(() => {
          const p = parseFloat(form.protein);
          const f = parseFloat(form.fat);
          const c = parseFloat(form.carbs);
          if (!Number.isFinite(p) || !Number.isFinite(f) || !Number.isFinite(c)) return null;
          const pfcKcal = Math.round(p * 4 + f * 9 + c * 4);
          return (
            <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
              PFC由来kcal: <span className="font-medium text-slate-600 dark:text-slate-300">{pfcKcal} kcal</span>
            </p>
          );
        })()}
        {error && <p id="food-error" role="alert" className="mt-2 text-sm text-rose-600">{error}</p>}
      </fieldset>
    </FoodsDialog>
  );
}
