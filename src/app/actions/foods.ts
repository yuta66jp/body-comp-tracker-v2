"use server";

import { createClient, requireCurrentUser } from "@/lib/supabase/server";
import { AUTH_REQUIRED_MESSAGE, isAuthRequiredError } from "@/lib/auth/actionErrors";
import { revalidateAfterFoodMutation } from "@/lib/cache/revalidate";
import type { Database, Json } from "@/lib/supabase/types";
import { MENU_AMOUNT_ERROR, validMenuAmounts } from "@/lib/schemas/menuAmount";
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

  const supabase = await createClient();
  const { error } = await supabase.from("food_master").insert({ ...payload, user_id: auth.userId });
  if (!error) revalidateAfterFoodMutation();
  return { error: error?.message ?? null };
}

/** 保存名はセットの参照キー。許可した栄養値とカテゴリだけを変更する。 */
export async function updateFood(name: string, payload: FoodMasterInsert): Promise<FoodActionResult> {
  const auth = await getCurrentUserIdForFoodAction();
  if (!auth.ok) return { error: auth.error, reason: auth.reason };

  const { calories, protein, fat, carbs, category } = payload;
  if (!name.trim() || name !== payload.name) return { error: "登録済みの食品名は変更できません。" };
  if (![calories, protein, fat, carbs].every(value => typeof value === "number" && Number.isFinite(value) && value >= 0)) {
    return { error: "栄養値には0以上の数値を入力してください。" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("food_master")
    .update({ calories, protein, fat, carbs, category: category?.trim() || null })
    .eq("user_id", auth.userId).eq("name", name).select("name").maybeSingle();
  if (error || !data) return { error: error?.message ?? "更新対象が見つかりません。一覧を更新してください。" };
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
  const names = [...new Set(recipe.map(item => item.name))];
  const { data, error } = await supabase.from("food_master").select("name").eq("user_id", userId).in("name", names);
  if (error) return "食品の確認に失敗しました。再試行してください。";
  if (names.some(name => !data?.some(row => row.name === name))) return "見つからない食品があります。材料を修正してください。";
  return null;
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
    recipe: payload.recipe as unknown as Json,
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
    .update({ name: payload.name, recipe: payload.recipe as unknown as Json })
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
