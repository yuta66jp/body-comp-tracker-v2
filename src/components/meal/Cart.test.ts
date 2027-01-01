import { convertFood } from "@/components/foods/foodConversion";
import { formatNutrient } from "@/lib/utils/nutritionPrecision";
import { resolveMenu } from "./resolveMenu";
import { addRecipeToCart, calcCartTotals, prepareCartTotals, isValidRecipeCartItem, normalizeGrams, sortCartItemsByCalories } from "./Cart";
import type { CartItem } from "./Cart";
import type { FoodMaster } from "@/lib/supabase/types";
import { TEST_RECIPE, RECIPE_FOOD, RECIPE_INGREDIENT } from "@/test/recipeFixtures";

function regularItem(name: string, calories: number, grams: number): CartItem {
  return {
    kind: "regular",
    food: { name, calories, protein: 0, fat: 0, carbs: 0 } as FoodMaster,
    grams,
  };
}

describe("normalizeGrams", () => {
  // ── 空文字 / 不正入力 → fallback に戻す ───────────────────────────────────

  it("空文字は fallback を返す", () => {
    expect(normalizeGrams("", 100)).toBe(100);
  });

  it("空白のみも fallback を返す", () => {
    expect(normalizeGrams("  ", 100)).toBe(100);
  });

  it("アルファベット文字列は fallback を返す", () => {
    expect(normalizeGrams("abc", 100)).toBe(100);
  });

  it("NaN になる文字列 (--5) は fallback を返す", () => {
    expect(normalizeGrams("--5", 100)).toBe(100);
  });

  it("Infinity 文字列は fallback を返す", () => {
    expect(normalizeGrams("Infinity", 100)).toBe(100);
  });

  // ── 有効な数値 ────────────────────────────────────────────────────────────

  it("正の整数はそのまま返す", () => {
    expect(normalizeGrams("250", 100)).toBe(250);
  });

  it("0 はそのまま返す（カートに残したまま 0g にできる）", () => {
    expect(normalizeGrams("0", 100)).toBe(0);
  });

  it("小数はそのまま返す（小数入力を許容）", () => {
    expect(normalizeGrams("150.5", 100)).toBe(150.5);
  });

  // ── 負数 → 0 にクランプ ──────────────────────────────────────────────────

  it("負数は 0 にクランプする", () => {
    expect(normalizeGrams("-5", 100)).toBe(0);
  });

  it("-0 は 0 を返す", () => {
    expect(normalizeGrams("-0", 100)).toBe(0);
  });

  // ── fallback が 0 のとき ──────────────────────────────────────────────────

  it("fallback が 0 で空文字を渡すと 0 を返す", () => {
    expect(normalizeGrams("", 0)).toBe(0);
  });

  it("fallback が 0 で不正文字列を渡すと 0 を返す", () => {
    expect(normalizeGrams("xyz", 0)).toBe(0);
  });

  // ── 全消し → 再入力のシナリオ ────────────────────────────────────────────

  it("100 から全消しして 250 と打った場合: normalizeGrams('250', 100) === 250", () => {
    // 全消し中は editingGrams に '' が保持される（テスト対象外: UI state）
    // blur 時点では新しい値 '250' が渡る
    expect(normalizeGrams("250", 100)).toBe(250);
  });

  it("全消し後に未入力のまま blur した場合は元の値に戻る", () => {
    expect(normalizeGrams("", 100)).toBe(100);
  });
});

