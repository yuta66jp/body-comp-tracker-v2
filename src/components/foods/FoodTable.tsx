"use client";

import { useState, useMemo, useTransition } from "react";
import { RegisterButton } from "./FoodsControls";
import { Trash2, Search, ChevronUp, ChevronDown, ChevronsUpDown } from "lucide-react";
import { mutate } from "swr";
import type { FoodMaster, TablesInsert } from "@/lib/supabase/types";
import { parseStrictNumber } from "@/lib/utils/parseNumber";
import { insertFood, deleteFood } from "@/app/actions/foods";
import { useDraftGuard } from "./useDraftGuard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { MenuEntry } from "@/lib/hooks/useMenuList";
import { FoodsDialog } from "./FoodsDialog";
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

type SortKey = "name" | "calories" | "protein" | "fat" | "carbs";
type SortDir = "asc" | "desc";

function SortIcon({ col, sortKey, sortDir }: { col: SortKey; sortKey: SortKey; sortDir: SortDir }) {
  if (col !== sortKey) return <ChevronsUpDown size={12} className="inline ml-1 text-slate-300 dark:text-slate-600" />;
  return sortDir === "asc"
    ? <ChevronUp size={12} className="inline ml-1 text-blue-500" />
    : <ChevronDown size={12} className="inline ml-1 text-blue-500" />;
}

