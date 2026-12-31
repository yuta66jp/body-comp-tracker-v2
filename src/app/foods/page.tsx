import { FoodsWorkspace } from "@/components/foods/FoodsWorkspace";
import { fetchRecipes } from "@/lib/queries/recipes";
import { fetchFoods, fetchMenus } from "@/lib/queries/foods";

export const revalidate = 0;

export default async function FoodsPage() {
  const failed = () => ({ kind: "error" as const, message: "一覧を取得できませんでした" });
  const [foods, menus, recipes] = await Promise.all([
    fetchFoods().catch(failed), fetchMenus().catch(failed), fetchRecipes().catch(failed),
  ]);
  return <FoodsWorkspace foods={foods} menus={menus} recipes={recipes} />;
}
