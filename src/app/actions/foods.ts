"use server";

import { createClient, requireCurrentUser } from "@/lib/supabase/server";
import { AUTH_REQUIRED_MESSAGE, isAuthRequiredError } from "@/lib/auth/actionErrors";
import { foodInputError, foodUnit } from "@/lib/foodNutrition";
import { revalidateAfterFoodMutation } from "@/lib/cache/revalidate";
import type { Database, Json } from "@/lib/supabase/types";
import { MENU_AMOUNT_ERROR, menuUnit, validMenuAmounts } from "@/lib/schemas/menuAmount";
import { VOLUME_ENABLED } from "@/lib/foodNutrition";
import type { RecipeItem } from "@/lib/supabase/types";

type FoodMasterInsert = Database["public"]["Tables"]["food_master"]["Insert"];

export type FoodActionResult = { error: string | null; reason?: "auth_required" };

async function getCurrentUserIdForFoodAction(): Promise<
  | { ok: true; userId: string }
  | { ok: false; error: string; reason: "auth_required" }
> {
  try {
    const user = await requireCurrentUser();
    return { ok: true, userId: user.id };
  } catch (error) {
    if (isAuthRequiredError(error)) {
      return { ok: false, error: AUTH_REQUIRED_MESSAGE, reason: "auth_required" };
    }
    throw error;
  }
}

/** food_master への insert */
export async function insertFood(payload: FoodMasterInsert): Promise<FoodActionResult> {
  const auth = await getCurrentUserIdForFoodAction();
  if (!auth.ok) return { error: auth.error, reason: auth.reason };

  const invalid = foodInputError(payload);
  if (invalid) return { error: invalid };
  const { name, category, calories, protein, fat, carbs, unit, nutrition_source } = payload;
  const supabase = await createClient();
  const { error } = await supabase.from("food_master").insert({
    name, category, calories, protein, fat, carbs, unit, nutrition_source, user_id: auth.userId,
  });
  if (!error) revalidateAfterFoodMutation();
  return { error: error?.message ?? null };
}

/** 保存名はセットの参照キー。既存単位の付け替えは行わない。 */
export async function updateFood(name: string, payload: FoodMasterInsert, original?: FoodMasterInsert): Promise<FoodActionResult> {
  const auth = await getCurrentUserIdForFoodAction();
  if (!auth.ok) return { error: auth.error, reason: auth.reason };

  const { calories, protein, fat, carbs, category } = payload;
  if (!name.trim() || name !== payload.name) return { error: "登録済みの食品名は変更できません。" };
  const invalid = foodInputError(payload);
  if (invalid) return { error: invalid };
  const source = payload.nutrition_source;
  const changes = {
    calories, protein, fat, carbs,
    ...(category !== undefined ? { category: category?.trim() || null } : {}),
    ...(source !== undefined ? { nutrition_source: source } : {}),
  };
  const supabase = await createClient();
  let query = supabase.from("food_master").update(changes)
    .eq("user_id", auth.userId).eq("name", name).eq("unit", foodUnit(payload));
  if (original) {
    for (const key of ["calories", "protein", "fat", "carbs", "category"] as const) {
      const old = original[key];
      query = old == null ? query.is(key, null) : query.eq(key, old);
    }
    query = original.nutrition_source == null
      ? query.is("nutrition_source", null)
      : query.filter("nutrition_source", "eq", JSON.stringify(original.nutrition_source));
  } else if (source === undefined) {
    // 旧画面で出典に紐付く栄養値だけが変更されるのを防ぐ。
    query = query.is("nutrition_source", null);
  }
  const { data, error } = await query.select("name").maybeSingle();
  if (error || !data) return { error: error?.message ?? "更新対象が変更されています。一覧を更新して確認してください。" };
  revalidateAfterFoodMutation();
  return { error: null };
}

