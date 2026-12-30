import {
  getNutritionState,
  nutritionUsage,
  isAllZeroNutrition,
  isRecordedCalories,
  normalizeNutritionFields,
  recordedCaloriesOrNull,
} from "./nutritionRecord";

describe("isRecordedCalories", () => {
  it.each([
    [null, false],
    [undefined, false],
    [0, false],
    [-1, false],
    [Number.NaN, false],
    [1, true],
    [1800, true],
  ])("%p の記録済み判定は %p", (value, expected) => {
    expect(isRecordedCalories(value)).toBe(expected);
  });
});

describe("recordedCaloriesOrNull", () => {
  it("正数だけを保持し、0 と null は未記録にする", () => {
    expect(recordedCaloriesOrNull(1800)).toBe(1800);
    expect(recordedCaloriesOrNull(0)).toBeNull();
    expect(recordedCaloriesOrNull(null)).toBeNull();
  });
});

describe("nutrition normalization", () => {
  it("全項目 0 は食事未記録として全項目 null にする", () => {
    const input = { calories: 0, protein: 0, fat: 0, carbs: 0 };
    expect(isAllZeroNutrition(input)).toBe(true);
    expect(normalizeNutritionFields(input)).toEqual({
      calories: null,
      protein: null,
      fat: null,
      carbs: null,
    });
  });

  it("正数カロリーの食事では P/F/C の個別 0 を保持する", () => {
    const input = { calories: 1800, protein: 150, fat: 50, carbs: 0 };
    expect(isAllZeroNutrition(input)).toBe(false);
    expect(normalizeNutritionFields(input)).toBe(input);
  });

  it("未操作の undefined と明示クリアの null を変更しない", () => {
    expect(normalizeNutritionFields({})).toEqual({});
    expect(normalizeNutritionFields({
      calories: null,
      protein: null,
      fat: null,
      carbs: null,
    })).toEqual({
      calories: null,
      protein: null,
      fat: null,
      carbs: null,
    });
  });
});
describe("食事の記録状態", () => {
  const day = "2027-01-01";
  const draft = { log_date: day, calories: 420, nutrition_status: "draft" } as const;

  it("年越し前は予定、当日からは入力中のまま日合計に使う", () => {
    expect(getNutritionState(draft, "2026-12-31")).toBe("planned");
    expect(getNutritionState(draft, day)).toBe("draft");
    expect(getNutritionState(draft, "2027-01-02")).toBe("draft");
    expect(nutritionUsage("planned")).toEqual({ daily: false, weekly: false, confirmed: false });
    expect(nutritionUsage("draft")).toEqual({ daily: true, weekly: false, confirmed: false });
  });

  it("体重のみ、旧記録、確定を区別し、確定数には旧記録を含めない", () => {
    expect(getNutritionState(null, day)).toBe("missing");
    expect(getNutritionState({ ...draft, calories: 0 }, day)).toBe("missing");
    expect(getNutritionState({ ...draft, calories: null }, day)).toBe("missing");
    expect(getNutritionState({ ...draft, nutrition_status: null }, day)).toBe("legacy");
    expect(getNutritionState({ ...draft, nutrition_status: "confirmed" }, day)).toBe("confirmed");
    expect(nutritionUsage("legacy")).toEqual({ daily: true, weekly: true, confirmed: false });
    expect(nutritionUsage("confirmed")).toEqual({ daily: true, weekly: true, confirmed: true });
  });
});
