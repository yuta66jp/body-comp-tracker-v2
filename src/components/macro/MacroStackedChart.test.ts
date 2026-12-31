import { calcDailyMacro } from "@/lib/utils/calcMacro";
import { macroPlot, normalizeMacroPoint } from "./MacroStackedChart";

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
describe("macroPlot", () => {
  const goals = { calories: 2200, protein: 160, fat: 60, carbs: 255 };
  const day = { log_date: "2026-12-30", weight: 72, calories: 620, protein: 0, fat: 10, carbs: 0, nutrition_status: "draft" } as const;
  const data = calcDailyMacro([day, { ...day, log_date: "2026-12-28", protein: null }], 7, day.log_date);
  it.each(["calories", "protein", "fat", "carbs"] as const)("目標を含む0起点の軸 %s", metric => {
    const plot = macroPlot(data, metric, goals);
    expect(plot.unit).toBe(metric === "calories" ? "kcal" : "g");
    expect(plot.top).toBeGreaterThan(goals[metric]);
    expect(plot.target).toBe(goals[metric]);
    expect(plot.points.at(-1)?.value).toBe(day[metric]);
    expect(plot.points.at(-1)?.day.draft).toBe(true);
  });
  it("実量0・欠測・内訳なしを区別し、構成比と未設定に目標線を出さない", () => {
    const p = macroPlot(data, "protein", { ...goals, protein: null });
    expect(p.target).toBeNull();
    expect(p.points.slice(-3).map(x => x.state)).toEqual(["内訳なし", "未記録", "ゼロ"]);
    const r = macroPlot(data, "ratio", goals);
    expect(r).toMatchObject({ target: null, top: 100, unit: "%" });
    expect(r.points.at(-1)).toMatchObject({ タンパク質: 0, 脂質: 100, 炭水化物: 0 });
    expect(r.points.at(-3)?.value).toBeNull();
  });
});
