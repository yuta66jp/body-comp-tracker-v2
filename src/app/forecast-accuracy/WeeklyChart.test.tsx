/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { addDaysStr } from "@/lib/utils/date";
import type { Week } from "@/lib/queries/weeklyForecasts";
import { WeeklyChart } from "./WeeklyChart";

it("12週より前へ移動し表示を切り替えても選択を引き継ぎ、欠測を結ばない", () => {
  const points = Array.from({ length: 13 }, (_, i) => {
    const origin = addDaysStr("2031-01-05", -7 * (i + Number(i > 3)))!;
    const week = { id: origin, origin, week_start: addDaysStr(origin, 1), week_end: addDaysStr(origin, 7),
      score: { events: i === 12 ? ["travel"] : [] } } as Week;
    return { week, error: i ? -.1 : 0, prediction: i ? 69.9 : 70, actual: 70 };
  });
  function View() {
    const [chosen, choose] = useState<string | null>(null);
    return <WeeklyChart points={points} chosen={chosen} onChoose={choose} />;
  }
  const { container } = render(<View />);
  expect(screen.getAllByRole("button", { name: /実測 .* kg 差/ })).toHaveLength(12);
  expect(screen.getByText("差 0.00 kg")).toBeVisible();
  const buttons = screen.getAllByRole("button", { name: /実測 .* kg 差/ });
  fireEvent.keyDown(buttons.at(-1)!, { key: "ArrowLeft" });
  expect(buttons.at(-2)).toHaveAttribute("aria-pressed", "true");
  fireEvent.keyDown(buttons.at(-2)!, { key: "ArrowRight" });
  expect(buttons.at(-1)).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < 12; i++) fireEvent.click(screen.getByLabelText("前の評価週"));
  fireEvent.click(screen.getByText("予測と実測"));
  expect(screen.getByText("旅行")).toBeVisible();
  expect(screen.getByLabelText("前の評価週")).toBeDisabled();
  expect(container.querySelectorAll("line")).toHaveLength(20);
});
