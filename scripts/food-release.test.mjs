import test from "node:test";
import assert from "node:assert/strict";
import { categoryPlan } from "./food-categories.mjs";
import { preflight } from "./food-preflight.mjs";
import { releaseSQL } from "./food-release.mjs";

function fixture() {
  const owner = "12960000-0000-0000-0000-000000000011";
  const groups = {
    "調味料・ふりかけ": ["A","B","C","D","E","F"],
    "ナッツ・種子": ["G","H","I"], "豆類・大豆製品": ["J"], Vegetables: ["K"],
  };
  const plan = categoryPlan(owner, groups);
  const nutrition = { calories: 31, protein: 1, fat: 2, carbs: 3, nutrition_source: null };
  const source = { kind: "mext", name: "成分表", edition: "テスト", checkedAt: "2027-01-01",
    url: "https://example.org", note: "生" };
  for (let i = 0; i < 7; i++) {
    plan.foods.push({ name: "試験" + i, kind: "nutrition", from: nutrition,
      to: { ...nutrition, calories: 32, nutrition_source: { ...source, foodNumber: "0000" + i } } });
  }
  const food = "試験用'飲料";
  plan.foods.push({ name: food, kind: "volume", from: { unit: "g" }, to: { unit: "mL" } });
  plan.menus = ["昼", "夜"].map(name => ({ name, food, amount: 300 }));
  const snapshot = {
    food_master: [...plan.foods, { name: "対象外" }].map(({ name }) =>
      ({ user_id: owner, name, unit: "g", category: "General", ...nutrition })),
    menu_master: plan.menus.map(({ name }) => ({ name, user_id: owner,
      recipe: [{ name: "対象外", amount: 35 }, { name: food, amount: 300 }] })),
    recipe_master: [], daily_logs: [],
  };
  return { snapshot, plan };
}

test("一括移行は既定で試行し、適用済みは再更新しない", () => {
  const { snapshot, plan } = fixture();
  const sql = releaseSQL(snapshot, plan);
  assert.match(sql, /ROLLBACK;$/);
  assert.ok(!sql.includes(plan.owner));
  assert.ok(!sql.includes(plan.menus[0].name));
  const { expected } = preflight(snapshot, plan);
  assert.equal(releaseSQL(expected, plan, { commit: true }), "");
  assert.match(releaseSQL(snapshot, plan, { commit: true }), /COMMIT;$/);
  const restore = releaseSQL(snapshot, plan, { restore: true });
  assert.notEqual(restore, sql);
  assert.match(restore, /ROLLBACK;$/);
});

test("件数、元の量、出典、部分適用の不一致を止める", () => {
  for (const change of [
    (s, p) => p.foods.shift(),
    (s, p) => { p.menus[0].amount = s.menu_master[0].recipe[1].amount = 200; },
    (s, p) => { p.foods[11].to.nutrition_source.foodNumber = "1"; },
    (s) => { s.food_master[0].category = "調味料・ふりかけ"; },
  ]) {
    const { snapshot, plan } = fixture();
    change(snapshot, plan);
    assert.throws(() => releaseSQL(snapshot, plan));
  }
});

test("200mLの商品規格を指定した場合に換算値を照合する", () => {
  const { snapshot, plan } = fixture();
  const volume = plan.foods.at(-1);
  const original = snapshot.food_master.find(row => row.name === volume.name);
  const label = { amount: 200, unit: "mL", calories: 95, protein: 7.2, fat: 2.9, carbs: 9.9 };
  const source = { kind: "manufacturer", name: "製品", checkedAt: "2027-01-01", url: "https://example.org", label };
  Object.assign(volume.to, { calories: 47.5, protein: 3.6, fat: 1.45, carbs: 4.95, nutrition_source: source });
  volume.from = Object.fromEntries(Object.keys(volume.to).map(key => [key, original[key]]));
  assert.match(releaseSQL(snapshot, plan), /ROLLBACK;$/);
  volume.to.fat = 1.5;
  assert.throws(() => releaseSQL(snapshot, plan));
});
