"use client";

import { useState, useRef, useMemo, useTransition } from "react";
import { Plus, Trash2, Save, ChevronDown, ChevronUp, X } from "lucide-react";
import { mutate } from "swr";
import type { FoodMaster, RecipeItem } from "@/lib/supabase/types";
import { MENU_GRAMS, MENU_AMOUNT_ERROR, addMenuAmounts, parseMenuAmount, validMenuAmount, validMenuAmounts } from "@/lib/schemas/menuAmount";
import type { MenuEntry } from "@/lib/hooks/useMenuList";
import { insertMenu, updateMenu, deleteMenu } from "@/app/actions/foods";
import { useDraftGuard } from "./useDraftGuard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

interface MenuTableProps {
  initialMenus: MenuEntry[];
  foods: FoodMaster[];
}

interface EditingMenu {
  originalName: string | null; // null = 新規
  name: string;
  items: (RecipeItem & { amountInput?: string })[];
}

function calcRecipeItemKcal(item: RecipeItem, foodMap: Map<string, FoodMaster>): number {
  const food = foodMap.get(item.name);
  return food ? Math.round(((food.calories ?? 0) * item.amount) / 100) : 0;
}

function calcRecipeKcal(items: RecipeItem[], foodMap: Map<string, FoodMaster>) {
  return items.reduce((sum, ri) => {
    return sum + calcRecipeItemKcal(ri, foodMap);
  }, 0);
}

export function sortRecipeItemsByCalories(items: RecipeItem[], foodMap: Map<string, FoodMaster>): RecipeItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const calorieDifference = calcRecipeItemKcal(b.item, foodMap) - calcRecipeItemKcal(a.item, foodMap);
      return calorieDifference || a.index - b.index;
    })
    .map(({ item }) => item);
}

