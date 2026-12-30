/** @jest-environment jsdom */
import { render } from "@testing-library/react";
import { RecentMeal } from "./RecentMeal";

const today = "2026-12-30";
const confirmed = { log_date: today, calories: 2200, nutrition_status: "confirmed" as const };
const previous = { ...confirmed, log_date: "2026-12-26", calories: 2100 };

it.each([
  [{ ...confirmed, calories: 420, nutrition_status: "draft" as const }, "入力中", false],
  [{ ...confirmed, log_date: "2026-12-31" }, "予定", false],
  [{ ...confirmed, calories: 0 }, "未記録", false],
  [{ ...confirmed, calories: null }, "未記録", false],
  [confirmed, "確定済み", true],
  [{ ...confirmed, nutrition_status: null }, "旧記録", true],
] as const)("食事の状態と直前の記録との比較 %p", (log, label, comparable) => {
  const { container } = render(<RecentMeal today={today} log={log} ascending={[previous, log]} />);
  expect(container).toHaveTextContent(label);
  if (comparable) expect(container).toHaveTextContent("前回比（2026-12-26）+100 kcal");
  else expect(container).not.toHaveTextContent("前回比");
});

it("直前が入力中ならその前の確定日を探さず、比較相手のない日も差分なし", () => {
  const draft = { log_date: "2026-12-29", calories: 420, nutrition_status: "draft" as const };
  const ascending = [previous, draft, confirmed];
  for (const log of ascending) {
    const { container } = render(<RecentMeal today={today} log={log} ascending={ascending} />);
    expect(container).not.toHaveTextContent("前回比");
  }
});
