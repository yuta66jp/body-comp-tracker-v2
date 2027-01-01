import { isDeepStrictEqual as same } from "node:util";
import { preflight } from "./food-preflight.mjs";
import { categoryUpdate } from "./food-categories.mjs";

// Private input contains complete, owner-scoped before images. Never log generated SQL.
function records(rows) {
  return "jsonb_to_recordset(convert_from(decode('" +
    Buffer.from(JSON.stringify(rows)).toString("base64") + "', 'base64'), 'UTF8')::jsonb)";
}

function changedRows(before, after, owner, names) {
  const rows = (data, name) => data.find(row => row.user_id === owner && row.name === name);
  return names.map(name => ({ old_row: rows(before, name), new_row: rows(after, name) }));
}

export function releaseSQL(snapshot, plan, { restore = false, commit = false } = {}) {
  const { owner, foods, menus } = plan;
  const { expected, counts, status } = preflight(snapshot, plan);
  if (!same(counts, { nutrition: 7, category: 11, volume: 1, menus: 2 })) throw new Error("対象件数の不一致");
  if (status === "applied") return "";
  const numberKeys = ["calories", "protein", "fat", "carbs"];
  for (const { kind, to } of foods) {
    if (kind === "category" || (kind === "volume" && Object.keys(to).length === 1)) continue;
    if (!numberKeys.every(key => Number.isFinite(to[key]) && to[key] >= 0)) throw new Error("栄養値が不正です");
    const src = to.nutrition_source;
    if (!src?.checkedAt || !src.url || !src.name) throw new Error("出典情報が不足しています");
    if (kind === "nutrition") {
      if (src.kind !== "mext" || !/^\d{5}$/.test(src.foodNumber) || !src.edition || !src.note) {
        throw new Error("成分表の番号・版・状態を確認してください");
      }
    } else if (src.kind !== "manufacturer" || src.label?.amount !== 200 || src.label.unit !== "mL"
      || !numberKeys.every(key => src.label[key] === to[key] * 2)) {
      throw new Error("容量表示の換算を確認してください");
    }
  }
  const categories = foods.filter(row => row.kind === "category");
  const values = foods.filter(row => row.kind !== "category");
  const [from, to] = restore ? [expected, snapshot] : [snapshot, expected];
  const changedFoods = changedRows(from.food_master, to.food_master, owner, values.map(row => row.name));
  const changedMenus = changedRows(from.menu_master, to.menu_master, owner, menus.map(row => row.name));
  const volumes = values.find(row => row.kind === "volume");
  if (menus.some(row => row.amount !== 300 || row.food !== volumes.name)) throw new Error("計量単位の対象不一致");

  const allFoods = changedRows(from.food_master, to.food_master, owner, foods.map(row => row.name));
  return `BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
LOCK TABLE public.food_master, public.menu_master IN SHARE ROW EXCLUSIVE MODE;
DO $check$
BEGIN
  IF (SELECT count(*) FROM public.food_master f
      JOIN ${records(allFoods)} AS v(old_row jsonb) ON to_jsonb(f) = v.old_row) <> 19
  THEN RAISE EXCEPTION 'food precondition'; END IF;
END
$check$;
${categoryUpdate(snapshot, { owner, foods: categories, menus: [] }, restore)}
DO $release$
DECLARE changed integer;
BEGIN
  UPDATE public.food_master f SET
    calories = (v.new_row->>'calories')::numeric,
    protein = (v.new_row->>'protein')::numeric,
    fat = (v.new_row->>'fat')::numeric,
    carbs = (v.new_row->>'carbs')::numeric,
    unit = v.new_row->>'unit',
    nutrition_source = nullif(v.new_row->'nutrition_source', 'null'::jsonb)
  FROM ${records(changedFoods)} AS v(old_row jsonb, new_row jsonb)
  WHERE f.user_id = (v.old_row->>'user_id')::uuid
    AND f.name = v.old_row->>'name' AND to_jsonb(f) = v.old_row;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 8 THEN RAISE EXCEPTION 'food conflict'; END IF;

  UPDATE public.menu_master m SET recipe = v.new_row->'recipe'
  FROM ${records(changedMenus)} AS v(old_row jsonb, new_row jsonb)
  WHERE m.user_id = (v.old_row->>'user_id')::uuid
    AND m.name = v.old_row->>'name' AND to_jsonb(m) = v.old_row;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 2 THEN RAISE EXCEPTION 'menu conflict'; END IF;

  IF (SELECT count(*) FROM public.food_master f
      JOIN ${records(allFoods)} AS v(new_row jsonb) ON to_jsonb(f) = v.new_row) <> 19
    OR (SELECT count(*) FROM public.menu_master m
      JOIN ${records(changedMenus)} AS v(new_row jsonb) ON to_jsonb(m) = v.new_row) <> 2
  THEN RAISE EXCEPTION 'release verification'; END IF;

  IF EXISTS (
    SELECT FROM public.menu_master m
    CROSS JOIN LATERAL jsonb_array_elements(m.recipe) item
    JOIN public.food_master f ON f.user_id = m.user_id AND f.name = item->>'name'
    WHERE m.user_id = (SELECT (v.new_row->>'user_id')::uuid FROM ${records(changedMenus.slice(0, 1))} v(new_row jsonb))
      AND f.unit <> coalesce(item->>'unit','g')
  ) THEN RAISE EXCEPTION 'unit conflict'; END IF;
END
$release$;
${commit ? "COMMIT" : "ROLLBACK"};`;
}
