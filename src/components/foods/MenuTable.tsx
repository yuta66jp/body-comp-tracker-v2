"use client";

import { formatNutrient, sumProducts } from "@/lib/utils/nutritionPrecision";
import { useImperativeHandle, useState, useRef, useMemo, useTransition } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { useSWRConfig } from "swr";
import type { FoodMaster, RecipeItem } from "@/lib/supabase/types";
import { foodUnit } from "@/lib/foodNutrition";
import { MENU_GRAMS, MENU_AMOUNT_ERROR, addMenuAmounts, menuUnit, parseMenuAmount, validMenuAmount, validMenuAmounts } from "@/lib/schemas/menuAmount";
import type { MenuEntry } from "@/lib/hooks/useMenuList";
import { insertMenu, updateMenu, deleteMenu } from "@/app/actions/foods";
import { combineMenuItems, resolveMenu } from "@/components/meal/resolveMenu";
import { CatalogList } from "./CatalogList";
import { FoodsDialog, saveClass } from "./FoodsDialog";
import { IngredientPicker, type IngredientPickerHandle } from "./IngredientPicker";
import { useCatalog } from "./useCatalog";
import { RegisterButton } from "./FoodsControls";
import { useDraftGuard } from "./useDraftGuard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

interface MenuTableProps {
  initialMenus: MenuEntry[];
  editor?: React.Ref<(name: string) => void>;
  onMenusChange?: (menus: MenuEntry[]) => void;
  foods: FoodMaster[];
}

interface EditingMenu {
  originalName: string | null; // null = 新規
  name: string;
  items: (RecipeItem & { amountInput?: string })[];
}

