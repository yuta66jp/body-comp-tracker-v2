import { convertFood, displayNutrient } from "./foodConversion";

const input = { calories: "180", protein: "15", fat: "6", carbs: "16.5" };
it("100g基準と150g入り1包装を区別する", () => {
  expect(convertFood(input).values).toEqual({ calories: 180, protein: 15, fat: 6, carbs: 16.5 });
  expect(convertFood(input, "150").values).toEqual({ calories: 120, protein: 10, fat: 4, carbs: 11 });
});

it.each(["", "0", "-1", "10mL", "NaN", "Infinity", "1.2g"])("内容量 %s は換算しない", weight => {
  expect(convertFood(input, weight).values).toBeUndefined();
});

it("0と空欄を区別し、小数の内容量も表示から再計算しない", () => {
  expect(convertFood({ ...input, carbs: "" }, "10").values).toBeUndefined();
  const values = convertFood({ ...input, fat: "0" }, "135.5").values;
  expect(values?.fat).toBe(0);
  expect(values?.protein).toBe(1500 / 135.5);
  expect(displayNutrient(values?.protein)).toBe("11.07");
  expect(displayNutrient(0)).toBe("0");
  expect(displayNutrient(0.001)).toBe("<0.01");
  expect(displayNutrient(null)).toBe("—");
});
