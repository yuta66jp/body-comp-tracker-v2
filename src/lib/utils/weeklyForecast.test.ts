import cases from "../../../ml-pipeline/weekly_cases.json";
import { toJstDateStr } from "./date";
import { targetWeek } from "./weeklyForecast";

test.each(cases)("weekly calendar %s", (time, origin, representative, horizon, start, end) => {
  const day = toJstDateStr(new Date(String(time)));
  expect(day).toBe(origin);
  expect(targetWeek(day, Number(horizon))).toEqual({ start, end, representative });
});

test("reject invalid date or non-weekly horizon", () => {
  expect(targetWeek("2030-02-29", 7)).toBeNull();
  expect(targetWeek("2030-01-06", 60)).toBeNull();
});
