import { normalizeMacroPoint } from "./MacroStackedChart";

describe("normalizeMacroPoint", () => {
  it("未記録は 0% や炭水化物 100% にせず空白データにする", () => {
    expect(normalizeMacroPoint({ date: "09-03", protein: null, fat: null, carbs: null })).toEqual({
      date: "09-03",
      タンパク質: null,
      脂質: null,
      炭水化物: null,
    });
    expect(normalizeMacroPoint({ date: "09-03", protein: 0, fat: 0, carbs: 0 })).toEqual({
      date: "09-03",
      タンパク質: null,
      脂質: null,
      炭水化物: null,
    });
  });

  it("記録済み PFC は合計 100% にする", () => {
    const point = normalizeMacroPoint({ date: "09-04", protein: 150, fat: 50, carbs: 200 });
    expect(point.タンパク質! + point.脂質! + point.炭水化物!).toBe(100);
  });
});

it("熱量比に換算し、同率の端数はPから配り、0gには割り当てない", () => {
  const share = (protein: number, fat: number, carbs: number) =>
    normalizeMacroPoint({ date: "09-04", protein, fat, carbs });
  expect(share(150, 50, 200)).toMatchObject({ タンパク質: 33, 脂質: 24, 炭水化物: 43 });
  expect(share(9, 4, 9)).toMatchObject({ タンパク質: 34, 脂質: 33, 炭水化物: 33 });
  expect(share(0, 10, 0)).toMatchObject({ タンパク質: 0, 脂質: 100, 炭水化物: 0 });
  for (const invalid of [-1, NaN, Infinity]) {
    expect(share(150, invalid, 200)).toMatchObject({ タンパク質: null, 脂質: null, 炭水化物: null });
  }
});
