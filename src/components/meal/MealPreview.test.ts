import { afterMeal } from "./MealPreview";

const meal = { calories: 10.4, protein: 0.4, fat: 0, carbs: 0.123456 };

it("新規・置換は今回分のみ、追記は十進数で合計し保存済みの端数を保つ", () => {
  expect(afterMeal(null, meal, "append")).toEqual(meal);
  expect(afterMeal(meal, meal, "replace")).toEqual(meal);
  expect(afterMeal(meal, meal, "append")).toEqual({ calories: 20.8, protein: 0.8, fat: 0, carbs: 0.246912 });
  const saved = { calories: 99998.9998, protein: null, fat: 0, carbs: 1.0000001 };
  const extra = { ...meal, calories: 0.0002, fat: 0.000001 };
  expect(afterMeal(saved, extra, "append")).toEqual({ calories: 99999, protein: null, fat: 0.000001, carbs: 1.1234561 });
  expect(afterMeal(saved, { ...extra, calories: 0.0003 }, "append").calories).toBe(99999.0001);
});