describe("sortCartItemsByCalories", () => {
  it("数量・量を反映した合計カロリーの降順で並べる", () => {
    const items: CartItem[] = [
      regularItem("低カロリー食品", 100, 100),
      regularItem("高カロリー食品", 200, 250),
      { kind: "temp", food: { tempId: "temp-1", name: "一時食品", grams: 200, calories: 400, protein: 0, fat: 0, carbs: 0 } },
      regularItem("中カロリー食品", 150, 200),
    ];

    expect(sortCartItemsByCalories(items).map((item) => item.kind === "recipe" ? item.recipe.name : item.food.name)).toEqual([
      "高カロリー食品",
      "一時食品",
      "中カロリー食品",
      "低カロリー食品",
    ]);
    expect(items.map((item) => item.kind === "recipe" ? item.recipe.name : item.food.name)).toEqual([
      "低カロリー食品",
      "高カロリー食品",
      "一時食品",
      "中カロリー食品",
    ]);
  });

  it("量の変更後の合計カロリーに応じて並び順を更新する", () => {
    const before = [
      regularItem("食品A", 200, 100),
      regularItem("食品B", 150, 100),
    ];
    const after = [
      regularItem("食品A", 200, 50),
      regularItem("食品B", 150, 100),
    ];

    expect(sortCartItemsByCalories(before).map((item) => item.kind === "recipe" ? item.recipe.name : item.food.name)).toEqual(["食品A", "食品B"]);
    expect(sortCartItemsByCalories(after).map((item) => item.kind === "recipe" ? item.recipe.name : item.food.name)).toEqual(["食品B", "食品A"]);
  });

  it("合計カロリーが同じ商品は元のカート順を維持する", () => {
    const items = [
      regularItem("先に追加した食品", 200, 100),
      { kind: "temp" as const, food: { tempId: "temp-1", name: "次に追加した食品", grams: 100, calories: 200, protein: 0, fat: 0, carbs: 0 } },
      regularItem("低カロリー食品", 100, 100),
    ];

    expect(sortCartItemsByCalories(items).map((item) => item.kind === "recipe" ? item.recipe.name : item.food.name)).toEqual([
      "先に追加した食品",
      "次に追加した食品",
      "低カロリー食品",
    ]);
  });
});

describe("料理を含むカート", () => {
  it("料理1.5食と材料の単品・一時食品をそれぞれ合算する", () => {
    const items: CartItem[] = [
      { kind: "recipe", recipe: TEST_RECIPE, servings: 1.5 },
      { kind: "regular", food: RECIPE_FOOD, grams: 100 },
      { kind: "temp", food: { tempId: "temp", name: "一時", grams: 0, calories: 50, protein: 1, fat: 2, carbs: 3 } },
    ];
    expect(calcCartTotals(items)).toEqual({ calories: 417.25, protein: 76.725, fat: 8.175, carbs: 3 });
    expect(sortCartItemsByCalories(items)).toEqual(items);
  });
  it("材料の単位だけが異なる料理は同じカートに別の行で保持する", () => {
    const first = addRecipeToCart([], TEST_RECIPE);
    const changed = { ...TEST_RECIPE, ingredients: [{ ...RECIPE_INGREDIENT, unit: "mL" as const }] };
    const second = addRecipeToCart(first, changed);
    expect(second).toHaveLength(2);
    expect(second[0]).toEqual(first[0]);
    expect(second[1]).toMatchObject({ servings: 1, recipe: changed });
  });
  it("同一内容だけ食数を加算し、編集前後の内容は別行に保持する", () => {
    const first = addRecipeToCart([], TEST_RECIPE);
    const second = addRecipeToCart(first, { ...TEST_RECIPE, updated_at: "later" });
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ servings: 2 });
    expect(first[0]).toMatchObject({ servings: 1 });
    const edited = { ...TEST_RECIPE, ingredients: [{ ...RECIPE_INGREDIENT, grams: 300 }] };
    const third = addRecipeToCart(second, edited);
    expect(third).toHaveLength(2);
    expect(third[0]).toEqual(second[0]);
  });
  it.each(["", "0", "-1", "1e308"])("不正な食数入力中は保存対象にできない (%s)", (raw) => {
    expect(isValidRecipeCartItem({ kind: "recipe", recipe: TEST_RECIPE, servings: 1, servingsInput: raw })).toBe(false);
  });
});

