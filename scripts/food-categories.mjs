import { preflight } from "./food-preflight.mjs";

const destinations = [
  ["調味料・ふりかけ", 6], ["ナッツ・種子", 3], ["豆類・大豆製品", 1], ["Vegetables", 1],
];

// Exact names are provided by the operator. Do not classify by keywords.
export function categoryPlan(owner, groups) {
  if (Object.keys(groups).length !== destinations.length) throw new Error("分類数を確認してください");
  const foods = destinations.flatMap(([category, count]) => {
    const names = groups[category];
    if (!Array.isArray(names) || names.length !== count) throw new Error("移動先の件数が一致しません");
    return names.map(name => ({ name, kind: "category", from: { category: "General" }, to: { category } }));
  });
  return { owner, foods, menus: [] };
}

// Generate a guarded statement for a private transaction. Never print this SQL to logs.
export function categoryUpdate(snapshot, plan, restore = false) {
  if (plan.foods.some(item => item.kind !== "category")) throw new Error("分類のみ指定できます");
  if (preflight(snapshot, plan).status === "applied") return "";
  const rows = plan.foods.map(({ name, from, to }) => ({
    name, owner: plan.owner, previous: restore ? to.category : from.category,
    next: restore ? from.category : to.category,
  }));
  const data = Buffer.from(JSON.stringify(rows)).toString("base64");
  return `DO $category$
    DECLARE changed integer;
    BEGIN
      UPDATE public.food_master AS f SET category = item.next
      FROM jsonb_to_recordset(convert_from(decode('${data}', 'base64'), 'UTF8')::jsonb)
        AS item(name text, owner uuid, previous text, next text)
      WHERE f.user_id = item.owner AND f.name = item.name AND f.category = item.previous;
      GET DIAGNOSTICS changed = ROW_COUNT;
      IF changed <> ${rows.length} THEN RAISE EXCEPTION 'category conflict'; END IF;
    END
  $category$;`;
}
