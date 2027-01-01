import test from "node:test";
import assert from "node:assert/strict";
import { preflight, verifySnapshot } from "./food-preflight.mjs";

const snapshot = {
  food_master: ["a", "b"].map(user_id => ({ user_id, name: "A", unit: "g", fat: 1 })),
  menu_master: [{ user_id: "a", name: "S", recipe: [{ name: "A", amount: 300 }] }],
  recipe_master: [{ user_id: "a", name: "R", ingredients: [] }],
  daily_logs: [{ user_id: "a", log_date: "2030-01-02", calories: 80 }],
};
const plan = {
  owner: "a", foods: [{ name: "A", kind: "volume", from: { unit: "g" }, to: { unit: "mL" } }],
  menus: [{ name: "S", food: "A", amount: 300 }],
};

test("inspection is read-only, owner scoped and repeatable", () => {
  const { expected, status } = preflight(snapshot, plan);
  assert.equal(status, "pending");
  assert.equal(snapshot.food_master[0].unit, "g");
  assert.equal(expected.food_master[1].unit, "g");
  assert.equal(expected.menu_master[0].recipe[0].unit, "mL");
  assert.equal(preflight(expected, plan).status, "applied");
  verifySnapshot(expected, expected);
  for (const table of Object.keys(expected)) {
    const edited = structuredClone(expected);
    edited[table][0].extra = true;
    assert.throws(() => verifySnapshot(expected, edited));
  }
});

test("stop on missing, duplicate, stale, unexpected references or partial migration", () => {
  for (const edit of [
    s => s.food_master.shift(), s => s.food_master.push(s.food_master[0]),
    s => s.menu_master[0].recipe[0].amount++, s => s.menu_master[0].recipe[0].name = "B",
    s => s.menu_master[0].recipe[0].unit = "mL", s => s.food_master[0].unit = "kg",
  ]) {
    const s = structuredClone(snapshot);
    edit(s);
    assert.throws(() => preflight(s, plan));
  }
});
