"use client";

import { useState, useTransition } from "react";
import { CatalogList } from "./CatalogList";
import { useCatalog } from "./useCatalog";
import { RegisterButton } from "./FoodsControls";
import { mutate } from "swr";
import { categoryLabel, foodCategory } from "@/lib/foodCategories";
import { foodUnit } from "@/lib/foodNutrition";
import { FoodSourceDetail } from "./FoodSourceInfo";
import type { FoodMaster } from "@/lib/supabase/types";
import { FoodEditor, type FoodDraft } from "./FoodEditor";
import { insertFood, deleteFood } from "@/app/actions/foods";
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

export function FoodTable({ initialFoods, onFoodsChange, menus = [], onEditSet }: FoodTableProps) {
  const [local, setFoods] = useState<FoodMaster[]>(initialFoods);
  const foods = onFoodsChange ? initialFoods : local;
  const [editing, setEditing] = useState<FoodDraft | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const catalog = useCatalog(foods, "単品", food => food);

  function open(draft: FoodDraft) {
    catalog.dismiss();
    setListError(null);
    setEditing(draft);
  }

  function saved(food: FoodMaster) {
    const next = editing?.original
      ? foods.map(item => item.name === food.name ? food : item)
      : [...foods, food];
    setFoods(next);
    onFoodsChange?.(next);
    void mutate("food_master", next, { revalidate: true });
    setEditing(null);
    catalog.notify(food.name, "✓ 保存しました");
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
      void mutate("food_master", next, { revalidate: true }); // FoodPicker (useFoodList) の SWR キャッシュを無効化
    });
  }

  function restore(food: FoodMaster) {
    startTransition(async () => {
      const { name, calories, protein, fat, carbs, category } = food;
      const result = await insertFood({ name, calories, protein, fat, carbs, category,
        unit: foodUnit(food), nutrition_source: food.nutrition_source ?? null })
        .catch(() => ({ error: "復元できませんでした。再試行してください。" }));
      if (result.error) return setListError(result.error);
      setListError(null);
      const next = [...foods, food];
      setFoods(next);
      onFoodsChange?.(next);
      void mutate("food_master", next, { revalidate: true });
      catalog.notify(name, "を元に戻しました");
    });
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
      <RegisterButton name="単品" disabled={!!editing || isPending} onClick={() => open({})} />
      {catalog.controls(editing || isPending ? undefined : name => open({ name }))}

      {listError && (
        <p role="alert" className="order-4 rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-600 dark:border-rose-800/50 dark:bg-rose-900/20 dark:text-rose-300">
          {listError}
        </p>
      )}

      {/* ── 追加フォーム ── */}
      {catalog.notice(restore, isPending)}
      {editing && <FoodEditor draft={editing} menus={menus} foods={foods} onClose={() => setEditing(null)} onSaved={saved} />}

      <CatalogList kind="単品" catalog={catalog} values={food => food}
        empty={catalog.active ? "該当なし" : "食品が登録されていません"}
        description={food => categoryLabel(foodCategory(food.category))} disabled={isPending || !!editing}
        detail={(food, close) => <>
          <FoodSourceDetail source={food.nutrition_source} />
          <FoodUsage references={usedBy(menus, food.name)}
            open={onEditSet && (name => { close(); onEditSet(name); })} />
        </>}
        edit={food => open({ original: food })}
        copy={food => open({ copy: food })}
        remove={food => setConfirmDelete(food.name)} />
    </div>
  );
}