export function FoodTable({ initialFoods, onFoodsChange, menus = [], onEditSet }: FoodTableProps) {
  const [foods, setFoods] = useState<FoodMaster[]>(initialFoods);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("すべて");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<NewFood>(EMPTY_FOOD);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  /** true のとき新規カテゴリ名をテキスト入力、false のとき既存から選択 */
  const [newCategoryMode, setNewCategoryMode] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [visibleCount, setVisibleCount] = useState(15);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const categories = useMemo(() => {
    const cats = Array.from(
      new Set(foods.map((f) => f.category).filter((c): c is string => !!c))
    ).sort();
    return ["すべて", ...cats];
  }, [foods]);

  const filtered = useMemo(() => {
    let result = foods;
    if (category !== "すべて") result = result.filter((f) => f.category === category);
    if (query) result = result.filter((f) => f.name.toLowerCase().includes(query.toLowerCase()));

    return [...result].sort((a, b) => {
      const aVal = sortKey === "name" ? a.name : a[sortKey];
      const bVal = sortKey === "name" ? b.name : b[sortKey];
      if (typeof aVal === "string" && typeof bVal === "string") {
        return sortDir === "asc" ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return sortDir === "asc" ? (aVal as number) - (bVal as number) : (bVal as number) - (aVal as number);
    });
  }, [foods, query, category, sortKey, sortDir]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => d === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("desc"); // 数値列は大きい順をデフォルトに
    }
  }

  const guard = useDraftGuard(Object.values(form).some(Boolean), isSaving, closeForm, showForm);

  function closeForm() {
    setShowForm(false);
    setForm(EMPTY_FOOD);
    setError(null);
    setIsSaving(false);
    setSaveSuccess(false);
    setNewCategoryMode(false);
  }

  async function handleAdd() {
    if (isSaving) return;
    setListError(null);
    if (!form.name.trim()) return setError("食品名は必須です");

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
        return setError(
          form[field].trim() === ""
            ? `${labelMap[field]} は必須です`
            : `${labelMap[field]} には 0 以上の数値を入力してください`
        );
      }
      parsedNums[field] = v;
    }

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
    setSaveSuccess(true);
  }

  function handleDelete(name: string) {
    startTransition(async () => {
      const { error: err } = await deleteFood(name).catch(() => ({ error: "削除できませんでした。再試行してください。" }));
      if (err) {
        setListError(err);
        return;
      }
      setListError(null);
      const next = foods.filter(f => f.name !== name);
      setFoods(next);
      onFoodsChange?.(next);
      void mutate("food_master"); // FoodPicker (useFoodList) の SWR キャッシュを無効化
    });
  }

  function confirmAndDelete(name: string) {
    guard.request(() => { closeForm(); setConfirmDelete(name); });
  }

  // th 側: padding / font のみ。整列もクリック領域も button 側で担う
  const thSortCls = () =>
    "px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500";

  // ソートボタン: w-full flex で th 全体に広げ、列の種別で整列を切り替える
  const sortBtnCls = (key: SortKey) =>
    `w-full flex items-center ${key === "name" ? "justify-start" : "justify-end"} ` +
    "select-none cursor-pointer hover:text-slate-700 dark:hover:text-slate-200 transition-colors " +
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 " +
    "focus-visible:outline-blue-400 rounded-sm";

  const references = confirmDelete === null ? [] : usedBy(menus, confirmDelete);
  const visibleFoods = filtered.slice(0, visibleCount);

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
      {/* ── 検索（mobile: 最上位 / desktop: 2番目）── */}
      <div className="relative order-1 md:order-2">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={15} />
        <input
          type="text"
          placeholder="食品名で検索..."
          value={query}
          onChange={(e) => { setQuery(e.target.value); setVisibleCount(15); }}
          className="w-full rounded-xl border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"
        />
      </div>

      <RegisterButton name="単品" disabled={showForm || isPending}
        onClick={() => { setShowForm(true); setSaveSuccess(false); setListError(null); }} />
      <p className="order-3 text-xs text-slate-600 dark:text-slate-300">100gあたり</p>

      {/* ── カテゴリフィルター ── */}
      {categories.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 order-3">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => { setCategory(cat); setVisibleCount(15); }}
              className={`flex-shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                category === cat
                  ? "bg-blue-600 text-white dark:bg-blue-800"
                  : "bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {listError && (
        <p role="alert" className="order-4 rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-600 dark:border-rose-800/50 dark:bg-rose-900/20 dark:text-rose-300">
          {listError}
        </p>
      )}

      {/* ── 追加フォーム ── */}
      {guard.dialog}
      {saveSuccess && <p role="status" className="order-4 text-sm text-emerald-700 dark:text-emerald-300">✓ 保存しました</p>}
      {showForm && (
        <fieldset disabled={isSaving} onKeyDown={guard.onKeyDown} className="rounded-2xl border border-blue-100 bg-blue-50 dark:border-blue-800/50 dark:bg-blue-900/20 p-4 order-4">
          <p className="mb-3 text-sm font-semibold text-slate-700 dark:text-slate-200">新規食品を追加 (100g あたり)</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {(["name", "calories", "protein", "fat", "carbs"] as const).map((field) => (
              <div key={field}>
                <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                  {{ name: "食品名", calories: "kcal", protein: "P (g)", fat: "F (g)", carbs: "C (g)" }[field]}
                </label>
                <input
                  type={field === "name" ? "text" : "number"}
                  step="0.1"
                  min="0"
                  value={form[field]}
                  onChange={(e) => setForm((prev) => ({ ...prev, [field]: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 px-2 py-1.5 text-sm outline-none focus:border-blue-400"
                />
              </div>
            ))}

            {/* カテゴリ（既存から選択 or 新規入力） */}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">カテゴリ</label>
              {!newCategoryMode ? (
                <select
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
                    placeholder="新しいカテゴリ名"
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
          {error && <p className="mt-2 text-xs text-rose-500">{error}</p>}
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              onClick={() => guard.request()}
              className="rounded-lg border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-700 dark:text-slate-300 px-4 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-600"
            >
              キャンセル
            </button>
            <button
              onClick={handleAdd}
              disabled={isSaving}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSaving ? "保存中..." : "保存"}
            </button>
          </div>
        </fieldset>
      )}

      {/* ── 食品リスト ── */}
      <div className="rounded-2xl border border-slate-100 bg-white dark:border-slate-700 dark:bg-slate-900 shadow-sm dark:shadow-none overflow-hidden order-5">

        {/* モバイル: カードリスト (md 未満) */}
        <div className="md:hidden divide-y divide-slate-50 dark:divide-slate-700/60">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">
              {query || category !== "すべて" ? "該当なし" : "食品が登録されていません"}
            </p>
          ) : (
            visibleFoods.map((food) => (
              <div key={food.name} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  {/* 食品名 + カテゴリバッジ */}
                  <div className="flex flex-wrap items-baseline gap-1.5">
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{food.name}</span>
                    {food.category && (
                      <span className="rounded-full bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        {food.category}
                      </span>
                    )}
                  </div>
                  {/* kcal */}
                  <div className="mt-0.5 flex items-baseline gap-1">
                    <span className="tabular-nums text-base font-bold text-slate-700 dark:text-slate-200">{food.calories}</span>
                    <span className="text-xs text-slate-400 dark:text-slate-500">kcal</span>
                  </div>
                  {/* PFC */}
                  <div className="mt-1 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span>P <span className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">{food.protein}g</span></span>
                    <span>F <span className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">{food.fat}g</span></span>
                    <span>C <span className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">{food.carbs}g</span></span>
                  </div>
                </div>
                <button
                  onClick={() => confirmAndDelete(food.name)}
                  disabled={isPending || showForm}
                  className="flex-shrink-0 p-2 -mr-1 text-slate-300 dark:text-slate-600 hover:text-rose-500 disabled:opacity-40"
                  aria-label={`${food.name}を削除`}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))
          )}
        </div>

        {/* デスクトップ: テーブル (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              <tr>
                <th
                  className={thSortCls()}
                  aria-sort={sortKey === "name" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  <button type="button" onClick={() => handleSort("name")} className={sortBtnCls("name")}>
                    食品名 <SortIcon col="name" sortKey={sortKey} sortDir={sortDir} />
                  </button>
                </th>
                <th
                  className={thSortCls()}
                  aria-sort={sortKey === "calories" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  <button type="button" onClick={() => handleSort("calories")} className={sortBtnCls("calories")}>
                    kcal <SortIcon col="calories" sortKey={sortKey} sortDir={sortDir} />
                  </button>
                </th>
                <th
                  className={thSortCls()}
                  aria-sort={sortKey === "protein" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  <button type="button" onClick={() => handleSort("protein")} className={sortBtnCls("protein")}>
                    P (g) <SortIcon col="protein" sortKey={sortKey} sortDir={sortDir} />
                  </button>
                </th>
                <th
                  className={thSortCls()}
                  aria-sort={sortKey === "fat" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  <button type="button" onClick={() => handleSort("fat")} className={sortBtnCls("fat")}>
                    F (g) <SortIcon col="fat" sortKey={sortKey} sortDir={sortDir} />
                  </button>
                </th>
                <th
                  className={thSortCls()}
                  aria-sort={sortKey === "carbs" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  <button type="button" onClick={() => handleSort("carbs")} className={sortBtnCls("carbs")}>
                    C (g) <SortIcon col="carbs" sortKey={sortKey} sortDir={sortDir} />
                  </button>
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  カテゴリ
                </th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-400">
                    {query || category !== "すべて" ? "該当なし" : "食品が登録されていません"}
                  </td>
                </tr>
              ) : (
                visibleFoods.map((food) => (
                  <tr key={food.name} className="border-b border-slate-50 dark:border-slate-700/60 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-100">{food.name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">{food.calories}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">{food.protein}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">{food.fat}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">{food.carbs}</td>
                    <td className="px-4 py-2.5 text-slate-400 dark:text-slate-500 text-xs">{food.category ?? "—"}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => confirmAndDelete(food.name)}
                        disabled={isPending || showForm}
                        className="text-slate-300 dark:text-slate-600 hover:text-rose-500 disabled:opacity-40"
                        aria-label={`${food.name}を削除`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* さらに表示ボタン（mobile / desktop 共通） */}
        {visibleCount < filtered.length && (
          <div className="border-t border-slate-100 dark:border-slate-700 px-4 py-2 text-center">
            <button
              onClick={() => setVisibleCount((c) => c + 15)}
              className="text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              さらに表示（残り {filtered.length - visibleCount} 件）
            </button>
          </div>
        )}

        {/* 件数フッター（mobile / desktop 共通） */}
        <div className="border-t border-slate-100 dark:border-slate-700 px-4 py-2 text-xs text-slate-400 dark:text-slate-500">
          {filtered.length} 件中 {Math.min(visibleCount, filtered.length)} 件を表示
          {category !== "すべて" && <span className="ml-1 text-blue-500">{category}</span>}
        </div>
      </div>
    </div>
  );
}
