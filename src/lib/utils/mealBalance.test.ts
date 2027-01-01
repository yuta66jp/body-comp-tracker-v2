import { mealBalance } from "./mealBalance";
import { afterMeal } from "@/components/meal/MealPreview";

const goals = { goalCalories: 2200, proteinTarget: 152, fatTarget: 60, carbsTarget: 263 };
const morning = { calories: 420, protein: 22, fat: 8, carbs: 65 };
const lunch = { calories: 350, protein: 20, fat: 6, carbs: 54 };

it("保存時と同じ合計から、設定値に対する差を出す", () => {
  const remaining = (meal: typeof morning | ReturnType<typeof afterMeal>) =>
    Object.values(mealBalance(goals, meal)).map(value => value.remaining);
  expect(remaining(morning)).toEqual([1780, 130, 52, 198]);
  expect(remaining(afterMeal(morning, lunch, "append"))).toEqual([1430, 110, 46, 144]);
  expect(remaining(afterMeal(morning, lunch, "replace"))[0]).toBe(1850);
  expect(remaining(morning)[0]).toBe(1780);
});

it("ちょうど、超過、欠損、設定取得失敗、目標0gと実績0gを区別する", () => {
  expect(mealBalance(goals, { calories: 2200 }).calories.text).toBe("残り 0 kcal");
  expect(mealBalance(goals, { calories: 2300 }).calories.text).toBe("100 kcal 超過");
  expect(mealBalance(goals, null).calories.text).toBe("未入力");
  expect(mealBalance(null, morning).calories.text).toBe("取得失敗");
  const b = mealBalance({ ...goals, proteinTarget: null, fatTarget: 0 }, { ...morning, carbs: null, fat: 0 });
  expect(b.protein.text).toBe("未設定");
  expect(b.fat.text).toBe("残り 0 g");
  expect(b.carbs.text).toBe("不明");
});

it("丸め後に同じ値に見える目標前後でも残り・達成・超過を正しく示す", () => {
  const meal = { calories: 20.8, protein: 0.8, fat: 0, carbs: 0.000001 };
  const targets = { goalCalories: 21, proteinTarget: 1, fatTarget: 0, carbsTarget: 0 };
  const balance = mealBalance(targets, meal);
  expect(balance.calories).toMatchObject({ total: "21 kcal", text: "残り <1 kcal", remaining: 0.2 });
  expect(balance.protein).toMatchObject({ total: "0.8 g", text: "残り 0.2 g", remaining: 0.2 });
  expect(balance.fat).toMatchObject({ total: "0 g", remaining: 0 });
  expect(balance.carbs).toMatchObject({ total: "<0.1 g", text: "<0.1 g 超過", remaining: -0.000001 });
  expect(mealBalance(targets, { ...meal, calories: 21.000001 }).calories.text).toBe("<1 kcal 超過");
});