export function MenuTable({ initialMenus, foods }: MenuTableProps) {
  const [menus, setMenus] = useState<MenuEntry[]>(initialMenus);
  const [editing, setEditing] = useState<EditingMenu | null>(null);
  const [expandedMenu, setExpandedMenu] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [addFood, setAddFood] = useState("");
  const [addAmount, setAddAmount] = useState("100");
  const [addCategory, setAddCategory] = useState("すべて");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [confirmDeleteMenu, setConfirmDeleteMenu] = useState<string | null>(null);
  const [confirmRemoveItem, setConfirmRemoveItem] = useState<{ idx: number; name: string } | null>(null);

  const foodMap = useMemo(() => new Map(foods.map((f) => [f.name, f])), [foods]);

  const foodCategories = useMemo(() => {
    const cats = Array.from(
      new Set(foods.map((f) => f.category).filter((c): c is string => !!c))
    ).sort();
    return ["すべて", ...cats];
  }, [foods]);

  const filteredFoodsForAdd = useMemo(() =>
    addCategory === "すべて" ? foods : foods.filter((f) => f.category === addCategory),
    [foods, addCategory]
  );

  const amount = parseMenuAmount(addAmount);
  const existingAmount = editing?.items.find(item => item.name === addFood)?.amount ?? 0;
  const combined = amount === null ? null : addMenuAmounts(existingAmount, amount);
  const invalidAddition = !!addFood && (combined === null || !validMenuAmount(combined));
  const invalidItems = editing && (!validMenuAmounts(editing.items) ||
    editing.items.some(item => item.amountInput !== undefined && parseMenuAmount(item.amountInput) === null));

  const original = menus.find(menu => menu.name === editing?.originalName);
  const dirty = !!editing && (
    editing.name !== (original?.name ?? "") || !!addFood || addAmount !== "100" ||
    editing.items.length !== (original?.recipe.length ?? 0) ||
    editing.items.some((item, i) => {
      const previous = original?.recipe[i];
      return item.name !== previous?.name || (item.amountInput ?? String(item.amount)) !== String(previous.amount);
    })
  );
  const guard = useDraftGuard(dirty, isSaving, () => setEditing(null));

  function startNew() {
    setAddCategory("すべて");
    setAddFood("");
    setAddAmount("100");
    setEditing({ originalName: null, name: "", items: [] });
    setSaveError(null);
    setListError(null);
    setSaveSuccess(false);
  }

  function startEdit(menu: MenuEntry) {
    setAddCategory("すべて");
    setAddFood("");
    setAddAmount("100");
    setEditing({ originalName: menu.name, name: menu.name, items: [...menu.recipe] });
    setSaveError(null);
    setListError(null);
    setSaveSuccess(false);
  }

  function addItemToEditing() {
    if (!editing || !addFood) return;
    if (!foodMap.has(addFood) || amount === null || combined === null || invalidAddition || invalidItems) return;
    const exists = editing.items.findIndex((i) => i.name === addFood);
    if (exists >= 0) {
      setEditing({
        ...editing,
        items: editing.items.map((i, idx) =>
          idx === exists ? { name: i.name, amount: combined } : i
        ),
      });
    } else {
      setEditing({ ...editing, items: [...editing.items, { name: addFood, amount }] });
    }
    setAddFood("");
    setAddAmount("100");
  }

  function editAmount(index: number, raw: string) {
    if (!editing) return;
    // 入力途中の文字列は保存用の数値と分け、無効な間は合計と保存を止める。
    const items = editing.items.map((item, i) => i === index
      ? { ...item, amountInput: raw, amount: parseMenuAmount(raw) ?? item.amount }
      : item);
    setEditing({ ...editing, items });
  }

  function removeItemFromEditing(idx: number) {
    if (!editing) return;
    setEditing({ ...editing, items: editing.items.filter((_, i) => i !== idx) });
  }

  async function handleSave() {
    if (isSaving || !editing || invalidAddition || invalidItems) return;
    if (addFood) {
      addButton.current?.focus();
      return;
    }
    setListError(null);
    if (!editing.name.trim()) return setSaveError("セット名は必須です");
    if (editing.items.length === 0) return setSaveError("1品以上追加してください");

    setIsSaving(true);
    setSaveError(null);

    const nextName = editing.name.trim();
    const recipe = editing.items.map(({ name, amount }) => ({ name, amount }));
    const payload = { name: nextName, recipe };

    const { error } = await (editing.originalName === null
      ? insertMenu(payload)
      : updateMenu(editing.originalName, payload)
    ).catch(() => ({ error: "セットを保存できませんでした。再試行してください。" }));

    setIsSaving(false);
    if (error) return setSaveError(error);

    setMenus((prev) => {
      const filtered = prev.filter((m) => m.name !== editing.originalName && m.name !== payload.name);
      return [...filtered, payload].sort((a, b) =>
        a.name.localeCompare(b.name)
      );
    });
    void mutate("menu_master"); // MenuPicker (useMenuList) の SWR キャッシュを無効化
    setSaveSuccess(true);
    setEditing(null);
  }

  function handleDelete(name: string) {
    startTransition(async () => {
      const { error } = await deleteMenu(name);
      if (error) {
        setListError(error);
        return;
      }
      setListError(null);
      setMenus((prev) => prev.filter((m) => m.name !== name));
      void mutate("menu_master"); // MenuPicker (useMenuList) の SWR キャッシュを無効化
    });
  }

  return (
    <div className="space-y-4">
      {confirmDeleteMenu !== null && (
        <ConfirmDialog
          message={`セットメニュー『${confirmDeleteMenu}』を削除しますか？`}
          onConfirm={() => { handleDelete(confirmDeleteMenu); setConfirmDeleteMenu(null); }}
          onCancel={() => setConfirmDeleteMenu(null)}
        />
      )}
      {confirmRemoveItem !== null && (
        <ConfirmDialog
          message={`セットメニュー内の食品『${confirmRemoveItem.name}』を削除しますか？`}
          onConfirm={() => { removeItemFromEditing(confirmRemoveItem.idx); setConfirmRemoveItem(null); }}
          onCancel={() => setConfirmRemoveItem(null)}
        />
      )}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">セットメニュー</h2>
          <p className="text-xs text-slate-400 dark:text-slate-500">複数食品をまとめてログ登録</p>
        </div>
        <button
          disabled={isSaving || isPending || editing?.originalName === null}
          onClick={() => guard.request(startNew)}
          className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600 dark:bg-amber-700 dark:hover:bg-amber-600"
        >
          <Plus size={15} />
          新規セット
        </button>
      </div>

      {listError && (
        <p role="alert" className="rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-600 dark:border-rose-800/50 dark:bg-rose-900/20 dark:text-rose-300">
          {listError}
        </p>
      )}

      {guard.dialog}
      {saveSuccess && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">✓ セットを保存しました</p>}
      {/* 編集フォーム */}
      {editing && (
        <fieldset disabled={isSaving} onKeyDown={guard.onKeyDown} className="min-w-0 rounded-2xl border border-amber-100 bg-amber-50 p-4 space-y-3 dark:border-amber-700/50 dark:bg-amber-900/20">
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="セット名（例: 鶏飯セット）"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-amber-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <button aria-label="閉じる" onClick={() => guard.request()} className="text-gray-400 hover:text-gray-600 dark:text-slate-500 dark:hover:text-slate-300">
              <X size={18} />
            </button>
          </div>

          {/* 食品追加行 */}
          {/* カテゴリフィルター */}
          {foodCategories.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {foodCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => { setAddCategory(cat); setAddFood(""); }}
                  className={`flex-shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                    addCategory === cat
                      ? "bg-amber-500 text-white dark:bg-amber-700"
                      : "bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-[5rem_auto_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_5rem_auto_auto]">
            <select
              aria-label="セットに追加する食品"
              value={addFood}
              onChange={(e) => setAddFood(e.target.value)}
              className="col-span-full min-w-0 w-full sm:col-span-1 rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm outline-none focus:border-amber-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">食品を選択...</option>
              {filteredFoodsForAdd.map((f) => (
                <option key={f.name} value={f.name}>{f.name}</option>
              ))}
            </select>
            <input
              type="number"
              inputMode="decimal"
              aria-label="セットに追加する分量 (g)"
              aria-invalid={invalidAddition}
              min={MENU_GRAMS.min}
              max={MENU_GRAMS.max}
              step="any"
              value={addAmount}
              onChange={(e) => setAddAmount(e.target.value)}
              className="w-20 rounded-lg border border-gray-200 bg-white px-2 py-2 text-right text-sm outline-none focus:border-amber-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
            <span className="self-center text-xs text-gray-400 dark:text-slate-500">g</span>
            <button
              ref={addButton}
              type="button"
              onClick={addItemToEditing}
              aria-label="セットに食品を追加"
              disabled={!addFood || invalidAddition || !!invalidItems}
              className="flex min-h-11 items-center justify-center gap-1 rounded-lg bg-blue-700 px-1 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-40"
            >
              <Plus size={14} />セットに追加
            </button>
          </div>
          {addFood && (
            <div role="status" className="flex flex-wrap items-center justify-between text-xs text-amber-800 dark:text-amber-200">
              未追加・合計に含まれません
              <button type="button" className="min-h-11 underline" onClick={() => { setAddFood(""); setAddAmount("100"); }}>選択を取り消す</button>
            </div>
          )}

          {(invalidAddition || invalidItems) && (
            <p role="alert" className="text-xs text-rose-500">{MENU_AMOUNT_ERROR}</p>
          )}

          <p className="text-sm">追加済みの食品 {editing.items.length}品</p>
          {editing.items.length > 0 && (
            <ul className="rounded-lg border border-gray-100 bg-white divide-y divide-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:divide-slate-700/60">
              {editing.items.map((ri, originalIdx) => {
                const kcal = calcRecipeItemKcal(ri, foodMap);
                const raw = ri.amountInput ?? String(ri.amount);
                const invalid = parseMenuAmount(raw) === null;
                return (
                  <li key={ri.name} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span className="min-w-0 break-words text-gray-800 dark:text-slate-200">{ri.name}</span>
                    <div className="flex items-center gap-3 text-xs text-gray-400 dark:text-slate-500">
                      <label className="flex items-center gap-1">
                        <input
                          type="number" inputMode="decimal" step="any" min={MENU_GRAMS.min} max={MENU_GRAMS.max}
                          aria-label={`${ri.name}の分量 (g)`} aria-invalid={invalid}
                          value={raw} onChange={e => editAmount(originalIdx, e.target.value)}
                          className="w-20 rounded-lg border px-1 py-2 text-right text-gray-800 dark:bg-slate-800 dark:text-slate-100"
                        />g
                      </label>
                      <span className="text-gray-600 font-medium dark:text-slate-300">{invalid ? "—" : kcal} kcal</span>
                      <button
                        onClick={() => setConfirmRemoveItem({ idx: originalIdx, name: ri.name })}
                        className="text-gray-300 hover:text-rose-500 dark:text-slate-600 dark:hover:text-rose-400"
                        aria-label={`${ri.name}を削除`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </li>
                );
                })}
              <li className="px-3 py-2 text-right text-xs font-semibold text-gray-700 dark:text-slate-300">
                計 {invalidItems ? "—" : calcRecipeKcal(editing.items, foodMap)} kcal
              </li>
            </ul>
          )}

          {saveError && <p className="text-xs text-rose-500">{saveError}</p>}

          <div className="flex items-center justify-end gap-3">
            <button
              onClick={handleSave}
              disabled={isSaving || invalidAddition || !!invalidItems}
              className="flex items-center gap-2 rounded-lg bg-blue-500 px-4 py-2 text-sm font-medium text-white hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed dark:bg-blue-800 dark:hover:bg-blue-700"
            >
              <Save size={14} />
              {isSaving ? "保存中..." : "保存"}
            </button>
          </div>
        </fieldset>
      )}

      {/* ── メニュー一覧 ── */}
      {menus.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-400 dark:text-slate-500">
          セットメニューが登録されていません
        </p>
      ) : (
        <>
          {/* モバイル: カードリスト (md 未満) */}
          <div className="md:hidden space-y-2">
            {menus.map((menu) => {
              const kcal = calcRecipeKcal(menu.recipe, foodMap);
              const isOpen = expandedMenu === menu.name;
              return (
                <div key={menu.name} className="rounded-2xl border border-slate-100 bg-white shadow-sm overflow-hidden dark:border-slate-700 dark:bg-slate-900 dark:shadow-none">
                  {/* カードヘッダー */}
                  <div className="flex items-start gap-2 px-4 py-3">
                    <button
                      onClick={() => setExpandedMenu(isOpen ? null : menu.name)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">{menu.name}</div>
                      <div className="mt-0.5 flex items-baseline gap-1.5 text-xs text-slate-400 dark:text-slate-500">
                        <span>{menu.recipe.length} 品</span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="tabular-nums text-base font-bold text-slate-700 dark:text-slate-200">{kcal}</span>
                        <span>kcal</span>
                        {isOpen
                          ? <ChevronUp size={13} className="ml-1 text-slate-400 dark:text-slate-500" />
                          : <ChevronDown size={13} className="ml-1 text-slate-400 dark:text-slate-500" />}
                      </div>
                    </button>
                    <div className="flex flex-shrink-0 items-center gap-1">
                      <button
                        disabled={isSaving || isPending}
                        onClick={() => guard.request(() => startEdit(menu))}
                        className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                      >
                        編集
                      </button>
                      <button
                        onClick={() => setConfirmDeleteMenu(menu.name)}
                        disabled={isPending || !!editing}
                        className="p-2 -mr-1 text-slate-300 hover:text-rose-500 disabled:opacity-40 dark:text-slate-600 dark:hover:text-rose-400"
                        aria-label={`${menu.name}を削除`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  {/* 展開: 食材リスト */}
                  {isOpen && (
                    <div className="border-t border-slate-50 bg-slate-50 px-4 py-3 space-y-1.5 dark:border-slate-700/60 dark:bg-slate-800/60">
                      {sortRecipeItemsByCalories(menu.recipe, foodMap).map((ri) => {
                        const itemKcal = calcRecipeItemKcal(ri, foodMap);
                        return (
                          <div key={`${ri.name}-${ri.amount}`} className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                            <span>{ri.name}</span>
                            <span className="tabular-nums text-slate-400 dark:text-slate-500">{ri.amount}g · {itemKcal} kcal</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* デスクトップ: リスト (md+) */}
          <ul className="hidden md:block rounded-2xl border border-gray-100 bg-white shadow-sm divide-y divide-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:shadow-none dark:divide-slate-700/60">
            {menus.map((menu) => {
              const kcal = calcRecipeKcal(menu.recipe, foodMap);
              const isOpen = expandedMenu === menu.name;
              return (
                <li key={menu.name}>
                  <div className="flex items-center justify-between px-4 py-3">
                    <button
                      onClick={() => setExpandedMenu(isOpen ? null : menu.name)}
                      className="flex flex-1 items-center gap-2 text-left"
                    >
                      {isOpen ? <ChevronUp size={15} className="text-gray-400 dark:text-slate-500" /> : <ChevronDown size={15} className="text-gray-400 dark:text-slate-500" />}
                      <span className="text-sm font-medium text-gray-800 dark:text-slate-100">{menu.name}</span>
                      <span className="text-xs text-gray-400 dark:text-slate-500">{menu.recipe.length} 品 / {kcal} kcal</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        disabled={isSaving || isPending}
                        onClick={() => guard.request(() => startEdit(menu))}
                        className="rounded px-2 py-1 text-xs text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                      >
                        編集
                      </button>
                      <button
                        onClick={() => setConfirmDeleteMenu(menu.name)}
                        disabled={isPending || !!editing}
                        className="text-gray-300 hover:text-rose-500 disabled:opacity-40 dark:text-slate-600 dark:hover:text-rose-400"
                        aria-label={`${menu.name}を削除`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <ul className="border-t border-gray-50 bg-gray-50 px-6 py-2 space-y-1 dark:border-slate-700/60 dark:bg-slate-800/60">
                      {sortRecipeItemsByCalories(menu.recipe, foodMap).map((ri) => {
                        const itemKcal = calcRecipeItemKcal(ri, foodMap);
                        return (
                          <li key={`${ri.name}-${ri.amount}`} className="flex justify-between text-xs text-gray-600 dark:text-slate-300">
                            <span>{ri.name}</span>
                            <span className="dark:text-slate-500">{ri.amount}g — {itemKcal} kcal</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
