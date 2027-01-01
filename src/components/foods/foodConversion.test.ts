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

it("容量入力で元の表示量と100mLあたりの未丸めの値を区別する", () => {
  const raw = { calories: "95", protein: "7.2", fat: "2.9", carbs: "9.9" };
  expect(convertFood(raw, "200", "mL")).toEqual({
    label: { amount: 200, unit: "mL", calories: 95, protein: 7.2, fat: 2.9, carbs: 9.9 },
    values: { calories: 47.5, protein: 3.6, fat: 1.45, carbs: 4.95 },
  });
  expect(convertFood(raw, "155", "mL").values?.fat).toBe(290 / 155);
  expect(convertFood(raw, undefined, "mL").label).toBeUndefined();
});

it("元の値を変えずに100mL換算の四捨五入境界だけを補正する", () => {
  const values = convertFood({ ...input, protein: "1.15" }, "1000", "mL").values!;
  expect(displayNutrient(values.protein)).toBe("0.12");
  expect(values.protein).toBe(1.15 * 100 / 1000);
  expect(displayNutrient(0.11499999999999996)).toBe("0.11");
});