describe("栄養量は未丸めで合算する", () => {
  const foods = ["A", "B"].map(name => ({ ...RECIPE_FOOD, name, calories: 10.4, protein: 0.4, fat: 0.05, carbs: 0 }));
  const regular: CartItem[] = foods.map(food => ({ kind: "regular", food, grams: 100 }));
  const recipe = { ...TEST_RECIPE, ingredients: foods.map(food => ({ ...food, grams: 100 })) };

  it("単品・セット・料理・入力済みの一時食品が同じ合計になる", () => {
    const set = resolveMenu(foods.map(f => ({ name: f.name, amount: 100 })), new Map(foods.map(f => [f.name, f])));
    const expected = { calories: 20.8, protein: 0.8, fat: 0.1, carbs: 0 };
    const temp: CartItem[] = foods.map(f => ({ kind: "temp", food: { ...f, grams: 33, tempId: f.name } }));
    const dish: CartItem = { kind: "recipe", recipe, servings: 1 };
    expect(set.totals).toEqual(expected);
    for (const cart of [regular, set.items, [dish], temp]) {
      expect(prepareCartTotals(cart)).toEqual({ totals: expected, tooSmall: false, invalid: false });
    }
    expect(calcCartTotals([{ ...dish, servings: 0.5 }])).toEqual({ calories: 10.4, protein: 0.4, fat: 0.05, carbs: 0 });
  });

  it("100単位あたりに換算した飲料と食品を同じカートで集計できる", () => {
    const drink = { ...RECIPE_FOOD, name: "飲料", unit: "mL", calories: 47.5, protein: 3.6, fat: 1.45, carbs: 4.95 } as const;
    const serving: CartItem = { kind: "regular", food: drink, grams: 300 };
    expect(calcCartTotals([serving])).toEqual({ calories: 142.5, protein: 10.8, fat: 4.35, carbs: 14.85 });
    expect(calcCartTotals([...regular, serving])).toEqual({ calories: 163.3, protein: 11.6, fat: 4.45, carbs: 14.85 });
  });

  it("小数第7位の境界を合算後に1回だけ丸め、順序や分割に依存しない", () => {
    const a = regularItem("A", 0.000025, 1);
    const b = regularItem("B", 0.000025, 1);
    const c = regularItem("C", 12.5, 100);
    expect(prepareCartTotals([a]).tooSmall).toBe(true);
    expect(prepareCartTotals([a, b]).totals.calories).toBe(0.000001);
    expect(calcCartTotals([c, a, b]).calories).toBe(12.5000005);
    expect(prepareCartTotals([a, c, b]).totals.calories).toBe(12.500001);
    expect(prepareCartTotals([b, a, c])).toEqual(prepareCartTotals([a, c, b]));
  });
});

it("100mL換算が循環小数でも、半量の明細・セット・料理と保存後の表示を一致させる", () => {
  const values = convertFood({ calories: "55", protein: "0", fat: "0", carbs: "0" }, "300", "mL").values!;
  const food = { ...RECIPE_FOOD, ...values, unit: "mL" as const };
  const item: CartItem = { kind: "regular", food, grams: 150 };
  const recipe = { ...TEST_RECIPE, ingredients: [{ ...food, grams: 300 }] };
  const set = resolveMenu([{ name: food.name, amount: 150, unit: "mL" }], new Map([[food.name, food]]));
  expect(formatNutrient(set.totals?.calories, 0)).toBe("28");
  for (const row of [item, { kind: "recipe", recipe, servings: 0.5 }] as const) {
    const raw = calcCartTotals([row]).calories;
    expect(raw).toBeLessThan(27.5);
    expect(formatNutrient(raw, 0)).toBe("28");
    expect(prepareCartTotals([row]).totals.calories).toBe(27.5);
  }
  expect(formatNutrient(27.49999999999999, 0)).toBe("27");
  expect(formatNutrient(0.04999999999999, 1)).toBe("<0.1");
});
