"use client";

import { addDecimal, formatNutrient } from "@/lib/utils/nutritionPrecision";
import { useState, useRef, useTransition } from "react";
import { CatalogList } from "./CatalogList";
import { FoodsDialog, saveClass, cancelClass } from "./FoodsDialog";
import { IngredientPicker, type IngredientPickerHandle } from "./IngredientPicker";
import { useCatalog } from "./useCatalog";
import { RegisterButton } from "./FoodsControls";
import { useDraftGuard } from "./useDraftGuard";
import { saveRecipe, setRecipeArchived } from "@/app/actions/recipes";
import { useRecipeList } from "@/lib/hooks/useRecipeList";
import { foodUnit } from "@/lib/foodNutrition";
import { calcRecipeNutrition, ingredientFromFood, NUTRIENT_KEYS, positiveRecipeAmount } from "@/lib/recipes";
import type { Recipe, RecipeIngredient } from "@/lib/recipes";
import type { FoodMaster } from "@/lib/supabase/types";

const inputClass = "w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";
const buttonClass = "rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-700";

function RecipeNutritionLabel({ ingredients }: { ingredients: RecipeIngredient[] }) {
  const nutrition = calcRecipeNutrition(ingredients);
  return <span>{formatNutrient(nutrition.calories, 2)} kcal · P {formatNutrient(nutrition.protein, 2)}g F {formatNutrient(nutrition.fat, 2)}g C {formatNutrient(nutrition.carbs, 2)}g / 1食</span>;
}

