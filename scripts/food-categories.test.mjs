import { test } from "node:test";
import assert from "node:assert/strict";
import { categoryPlan, categoryUpdate } from "./food-categories.mjs";
import { preflight } from "./food-preflight.mjs";

const groups = {
  "調味料・ふりかけ": ["a","b","c","d","e","f"], "ナッツ・種子": ["g","h","i"],
  "豆類・大豆製品": ["j"], Vegetables: ["k"],
};
const plan = categoryPlan("a", groups);
const snapshot = {
  food_master: [..."abcdefghijkl"].map(name => ({ name, user_id: "a", category: "General", fat: 1 })),
  recipe_master: [], menu_master: [], daily_logs: [],
};

test("only the specified categories change and the same plan is idempotent", () => {
  const { expected } = preflight(snapshot, plan);
  assert.deepEqual(expected.food_master.map(f => f.category), [
    ...Array(6).fill("調味料・ふりかけ"), ...Array(3).fill("ナッツ・種子"), "豆類・大豆製品", "Vegetables", "General",
  ]);
  assert.ok(expected.food_master.every(f => f.fat === 1));
  assert.match(categoryUpdate(snapshot, plan), /changed <> 11/);
  assert.equal(categoryUpdate(expected, plan), "");
});

test("incomplete mappings, duplicate names and stale categories stop before SQL", () => {
  assert.throws(() => categoryPlan("a", { ...groups, Vegetables: [] }));
  assert.throws(() => categoryUpdate(snapshot, categoryPlan("a", { ...groups, Vegetables: ["a"] })));
  const stale = structuredClone(snapshot);
  stale.food_master[0].category = "custom";
  assert.throws(() => categoryUpdate(stale, plan));
});
