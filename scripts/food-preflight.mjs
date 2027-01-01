import { readFileSync } from "node:fs";
import { isDeepStrictEqual as same } from "node:util";
import { pathToFileURL } from "node:url";

const nutrients = ["calories", "protein", "fat", "carbs"];
const columns = {
  nutrition: [...nutrients, "nutrition_source"],
  category: ["category"],
  volume: [...nutrients, "unit", "nutrition_source"],
};

function check(condition) {
  if (!condition) throw new Error("要確認");
}

function unique(rows, key) {
  const index = new Map();
  for (const row of rows) {
    check(row[key] && !index.has(row[key]));
    index.set(row[key], row);
  }
  return index;
}

// The snapshots stay private. Callers may publish only the aggregate counts.
export function preflight(snapshot, plan) {
  const { owner, foods, menus } = plan;
  check(typeof owner === "string" && owner.trim() && foods.length > 0);
  const expected = structuredClone(snapshot);
  const mine = (table) => expected[table].filter(row => row.user_id === owner);
  const master = unique(mine("food_master"), "name");
  const sets = unique(mine("menu_master"), "name");
  unique(mine("recipe_master"), "name");
  unique(mine("daily_logs"), "log_date");
  const changes = unique(foods, "name");
  const targets = unique(menus, "name");
  const counts = { nutrition: 0, category: 0, volume: 0, menus: 0 };
  const states = new Set();
  for (const { name, kind, from, to } of foods) {
    const food = master.get(name);
    const keys = Object.keys(to);
    check(food && Object.hasOwn(columns, kind) && keys.length && same(keys.sort(), Object.keys(from).sort()));
    check(keys.every(k => columns[kind].includes(k) && Object.hasOwn(food, k)));
    check(!same(from, to));
    if (kind === "volume") check(from.unit === "g" && to.unit === "mL");
    const actual = Object.fromEntries(keys.map(k => [k, food[k]]));
    check(same(actual, from) || same(actual, to));
    states.add(same(actual, from) ? "pending" : "applied");
    Object.assign(food, to);
    counts[kind]++;
  }
  for (const [name, menu] of sets) {
    check(Array.isArray(menu.recipe) && menu.recipe.length);
    for (const item of menu.recipe) {
      const food = master.get(item.name);
      check(food && Number.isFinite(item.amount) && item.amount > 0);
      if (changes.get(item.name)?.kind === "volume") {
        const target = targets.get(name);
        check(target?.food === item.name && target.amount === item.amount);
        check(item.unit === undefined || ["g", "mL"].includes(item.unit));
        states.add(item.unit === "mL" ? "applied" : "pending");
        item.unit = "mL";
        targets.delete(name);
        counts.menus++;
      }
      check((food.unit ?? "g") === (item.unit ?? "g"));
    }
  }
  check(!targets.size && states.size === 1);
  return { status: [...states][0], counts, expected };
}

export function verifySnapshot(expected, actual) {
  for (const table of ["food_master", "menu_master", "recipe_master", "daily_logs"]) {
    const key = table === "daily_logs" ? "log_date" : "name";
    const index = rows => unique(rows.map(row => ({ ...row, key: JSON.stringify([row.user_id, row[key]]) })), "key");
    check(same(index(expected[table]), index(actual[table])));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [source, plan, after] = process.argv.slice(2);
    const read = file => JSON.parse(readFileSync(file, "utf8"));
    const { status, counts, expected } = preflight(read(source), read(plan));
    if (after) verifySnapshot(expected, read(after));
    console.log(JSON.stringify({ status: after ? "verified" : status, counts }));
  } catch {
    console.error("要確認：入力・対象・参照または想定差分に不一致があります。");
    process.exitCode = 1;
  }
}