function calcRecipeItemKcal(item: RecipeItem, foodMap: Map<string, FoodMaster>): number {
  const food = foodMap.get(item.name);
  return food && menuUnit(item) === foodUnit(food) ? sumProducts([[food.calories ?? Number.NaN, item.amount, 0.01]]) : 0;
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

export function MenuTable({ initialMenus, foods, editor, onMenusChange }: MenuTableProps) {
  const { mutate } = useSWRConfig();
  const [menus, setMenus] = useState<MenuEntry[]>(() => initialMenus.map(menu => ({ ...menu, recipe: combineMenuItems(menu.recipe) })));
  const [editing, setEditing] = useState<EditingMenu | null>(null);
  const picker = useRef<IngredientPickerHandle>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const [addFood, setAddFood] = useState("");
  const [addAmount, setAddAmount] = useState("100");
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
  const [amountUnit, setAmountUnit] = useState<RecipeItem["unit"] | null>();
  const [saveError, setSaveError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [confirmDeleteMenu, setConfirmDeleteMenu] = useState<string | null>(null);
  const [confirmRemoveItem, setConfirmRemoveItem] = useState<{ idx: number; name: string } | null>(null);

  const foodMap = useMemo(() => new Map(foods.map((f) => [f.name, f])), [foods]);

  const replacing = replaceIndex === null ? undefined : editing?.items[replaceIndex];
  const selectedFood = foodMap.get(addFood);
  const selectedUnit = selectedFood ? foodUnit(selectedFood) : amountUnit ?? "g";
  // 検索中に新規登録した食品も、最新の一覧から単位を確認してから数量を採用する。
  const changedUnit = !!selectedFood && amountUnit !== undefined && amountUnit !== selectedUnit;
  const amount = changedUnit ? null : parseMenuAmount(addAmount);
  const existing = editing?.items.find((item, i) => i !== replaceIndex && item.name === addFood);
  const conflict = !!existing && menuUnit(existing) !== selectedUnit;
  const combined = amount === null ? null : addMenuAmounts(existing?.amount ?? 0, amount);
  const invalidAddition = !!addFood && (conflict || combined === null || !validMenuAmount(combined));
  const resolved = editing && resolveMenu(editing.items, foodMap);
  const invalidItems = editing && (
    editing.items.some(item => item.amountInput !== undefined && parseMenuAmount(item.amountInput) === null)
    || (!resolved?.missing.length && !resolved?.mismatched.length && !validMenuAmounts(editing.items))
  );
  const preview = invalidItems ? null : resolved?.totals;
  const original = menus.find(menu => menu.name === editing?.originalName);
  const dirty = !!editing && (
    editing.name !== (original?.name ?? "") || replaceIndex !== null || !!search || !!addFood || addAmount !== "100" ||
    editing.items.length !== (original?.recipe.length ?? 0) ||
    editing.items.some((item, i) => {
      const previous = original?.recipe[i];
      return item.name !== previous?.name || menuUnit(item) !== menuUnit(previous) || (item.amountInput ?? String(item.amount)) !== String(previous.amount);
    })
  );
  const guard = useDraftGuard(dirty, isSaving, () => setEditing(null), !!editing);

  const catalog = useCatalog(menus, "セット", menu => resolveMenu(menu.recipe, foodMap).totals);

  function startNew(name = "") {
    setReplaceIndex(null);
    setAmountUnit(undefined);
    setAddFood("");
    setSearch("");
    setAddAmount("100");
    setEditing({ originalName: null, name, items: [] });
    setSaveError(null);
    setListError(null);
    catalog.dismiss();
  }

  function startEdit(menu: MenuEntry) {
    setReplaceIndex(null);
    setAmountUnit(undefined);
    setAddFood("");
    setSearch("");
    setAddAmount("100");
    setEditing({ originalName: menu.name, name: menu.name, items: [...menu.recipe] });
    setSaveError(null);
    setListError(null);
    catalog.dismiss();
  }

  useImperativeHandle(editor, () => name => {
    const menu = menus.find(entry => entry.name === name);
    if (menu) startEdit(menu);
  });

  function clearSelection() {
    setAddFood("");
    setSearch("");
    setAddAmount("100");
    setReplaceIndex(null);
    setAmountUnit(undefined);
    setSaveError(null);
  }

  function addItemToEditing() {
    if (!editing || !selectedFood || combined === null || invalidAddition || invalidItems) return;
    const added: RecipeItem = { name: addFood, amount: combined, unit: selectedUnit };
    const items = editing.items.flatMap((item, index) => {
      if (item === existing) return [added];
      if (index === replaceIndex) return existing ? [] : [added];
      return [item];
    });
    if (!existing && replaceIndex === null) items.push(added);
    setEditing({ ...editing, items });
    clearSelection();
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
    if (idx === replaceIndex) clearSelection();
    else if (replaceIndex !== null && idx < replaceIndex) setReplaceIndex(replaceIndex - 1);
    setSaveError(null);
    setEditing({ ...editing, items: editing.items.filter((_, i) => i !== idx) });
  }

  function publishMenus(next: MenuEntry[]) {
    setMenus(next);
    onMenusChange?.(next);
    // 食事画面が閉じていても、次回表示時に変更前の分量を使わない。
    void mutate("menu_master", next, { revalidate: true });
  }

  async function handleSave() {
    if (isSaving || !editing || invalidAddition || invalidItems) return;
    if (search.trim()) { picker.current?.focus(); return; }
    if (replaceIndex !== null && !addFood) return setSaveError("置き換える食品を選択してください");
    if (addFood) {
      addButton.current?.focus();
      return;
    }
    setListError(null);
    if (!editing.name.trim()) { document.getElementById("set-name")?.focus(); return setSaveError("セット名は必須です"); }
    if (editing.items.length === 0) { picker.current?.focus(); return setSaveError("1品以上追加してください"); }

    if (!resolved?.totals) return setSaveError("材料の単位と分量を確認し、該当の食品を置き換えるか外してください。");
    setIsSaving(true);
    setSaveError(null);

    const nextName = editing.name.trim();
    const recipe = editing.items.map(({ name, amount, unit }) => ({ name, amount, unit: unit ?? "g" }));
    const payload = { name: nextName, recipe };

    const { error } = await (editing.originalName === null
      ? insertMenu(payload)
      : updateMenu(editing.originalName, payload)
    ).catch(() => ({ error: "セットを保存できませんでした。再試行してください。" }));

    setIsSaving(false);
    if (error) return setSaveError(error);

    const filtered = menus.filter(m => m.name !== editing.originalName && m.name !== payload.name);
    const next = [...filtered, payload].sort((a, b) => a.name.localeCompare(b.name));
    publishMenus(next);
    catalog.notify(payload.name, "✓ セットを保存しました");
    setEditing(null);
  }

  function restore(menu: MenuEntry) {
    startTransition(async () => {
      const result = await insertMenu(menu).catch(() => ({ error: "復元できませんでした。再試行してください。" }));
      if (result.error) return setListError(result.error);
      setListError(null);
      const next = [...menus, menu];
      publishMenus(next);
      catalog.notify(menu.name, "を元に戻しました");
    });
  }

  function handleDelete(name: string) {
    startTransition(async () => {
      const { error } = await deleteMenu(name).catch(() => ({ error: "削除できませんでした。" }));
      if (error) {
        setListError(error);
        return;
      }
      setListError(null);
      catalog.notify(name, "を削除しました", menus.find(menu => menu.name === name));
      const next = menus.filter(m => m.name !== name);
      publishMenus(next);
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
      <RegisterButton name="セット" disabled={isSaving || isPending || editing?.originalName === null} onClick={() => guard.request(() => startNew())} />
      {catalog.controls(editing || isPending ? undefined : startNew)}

      {listError && (
        <p role="alert" className="rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-600 dark:border-rose-800/50 dark:bg-rose-900/20 dark:text-rose-300">
          {listError}
        </p>
      )}

      {catalog.notice(restore, isPending)}
      {editing && (
        <FoodsDialog wide title={editing.originalName === null ? "セットを新規登録" : "セットを編集"}
          onClose={() => guard.request()} busy={isSaving} confirm={guard.dialog || (confirmRemoveItem !== null && (
            <ConfirmDialog
              message={`セットメニュー内の食品『${confirmRemoveItem.name}』を削除しますか？`}
              onConfirm={() => { removeItemFromEditing(confirmRemoveItem.idx); setConfirmRemoveItem(null); }}
              onCancel={() => setConfirmRemoveItem(null)}
            />
          ))} footer={<>
            <div aria-live="polite" className="mr-auto text-xs font-medium">
              <p className="text-sm">{editing.items.length}品 ・ <span>計 {formatNutrient(preview?.calories, 2)} kcal</span></p>
              {preview && <span>P {formatNutrient(preview.protein, 2)}g F {formatNutrient(preview.fat, 2)}g C {formatNutrient(preview.carbs, 2)}g</span>}
            </div>
            <button type="button" onClick={handleSave} disabled={isSaving || invalidAddition || !!invalidItems}
              className={saveClass}>{isSaving ? "保存中..." : "保存"}</button>
          </>}>
        <fieldset disabled={isSaving} onKeyDown={guard.onKeyDown} className="min-w-0 space-y-3">
          <label htmlFor="set-name" className="block font-medium">セット名（必須）</label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              id="set-name" required aria-describedby={saveError ? "set-error" : undefined}
              placeholder="セット名（例: 鶏飯セット）"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-amber-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          {(!!resolved?.missing.length || !!resolved?.mismatched.length) && <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">
            見つからない食品や単位が異なる食品を置き換えるか、セットから外してください。
          </p>}
          <div className="grid grid-cols-[5rem_auto_minmax(0,1fr)] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_5rem_auto_auto]">
            <IngredientPicker label="セットに追加する食品" input={picker} amount={amountRef}
              foods={foods}
              selected={addFood} query={search} onQuery={setSearch}
              onSelect={name => { setAddFood(name); setSaveError(null); }} />
            <input
              type="number"
              inputMode="decimal"
              ref={amountRef} aria-label={`セットに追加する分量 (${selectedUnit})`}
              aria-invalid={invalidAddition}
              min={MENU_GRAMS.min}
              max={MENU_GRAMS.max}
              step="any"
              value={changedUnit ? "" : addAmount}
              onChange={(e) => { setAddAmount(e.target.value); setAmountUnit(selectedUnit); }}
              className="w-20 sm:mt-5 rounded-lg border border-gray-200 bg-white px-2 py-2 text-right text-sm outline-none focus:border-amber-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
            <span className="mt-3 sm:mt-8 text-xs text-gray-400 dark:text-slate-500">{selectedUnit}</span>
            <button
              ref={addButton}
              type="button"
              onClick={addItemToEditing}
              aria-label={replaceIndex === null ? "セットに食品を追加" : "置き換える"}
              disabled={!selectedFood || invalidAddition || !!invalidItems}
              className="flex min-h-11 items-center justify-center gap-1 rounded-lg bg-blue-700 sm:mt-5 px-1 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-40"
            >
              <Plus size={14} />{replaceIndex === null ? "セットに追加" : "置き換える"}
            </button>
          </div>
          {(addFood || search || replaceIndex !== null) && (
            <div role="status" className="flex flex-wrap items-center justify-between text-xs text-amber-800 dark:text-amber-200">
              {replacing ? `${replacing.name}の置き換えは未確定です` : "未追加・合計に含まれません"}
              <button type="button" className="min-h-11 underline" onMouseDown={event => event.preventDefault()} onClick={() => {
                clearSelection();
                picker.current?.focusAfterCancel();
              }}>選択を取り消す</button>
            </div>
          )}

          {(invalidAddition || invalidItems) && (
            <p role="alert" className="text-xs text-rose-500">
              {conflict ? "単位が異なるため合算できません。追加済みの材料を置き換えてください。"
                : changedUnit ? `単位が変わります。${selectedUnit}で分量を入力し直してください。` : MENU_AMOUNT_ERROR}
            </p>
          )}

          <p className="text-sm">追加済みの食品 {editing.items.length}品</p>
          {editing.items.length > 0 && (
            <ul className="rounded-lg border border-gray-100 bg-white divide-y divide-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:divide-slate-700/60">
              {editing.items.map((ri, originalIdx) => {
                const kcal = calcRecipeItemKcal(ri, foodMap);
                const food = foodMap.get(ri.name);
                if (!food || menuUnit(ri) !== foodUnit(food)) return (
                  <li key={`${ri.name}-${originalIdx}`} className="flex flex-wrap items-center gap-2 bg-amber-50 px-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                    <span className="min-w-0 flex-1 break-words">{ri.name}（{food ? "単位が異なります" : "見つかりません"}） {ri.amount}{menuUnit(ri) ?? "（単位不明）"}</span>
                    <button type="button" disabled={!!search || !!addFood || replaceIndex !== null} className="min-h-11 underline disabled:opacity-50"
                      aria-label={`${ri.name}を置き換える`} onClick={() => {
                        setReplaceIndex(originalIdx);
                        setAmountUnit(menuUnit(ri));
                        setAddAmount(String(ri.amount));
                        setSaveError(null);
                        picker.current?.focus({ clearCategory: true });
                      }}>置き換え</button>
                    <button type="button" className="size-11" aria-label={`${ri.name}を削除`}
                      onClick={() => setConfirmRemoveItem({ idx: originalIdx, name: ri.name })}><X size={18} /></button>
                  </li>
                );
                const raw = ri.amountInput ?? String(ri.amount);
                const invalid = parseMenuAmount(raw) === null;
                return (
                  <li key={ri.name} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span className="min-w-0 break-words text-gray-800 dark:text-slate-200">{ri.name}</span>
                    <div className="flex items-center gap-3 text-xs text-gray-400 dark:text-slate-500">
                      <label className="flex items-center gap-1">
                        <input
                          type="number" inputMode="decimal" step="any" min={MENU_GRAMS.min} max={MENU_GRAMS.max}
                          aria-label={`${ri.name}の分量 (${menuUnit(ri)})`} aria-invalid={invalid}
                          value={raw} onChange={e => editAmount(originalIdx, e.target.value)}
                          className="w-20 rounded-lg border px-1 py-2 text-right text-gray-800 dark:bg-slate-800 dark:text-slate-100"
                        />{menuUnit(ri)}
                      </label>
                      <span className="text-gray-600 font-medium dark:text-slate-300">{invalid ? "—" : formatNutrient(kcal, 2)} kcal</span>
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
            </ul>
          )}

          {saveError && <p id="set-error" role="alert" className="text-sm text-rose-600">{saveError}</p>}
        </fieldset>
        </FoodsDialog>
      )}

      {/* ── メニュー一覧 ── */}
      <CatalogList kind="セット" catalog={catalog} disabled={isPending || !!editing}
        values={menu => resolveMenu(menu.recipe, foodMap).totals}
        empty={catalog.active ? "該当するセットがありません" : "セットメニューが登録されていません"}
        description={menu => menu.recipe.length + "品"}
        detail={menu => <>
          <p>食事記録に追加後も、食品ごとに分量を調整できます。</p>
          <ul className="space-y-2">
            {sortRecipeItemsByCalories(menu.recipe, foodMap).map((item, i) => {
              const food = foodMap.get(item.name);
              const value = !food ? "要修正（見つかりません）" : menuUnit(item) !== foodUnit(food)
                ? "要修正（単位が異なります）" : formatNutrient(calcRecipeItemKcal(item, foodMap), 2) + " kcal";
              return <li key={`${item.name}-${i}`} className="flex flex-wrap justify-between gap-2">
                <span>{item.name}</span><span>{item.amount}{menuUnit(item) ?? "（単位不明）"} ・ {value}</span>
              </li>;
            })}
          </ul>
        </>}
        edit={startEdit}
        copy={menu => {
          startNew();
          setEditing({ originalName: null, name: menu.name + "（コピー）", items: [...menu.recipe] });
        }}
        remove={menu => setConfirmDeleteMenu(menu.name)} />
    </div>
  );
}