function RecipeForm({ foods, recipe, draftName, copy, onSaved, onCancel }: {
  foods: FoodMaster[];
  recipe?: Recipe;
  draftName?: string;
  copy: boolean;
  onSaved: (recipe: Recipe) => void;
  onCancel: () => void;
}) {
  const initialName = recipe ? `${recipe.name}${copy ? "（コピー）" : ""}` : "";
  const [name, setName] = useState(draftName ?? initialName);
  const [note, setNote] = useState(recipe?.note ?? "");
  const [items, setItems] = useState(() => (recipe?.ingredients ?? []).map((item) => ({ ingredient: item, grams: String(item.grams) })));
  const addButton = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState("");
  const picker = useRef<IngredientPickerHandle>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const [foodName, setFoodName] = useState("");
  const [amount, setAmount] = useState("100");
  const [amountUnit, setAmountUnit] = useState<RecipeIngredient["unit"]>();
  const selectedFood = foods.find(item => item.name === foodName);
  const selectedUnit = selectedFood ? foodUnit(selectedFood) : amountUnit ?? "g";
  const changedUnit = amountUnit !== undefined && selectedUnit !== amountUnit;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const validIngredients = items.every((item) => positiveRecipeAmount(item.grams) !== null)
    ? items.map((item) => ({ ...item.ingredient, grams: Number(item.grams) })) : null;
  const preview = validIngredients && NUTRIENT_KEYS.every((key) => Number.isFinite(calcRecipeNutrition(validIngredients)[key])) ? validIngredients : null;

  const dirty = !!search || name !== initialName || note !== (recipe?.note ?? "") || !!foodName || amount !== "100"
    || items.length !== (recipe?.ingredients.length ?? 0)
    || items.some(({ ingredient, grams }, index) => ingredient !== recipe?.ingredients[index] || grams !== String(ingredient.grams));
  const guard = useDraftGuard(dirty, pending, onCancel);

  function addMaterial() {
    const grams = positiveRecipeAmount(changedUnit ? "" : amount);
    if (!selectedFood) return setErrors((prev) => ({ ...prev, add: "材料を選択してください" }));
    if (grams === null) return setErrors((prev) => ({ ...prev, add: "使用量は0より大きい数値で入力してください" }));
    const ingredient = ingredientFromFood(selectedFood, grams);
    if (!ingredient) return setErrors((prev) => ({ ...prev, add: "食品のカロリー・PFCが未設定です。食品情報を確認してください" }));
    const existing = items.find((item) => item.ingredient.name === foodName);
    if (existing && foodUnit(existing.ingredient) !== selectedUnit) {
      return setErrors(prev => ({ ...prev, add: `「${foodName}」の単位が異なります。保存済みの材料を外して選び直してください。` }));
    }
    const existingGrams = existing ? positiveRecipeAmount(existing.grams) : 0;
    if (existingGrams === null || !Number.isFinite(existingGrams + grams)) return setErrors((prev) => ({ ...prev, add: "既存材料の使用量を確認してください" }));
    setItems((prev) => existing
      ? prev.map((item) => item.ingredient.name === foodName ? { ingredient, grams: String(addDecimal(existingGrams, grams)) } : item)
      : [...prev, { ingredient, grams: String(grams) }]);
    setErrors({});
    setSaveError(null);
    setFoodName("");
    setAmount("100");
    setAmountUnit(undefined);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (search.trim()) { picker.current?.focus(); return; }
    if (foodName) {
      addButton.current?.focus();
      return;
    }
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = "料理名は必須です";
    if (items.length === 0) nextErrors.ingredients = "材料を1品以上追加してください";
    items.forEach((item, index) => {
      if (positiveRecipeAmount(item.grams) === null) nextErrors[`grams-${index}`] = "使用量は0より大きい数値で入力してください";
    });
    if (validIngredients && !preview) nextErrors.ingredients = "使用量が大きすぎます";
    setErrors(nextErrors);
    setSaveError(null);
    if (Object.keys(nextErrors).length || !preview) {
      const first = Object.keys(nextErrors)[0];
      if (first === "ingredients") picker.current?.focus();
      else document.getElementById(first === "name" ? "recipe-name" : "recipe-" + first)?.focus();
      return;
    }
    startTransition(async () => {
      try {
        const result = await saveRecipe({
          ...(recipe ? { [copy ? "sourceId" : "id"]: recipe.id, updatedAt: recipe.updated_at } : {}),
          name, note, ingredients: preview,
        });
        if (!result.ok) return setSaveError(result.error);
        onSaved(result.data);
      } catch {
        setSaveError("料理を保存できませんでした。入力内容を確認して再試行してください。");
      }
    });
  }

  return (
    <FoodsDialog wide title={recipe && !copy ? "料理を編集" : "料理を新規登録"} busy={pending}
      onClose={() => guard.request()} confirm={guard.dialog} footer={<>
        <div className="mr-auto w-full text-xs font-medium sm:w-auto" aria-live="polite">
          {items.length}品 ・ {preview ? <RecipeNutritionLabel ingredients={preview} /> : "計 — kcal"}
        </div>
        <button type="button" disabled={pending} onClick={() => guard.request()} className={cancelClass}>キャンセル</button>
        <button type="submit" disabled={pending} form="recipe-editor" className={saveClass}>{pending ? "保存中..." : "料理を保存"}</button>
      </>}>
    <form id="recipe-editor" onKeyDown={guard.onKeyDown} onSubmit={submit} noValidate>
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        <p className="text-xs text-slate-500 dark:text-slate-400">材料は1食分（1人前）の量を入力してください。</p>
        <div>
          <label htmlFor="recipe-name" className="mb-1 block text-sm">料理名</label>
          <input id="recipe-name" required value={name} onChange={(event) => setName(event.target.value)} className={inputClass} aria-invalid={!!errors.name} aria-describedby={errors.name ? "recipe-name-error" : undefined} />
          {errors.name && <p id="recipe-name-error" role="alert" className="text-xs text-rose-600">{errors.name}</p>}
        </div>
        <div className="space-y-2">
          {recipe && <p className="text-xs">分量だけの変更では保存済みの値を使います。選び直した材料は最新の栄養値になります。</p>}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
            <IngredientPicker label="追加する材料" foods={foods} selected={foodName}
              input={picker} amount={amountRef} query={search} onQuery={setSearch}
              onSelect={value => { setFoodName(value); setErrors({}); }} />
            <label className="text-xs">使用量 ({selectedUnit})
              <input ref={amountRef} type="number" inputMode="decimal" step="any" aria-describedby={errors.add ? "recipe-add-error" : undefined} value={changedUnit ? "" : amount}
                onChange={(event) => { setAmount(event.target.value); setAmountUnit(selectedUnit); }} className={inputClass} />
            </label>
            <button ref={addButton} type="button" onClick={addMaterial} className={`${buttonClass} min-h-11`}>材料を追加</button>
          </div>
          {(foodName || search) && (
            <div role="status" className="flex flex-wrap items-center justify-between text-xs text-amber-800 dark:text-amber-200">
              {changedUnit ? `単位が変わります。${selectedUnit}で使用量を入力し直してください。` : "未追加・合計に含まれません"}
              <button type="button" className="min-h-11 underline" onMouseDown={event => event.preventDefault()} onClick={() => {
                setFoodName("");
                setSearch("");
                setAmount("100");
                setAmountUnit(undefined);
                setErrors({});
                picker.current?.focusAfterCancel();
              }}>選択を取り消す</button>
            </div>
          )}
          <p className="text-sm">材料 {items.length}品</p>
          {errors.add && <p id="recipe-add-error" role="alert" className="text-xs text-rose-600">{errors.add}</p>}
          {errors.ingredients && <p id="recipe-material-error" role="alert" className="text-xs text-rose-600">{errors.ingredients}</p>}
          <ul className="space-y-2">
            {items.map((item, index) => (
              <li key={item.ingredient.name} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 break-words text-sm max-[370px]:basis-full">{item.ingredient.name}</span>
                  <label className="flex items-center gap-1 text-xs">
                    <span className="sr-only">{item.ingredient.name}の使用量</span>
                    <input type="number" inputMode="decimal" step="any" id={"recipe-grams-" + index} required aria-describedby={`recipe-unit-${index}` + (errors[`grams-${index}`] ? ` grams-error-${index}` : "")} value={item.grams} aria-label={`${item.ingredient.name}の使用量`} aria-invalid={!!errors[`grams-${index}`]}
                      onChange={(event) => setItems((prev) => prev.map((row, i) => i === index ? { ...row, grams: event.target.value } : row))}
                      className={`${inputClass} !w-24`} /><span id={"recipe-unit-" + index}>{foodUnit(item.ingredient)}</span>
                  </label>
                  <button type="button" aria-label={`${item.ingredient.name}を材料から外す`} onClick={() => { setItems((prev) => prev.filter((_, i) => i !== index)); setErrors({}); }} className={buttonClass}>外す</button>
                </div>
                {errors[`grams-${index}`] && <p id={"grams-error-" + index} role="alert" className="mt-1 text-xs text-rose-600">{errors[`grams-${index}`]}</p>}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <label htmlFor="recipe-note" className="mb-1 block text-sm">メモ（任意）</label>
          <textarea id="recipe-note" value={note} onChange={(event) => setNote(event.target.value)} className={inputClass} rows={2} />
        </div>
        {saveError && <p role="alert" className="text-sm text-rose-600">{saveError}</p>}
      </fieldset>
    </form>
    </FoodsDialog>
  );
}

export function RecipeTable({ initialRecipes, foods, unavailable = false }: { initialRecipes: Recipe[]; foods: FoodMaster[]; unavailable?: boolean }) {
  const { data: recipes = initialRecipes, error: fetchError, mutate } = useRecipeList(initialRecipes);
  const [editing, setEditing] = useState<{ recipe?: Recipe; draftName?: string; copy: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const catalog = useCatalog(recipes, "料理", recipe => calcRecipeNutrition(recipe.ingredients));

  function startNew(draftName = "") {
    setEditing({ copy: false, draftName });
    setError(null);
    catalog.dismiss();
  }

  function updateRecipe(recipe: Recipe) {
    void mutate((current) => [...(current ?? recipes).filter((item) => item.id !== recipe.id), recipe], { revalidate: false });
  }

  function archive(recipe: Recipe) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await setRecipeArchived(recipe.id, !recipe.is_archived, recipe.updated_at);
        if (!result.ok) return setError(result.error);
        updateRecipe(result.data);
        catalog.notify(recipe.name, recipe.is_archived ? "料理を再表示しました" : "料理を非表示にしました", recipe.is_archived ? undefined : result.data);
      } catch {
        setError("料理の表示設定を更新できませんでした。再試行してください。");
      }
    });
  }

  return (
    <section id="recipes" aria-labelledby="recipes-title" className="space-y-4 text-slate-700 dark:text-slate-200">
      <h2 id="recipes-title" className="sr-only">料理</h2>
      <RegisterButton name="料理" disabled={unavailable || pending || !!editing}
        onClick={() => startNew()} />
      {catalog.controls(unavailable || pending || editing ? undefined : startNew)}
      {(error || fetchError) && <div role="alert" className="text-sm text-rose-600">{error ?? "料理の最新情報を取得できませんでした。"}<button type="button" onClick={() => { setError(null); void mutate(); }} className="ml-2 underline">一覧を更新</button></div>}
      {catalog.notice(archive, pending)}
      {editing && <RecipeForm key={`${editing.recipe?.id ?? "new"}-${editing.copy}`} foods={foods} draftName={editing.draftName} recipe={editing.recipe} copy={editing.copy}
        onCancel={() => setEditing(null)} onSaved={(recipe) => { updateRecipe(recipe); setEditing(null); catalog.notify(recipe.name, "料理を保存しました"); }} />}
      <CatalogList kind="料理" catalog={catalog} disabled={pending || !!editing}
        values={recipe => calcRecipeNutrition(recipe.ingredients)}
        description={recipe => recipe.ingredients.length + "品"}
        empty={recipes.length === 0 ? "料理が登録されていません" : "該当する料理がありません"}
        detail={recipe => <>
          <ul className="space-y-2">{recipe.ingredients.map(item => <li key={item.name}>{item.name}：{item.grams}{foodUnit(item)}</li>)}</ul>
          {recipe.note && <p className="whitespace-pre-wrap">{recipe.note}</p>}
        </>}
        edit={unavailable ? undefined : recipe => { setEditing({ recipe, copy: false }); catalog.dismiss(); }}
        copy={unavailable ? undefined : recipe => { setEditing({ recipe, copy: true }); catalog.dismiss(); }}
        remove={archive} />
    </section>
  );
}
