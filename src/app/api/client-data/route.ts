import { NextRequest, NextResponse } from "next/server";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { readLatestPredictions } from "@/lib/queries/dailyLogs";
import { fetchAllPages } from "@/lib/queries/fetchAllPages";
import { isValidDateParam } from "@/lib/utils/date";
import { fetchRecipes } from "@/lib/queries/recipes";

const RESOURCES = [
  "daily_logs",
  "food_master",
  "menu_master",
  "recipe_master",
  "predictions",
  "daily_log_dates",
] as const;

type ClientDataResource = (typeof RESOURCES)[number];

function isResource(value: string): value is ClientDataResource {
  return (RESOURCES as readonly string[]).includes(value);
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const resource = request.nextUrl.searchParams.get("resource") ?? "";
  if (!isResource(resource)) {
    return NextResponse.json({ error: "Invalid resource" }, { status: 400 });
  }

  // 単位未対応のタブでmLをgとして扱わない。旧データだけなら従来の取得を許可する。
  const legacy = request.nextUrl.searchParams.get("units") !== "1";
  const reload = () => NextResponse.json({ error: "単位に対応した画面を再読み込みしてください。" }, { status: 409 });

  if (resource === "recipe_master") {
    const result = await fetchRecipes();
    if (legacy && result.kind === "ok" && result.data.some(row => row.ingredients.some(item => item.unit === "mL"))) return reload();
    return result.kind === "ok"
      ? NextResponse.json({ data: result.data })
      : NextResponse.json({ error: result.message }, { status: 500 });
  }

  const supabase = await createClient();

  if (resource === "daily_logs") {
    const date = request.nextUrl.searchParams.get("date") ?? "";
    if (date) {
      if (!isValidDateParam(date)) {
        return NextResponse.json({ error: "Invalid date" }, { status: 400 });
      }
      const { data, error } = await supabase
        .from("daily_logs")
        .select("*")
        .eq("log_date", date)
        .limit(1);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ data: data?.[0] ?? null });
    }

    const { data, error } = await supabase
      .from("daily_logs")
      .select("*")
      .order("log_date", { ascending: false })
      .limit(200);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ data: data ?? [] });
  }

  if (resource === "food_master") {
    const { data, error } = await supabase
      .from("food_master")
      .select("*")
      .order("name", { ascending: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (legacy && data?.some(food => food.unit === "mL")) return reload();
    return NextResponse.json({ data: data ?? [] });
  }

  if (resource === "menu_master") {
    const { data, error } = await supabase
      .from("menu_master")
      .select("name, recipe")
      .order("name", { ascending: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (legacy && data?.some(row => Array.isArray(row.recipe) && row.recipe.some(item =>
      item && typeof item === "object" && "unit" in item && item.unit === "mL"
    ))) return reload();
    return NextResponse.json({ data: data ?? [] });
  }

  if (resource === "predictions") {
    const { data, error } = await readLatestPredictions(supabase);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ data: data ?? [] });
  }

  const start = request.nextUrl.searchParams.get("start") ?? "";
  const end = request.nextUrl.searchParams.get("end") ?? "";
  if (!isValidDateParam(start) || !isValidDateParam(end)) {
    return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
  }

  const { data, error } = await fetchAllPages((from, to) =>
    supabase
      .from("daily_logs")
      .select("log_date,nutrition_status", { count: "exact" })
      .gte("log_date", start)
      .lte("log_date", end)
      .order("log_date", { ascending: true })
      .range(from, to)
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data: data ?? [] });
}
