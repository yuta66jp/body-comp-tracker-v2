import { calcRecipeNutrition, ingredientFromFood, isRecipeIngredient, parseRecipe, positiveRecipeAmount, recipeCartKey, sameIngredientNutrition, storedIngredient } from "./recipes";
import { RECIPE_FOOD, RECIPE_INGREDIENT, TEST_RECIPE } from "@/test/recipeFixtures";
import type { Tables } from "@/lib/supabase/types";

describe("料理の栄養計算とスナップショット", () => {
  it("材料合計・食数適用後も料理の端数を保持する", () => {
    const items = [
      { ...RECIPE_INGREDIENT, grams: 0.4, calories: 100, protein: 100, fat: 100, carbs: 100 },
      { ...RECIPE_INGREDIENT, name: "other", grams: 0.4, calories: 100, protein: 100, fat: 100, carbs: 100 },
    ];
    expect(calcRecipeNutrition(items, 1)).toEqual({ calories: 0.8, protein: 0.8, fat: 0.8, carbs: 0.8 });
    expect(calcRecipeNutrition(items, 0.5)).toEqual({ calories: 0.4, protein: 0.4, fat: 0.4, carbs: 0.4 });
    expect(calcRecipeNutrition(items, 1.5)).toEqual({ calories: 1.2, protein: 1.2, fat: 1.2, carbs: 1.2 });
  });

  it("食品の後日の変更が選択済み材料に伝播しない", () => {
    const food = { ...RECIPE_FOOD };
    const ingredient = ingredientFromFood(food, 150)!;
    food.calories = 999;
    expect(ingredient).toEqual(RECIPE_INGREDIENT);
    expect(calcRecipeNutrition([ingredient], 1.5)).toEqual({ calories: 254.25, protein: 52.425, fat: 4.275, carbs: 0 });
  });

  it.each(["", " ", "0", "-1", "NaN", "Infinity", "1e999", "2g"])("不正な量 %s を拒否する", (value) => {
    expect(positiveRecipeAmount(value)).toBeNull();
  });
  it.each(["0.5", "1", "1.5", "0.001"])("正の小数 %s を許可する", (value) => {
    expect(positiveRecipeAmount(value)).toBe(Number(value));
  });

  it.each([null, {}, { ...RECIPE_INGREDIENT, grams: 0 }, { ...RECIPE_INGREDIENT, calories: null }, { ...RECIPE_INGREDIENT, fat: -1 }, { ...RECIPE_INGREDIENT, protein: NaN }])("不正な材料をゼロ扱いで取り込まない", (item) => {
    expect(isRecipeIngredient(item)).toBe(false);
  });
  it("欠損栄養値を持つ食品を材料として選べない", () => {
    expect(ingredientFromFood({ ...RECIPE_FOOD, calories: null }, 100)).toBeNull();
  });
  it("DBの不正・重複材料は料理全体をエラーにする", () => {
    expect(parseRecipe(TEST_RECIPE as unknown as Tables<"recipe_master">)).toEqual(TEST_RECIPE);
    for (const ingredients of [[], null, [RECIPE_INGREDIENT, RECIPE_INGREDIENT], [{ ...RECIPE_INGREDIENT, grams: 1e308 }]]) {
      expect(() => parseRecipe({ ...TEST_RECIPE, ingredients } as unknown as Tables<"recipe_master">)).toThrow();
    }
  });
  it("従来のgと新しいmLを混在して読み戻し、マスタ変更後も選択時点の情報だけを使う", () => {
    const food = { ...RECIPE_FOOD, name: "飲料A", unit: "mL" as "g" | "mL", calories: 47.5, protein: 3.6, fat: 1.45, carbs: 4.95 };
    const ingredient = ingredientFromFood(food, 300)!;
    food.unit = "g";
    food.calories = 500;
    const stored = [storedIngredient(RECIPE_INGREDIENT), storedIngredient(ingredient)];
    expect(stored[0]).toEqual(RECIPE_INGREDIENT);
    expect(stored[1]).toMatchObject({ amount: 300, unit: "mL", calories: 47.5 });
    expect(stored[1]).not.toHaveProperty("grams");
    const recipe = parseRecipe({ ...TEST_RECIPE, ingredients: stored });
    expect(recipe.ingredients).toEqual([RECIPE_INGREDIENT, ingredient]);
    expect(calcRecipeNutrition(recipe.ingredients, 0.5).calories).toBe(156);
    expect(sameIngredientNutrition(ingredient, { ...ingredient, unit: "g" })).toBe(false);
    expect(recipeCartKey(recipe)).not.toBe(recipeCartKey({ ...recipe, ingredients: [RECIPE_INGREDIENT, { ...ingredient, unit: "g" }] }));
  });

  it.each([{ amount: 5 }, { amount: 1, unit: null }, { amount: 1, unit: "ml" }, { amount: 0, unit: "mL" },
    { amount: "5", unit: "mL" }, { amount: 1, unit: "mL", grams: 10 }, { grams: 1, unit: "mL" }])(
    "矛盾や欠落を含むDB上の材料を取り込まない %j", fields => {
      const row = { ...TEST_RECIPE, ingredients: [{ name: "A", calories: 1, protein: 0, fat: 0, carbs: 0, ...fields }] };
      expect(() => parseRecipe(row as Tables<"recipe_master">)).toThrow();
    },
  );

  it("料理の同一内容と編集前後を識別する", () => {
    expect(recipeCartKey(TEST_RECIPE)).toBe(recipeCartKey({ ...TEST_RECIPE, updated_at: "later" }));
    const { grams, ...nutrition } = RECIPE_INGREDIENT;
    expect(recipeCartKey(TEST_RECIPE)).toBe(recipeCartKey({ ...TEST_RECIPE, ingredients: [{ grams, ...nutrition }] }));
    expect(recipeCartKey(TEST_RECIPE)).not.toBe(recipeCartKey({ ...TEST_RECIPE, name: "改訂版" }));
    expect(recipeCartKey(TEST_RECIPE)).not.toBe(recipeCartKey({ ...TEST_RECIPE, ingredients: [{ ...RECIPE_INGREDIENT, grams: 200 }] }));
  });
});