/** food_master からの delete（name が PK） */
export async function deleteFood(name: string): Promise<FoodActionResult> {
  const auth = await getCurrentUserIdForFoodAction();
  if (!auth.ok) return { error: auth.error, reason: auth.reason };

  const supabase = await createClient();
  // JSONB 配列を Postgres の配列リテラルとして送らないよう文字列化する。
  const refs = await supabase.from("menu_master").select("name")
    .eq("user_id", auth.userId).contains("recipe", JSON.stringify([{ name }])).limit(1);
  if (refs.error || !refs.data) return { error: "使用中のセットを確認できませんでした。再試行してください。" };
  if (refs.data[0]) return { error: "セット「" + refs.data[0].name + "」で使用中です。一覧を更新して確認してください。" };

  const { data, error } = await supabase.from("food_master").delete()
    .eq("user_id", auth.userId).eq("name", name).select("name").maybeSingle();
  if (error || !data) return { error: error?.message ?? "削除対象が見つかりません。一覧を更新してください。" };
  revalidateAfterFoodMutation();
  return { error: null };
}

async function checkMenuFoods(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, recipe: RecipeItem[]) {
  if (!recipe.length) return "1品以上追加してください";
  if (!VOLUME_ENABLED && recipe.some(item => item.unit === "mL")) return "mLでの保存は現在利用できません。";
  const names = [...new Set(recipe.map(item => item.name))];
  const { data, error } = await supabase.from("food_master").select("*").eq("user_id", userId).in("name", names);
  if (error) return "食品の確認に失敗しました。再試行してください。";
  for (const item of recipe) {
    const food = data?.find(row => row.name === item.name);
    if (!food) return `「${item.name}」が見つかりません。材料を修正してください。`;
    if (menuUnit(food) !== menuUnit(item)) return `「${item.name}」の単位が異なります。再読込して材料を選び直してください。`;
  }
  return null;
}

function storedMenu(recipe: RecipeItem[]): Json {
  return recipe.map(({ name, amount, unit }) => ({ name, amount, unit: unit ?? "g" }));
}

/** menu_master への insert（新規作成） */
export async function insertMenu(payload: {
  name: string;
  recipe: RecipeItem[];
}): Promise<FoodActionResult> {
  const auth = await getCurrentUserIdForFoodAction();
  if (!auth.ok) return { error: auth.error, reason: auth.reason };
  if (!validMenuAmounts(payload.recipe)) return { error: MENU_AMOUNT_ERROR };

  const supabase = await createClient();
  const issue = await checkMenuFoods(supabase, auth.userId, payload.recipe);
  if (issue) return { error: issue };
  const { error } = await supabase.from("menu_master").insert({
    user_id: auth.userId,
    name: payload.name,
    recipe: storedMenu(payload.recipe),
  });
  if (!error) revalidateAfterFoodMutation();
  return { error: error?.message ?? null };
}

/** menu_master の update（originalName で対象行を特定） */
export async function updateMenu(
  originalName: string,
  payload: { name: string; recipe: RecipeItem[] }
): Promise<FoodActionResult> {
  const auth = await getCurrentUserIdForFoodAction();
  if (!auth.ok) return { error: auth.error, reason: auth.reason };
  if (!validMenuAmounts(payload.recipe)) return { error: MENU_AMOUNT_ERROR };

  const supabase = await createClient();
  const issue = await checkMenuFoods(supabase, auth.userId, payload.recipe);
  if (issue) return { error: issue };
  const { data, error } = await supabase
    .from("menu_master")
    .update({ name: payload.name, recipe: storedMenu(payload.recipe) })
    .eq("user_id", auth.userId)
    .eq("name", originalName).select("name").maybeSingle();
  if (error || !data) return { error: error?.message ?? "変更対象のセットが見つかりません。" };
  revalidateAfterFoodMutation();
  return { error: null };
}

/** menu_master からの delete（name が PK） */
export async function deleteMenu(name: string): Promise<FoodActionResult> {
  const auth = await getCurrentUserIdForFoodAction();
  if (!auth.ok) return { error: auth.error, reason: auth.reason };

  const supabase = await createClient();
  const { data, error } = await supabase.from("menu_master").delete()
    .eq("user_id", auth.userId).eq("name", name).select("name").maybeSingle();
  if (error || !data) return { error: error?.message ?? "削除対象のセットが見つかりません。" };
  revalidateAfterFoodMutation();
  return { error: null };
}
