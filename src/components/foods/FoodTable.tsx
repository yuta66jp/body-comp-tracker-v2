"use client";

import { useState, useMemo, useTransition } from "react";
import { CatalogList } from "./CatalogList";
import { useCatalog } from "./useCatalog";
import { RegisterButton } from "./FoodsControls";
import { mutate } from "swr";
import type { FoodMaster, TablesInsert } from "@/lib/supabase/types";
import { parseStrictNumber } from "@/lib/utils/parseNumber";
import { insertFood, deleteFood } from "@/app/actions/foods";
import { useDraftGuard } from "./useDraftGuard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { MenuEntry } from "@/lib/hooks/useMenuList";
import { FoodsDialog, cancelClass, saveClass } from "./FoodsDialog";
import { FoodUsage, usedBy } from "./FoodUsage";

interface FoodTableProps {
  menus?: MenuEntry[] | null;
  onEditSet?: (name: string) => void;
  initialFoods: FoodMaster[];
  onFoodsChange?: (foods: FoodMaster[]) => void;
}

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

export function FoodTable({ initialFoods, onFoodsChange, menus = [], onEditSet }: FoodTableProps) {
  const [foods, setFoods] = useState<FoodMaster[]>(initialFoods);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<NewFood>(EMPTY_FOOD);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [invalid, setInvalid] = useState("");
  /** true のとき新規カテゴリ名をテキスト入力、false のとき既存から選択 */
  const [newCategoryMode, setNewCategoryMode] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const categories = useMemo(() => {
    const cats = Array.from(
      new Set(foods.map((f) => f.category).filter((c): c is string => !!c))
    ).sort();
    return ["すべて", ...cats];
  }, [foods]);

  const catalog = useCatalog(foods, "単品", food => food);

  function startNew(name = "") {
    setForm({ ...EMPTY_FOOD, name });
    setShowForm(true);
    setInvalid("");
    catalog.dismiss();
    setListError(null);
  }

  const guard = useDraftGuard(Object.values(form).some(Boolean), isSaving, closeForm, showForm);

  function closeForm() {
    setShowForm(false);
    setForm(EMPTY_FOOD);
    setError(null);
    setIsSaving(false);
    setInvalid("");
    catalog.dismiss();
    setNewCategoryMode(false);
  }

  function report(field: string, message: string) {
    setInvalid(field);
    setError(message);
    document.getElementById("food-" + field)?.focus();
  }

  async function handleAdd() {
    if (isSaving) return;
    setListError(null);
    if (!form.name.trim()) return report("name", "食品名は必須です");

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

    setInvalid("");
    setIsSaving(true);
    setError(null);

    const payload: TablesInsert<"food_master"> = {
      name: form.name.trim(),
      calories: parsedNums["calories"]!,
      protein: parsedNums["protein"]!,
      fat: parsedNums["fat"]!,
      carbs: parsedNums["carbs"]!,
      category: form.category.trim() || null,
    };
    const { error: err } = await insertFood(payload).catch(() => ({ error: "食品を保存できませんでした。再試行してください。" }));

    setIsSaving(false);
    if (err) return setError(err);

    const next = [...foods, payload as FoodMaster].sort((a, b) => a.name.localeCompare(b.name));
    setFoods(next);
    onFoodsChange?.(next);
    void mutate("food_master"); // FoodPicker (useFoodList) の SWR キャッシュを無効化
    closeForm();
    catalog.notify(payload.name, "✓ 保存しました");
  }

  function handleDelete(name: string) {
    startTransition(async () => {
      const { error: err } = await deleteFood(name).catch(() => ({ error: "削除できませんでした。再試行してください。" }));
      if (err) {
        setListError(err);
        return;
      }
      setListError(null);
      catalog.notify(name, "を削除しました", foods.find(food => food.name === name));
      const next = foods.filter(f => f.name !== name);
      setFoods(next);
      onFoodsChange?.(next);
      void mutate("food_master"); // FoodPicker (useFoodList) の SWR キャッシュを無効化
    });
  }

  function restore(food: FoodMaster) {
    startTransition(async () => {
      const { name, calories, protein, fat, carbs, category } = food;
      const result = await insertFood({ name, calories, protein, fat, carbs, category })
        .catch(() => ({ error: "復元できませんでした。再試行してください。" }));
      if (result.error) return setListError(result.error);
      setListError(null);
      const next = [...foods, food];
      setFoods(next);
      onFoodsChange?.(next);
      void mutate("food_master");
      catalog.notify(name, "を元に戻しました");
    });
  }

  function confirmAndDelete(name: string) {
    guard.request(() => { closeForm(); setConfirmDelete(name); });
  }

  const references = confirmDelete === null ? [] : usedBy(menus, confirmDelete);

  return (
    <div className="flex flex-col gap-4">
      {confirmDelete !== null && (references?.length !== 0 ? (
        <FoodsDialog title={confirmDelete + "は削除できません"} onClose={() => setConfirmDelete(null)}>
          {references && <p className="mb-3">セットからこの食品を外して保存した後、改めて削除してください。</p>}
          <FoodUsage references={references} open={onEditSet && (name => { setConfirmDelete(null); onEditSet(name); })} />
        </FoodsDialog>
      ) : (
        <ConfirmDialog
          message={`食品『${confirmDelete}』を削除しますか？ 使用中のセット 0件。登録済みの料理と過去の食事記録は変わりません。`}
          onConfirm={() => { handleDelete(confirmDelete); setConfirmDelete(null); }}
          onCancel={() => setConfirmDelete(null)}
        />
      ))}
      <RegisterButton name="単品" disabled={showForm || isPending} onClick={() => startNew()} />
      {catalog.controls(showForm || isPending ? undefined : startNew)}

      {listError && (
        <p role="alert" className="order-4 rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-600 dark:border-rose-800/50 dark:bg-rose-900/20 dark:text-rose-300">
          {listError}
        </p>
      )}

      {/* ── 追加フォーム ── */}
      {catalog.notice(restore, isPending)}
      {showForm && (
        <FoodsDialog title="新規食品を追加 (100g あたり)" busy={isSaving} onClose={() => guard.request()} confirm={guard.dialog}
          footer={<>
            <button type="button" disabled={isSaving} className={cancelClass} onClick={() => guard.request()}>キャンセル</button>
            <button type="button" onClick={handleAdd} disabled={isSaving} className={saveClass}>{isSaving ? "保存中..." : "保存"}</button>
          </>}>
        <fieldset disabled={isSaving} onKeyDown={guard.onKeyDown} className="min-w-0">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {(["name", "calories", "protein", "fat", "carbs"] as const).map((field) => (
              <div key={field}>
                <label htmlFor={"food-" + field} className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                  {{ name: "食品名", calories: "kcal", protein: "P (g)", fat: "F (g)", carbs: "C (g)" }[field]}
                </label>
                <input
                  required id={"food-" + field} aria-invalid={invalid === field} aria-describedby={invalid === field ? "food-error" : undefined}
                  type={field === "name" ? "text" : "number"}
                  step="any"
                  min="0"
                  value={form[field]}
                  onChange={(e) => setForm((prev) => ({ ...prev, [field]: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 px-2 py-1.5 text-sm outline-none focus:border-blue-400"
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
                    if (e.target.value === "__NEW__") {
                      setNewCategoryMode(true);
                      setForm((prev) => ({ ...prev, category: "" }));
                    } else {
                      setForm((prev) => ({ ...prev, category: e.target.value }));
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 px-2 py-1.5 text-sm outline-none focus:border-blue-400"
                >
                  <option value="">なし</option>
                  {categories.filter((c) => c !== "すべて").map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                  <option value="__NEW__">＋ 新規カテゴリ...</option>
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
      )}

      <CatalogList kind="単品" catalog={catalog} values={food => food}
        empty={catalog.active ? "該当なし" : "食品が登録されていません"}
        description={food => food.category || "未分類"} disabled={isPending || showForm}
        detail={(food, close) => <FoodUsage references={usedBy(menus, food.name)}
          open={onEditSet && (name => { close(); onEditSet(name); })} />}
        copy={food => {
          startNew();
          setForm({ name: food.name + "（コピー）", category: food.category ?? "",
            calories: String(food.calories ?? ""), protein: String(food.protein ?? ""),
            fat: String(food.fat ?? ""), carbs: String(food.carbs ?? "") });
        }}
        remove={food => confirmAndDelete(food.name)} />
    </div>
  );
}
