/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { RecentLogsTable } from "./RecentLogsTable";
import { buildCalendarDayMap } from "@/lib/utils/calendarUtils";
import type { DashboardDailyLog } from "@/lib/supabase/types";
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

it.each([0, 1, 3, 4, 14, 16])("体重記録%d件を3件から最大14件へ展開し比較元を保つ", count => {
  const logs = Array.from({ length: count }, (_, i) => ({
    ...confirmed, log_date: "2026-12-" + String(i + 1).padStart(2, "0"), weight: 70 + i / 10,
    calories: 2000 + i, protein: 130, fat: 55, carbs: 220,
  } as DashboardDailyLog));
  render(<RecentLogsTable today={today} logs={logs} />);
  const items = () => screen.queryAllByRole("listitem");
  expect(items()).toHaveLength(Math.min(count, 3));
  if (count <= 3) {
    expect(screen.queryByRole("button", { name: /全.*件を表示/ })).toBeNull();
    return;
  }
  const row = within(items()[2]!);
  fireEvent.click(items()[2]!.querySelector("summary")!);
  const prior = logs[count - 4]!.log_date;
  expect(row.getByText("体重の前回比（" + prior + "）+0.1 kg")).toBeVisible();
  expect(row.getByText("前回比（" + prior + "）+1 kcal")).toBeVisible();
  expect(row.getByText(/P 130 g/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "全" + Math.min(count, 14) + "件を表示" }));
  expect(items()).toHaveLength(Math.min(count, 14));
  expect(row.getByText("前回比（" + prior + "）+1 kcal")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "3件に戻す" }));
  expect(items()).toHaveLength(3);
});

it("カレンダーでも入力中と予定のカロリー差は表示しない", () => {
  const days = buildCalendarDayMap([previous, { ...confirmed, nutrition_status: "draft" },
    { ...confirmed, log_date: "2026-12-31" }] as DashboardDailyLog[], [], today);
  expect(days.get(today)?.calDelta).toBeNull();
  expect(days.get("2026-12-31")?.calDelta).toBeNull();
});
