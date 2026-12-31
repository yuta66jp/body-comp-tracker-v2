/** @jest-environment jsdom */

import { render, screen } from "@testing-library/react";
import { MacroDailyTable } from "./MacroDailyTable";

describe("MacroDailyTable", () => {
  it("食事未記録日は 0 kcal や目標差分を表示しない", () => {
    render(
      <MacroDailyTable
        calTarget={2000}
        data={[{
          fullDate: "2026-09-03",
          calories: null,
          protein: null,
          fat: null,
          carbs: null,
        }]}
      />
    );

    expect(screen.getAllByText("未記録").length).toBeGreaterThan(0);
    expect(screen.queryByText(/-2,?000/)).not.toBeInTheDocument();
  });
  it("PCとスマホとも記録熱量とは独立したPFC熱量比を表示する", () => {
    const row = { fullDate: "2026-12-30", calories: 2000, protein: 150, fat: 50, carbs: 200 };
    const view = render(<MacroDailyTable data={[row]} />);
    for (const pct of ["33%", "24%", "43%"]) expect(screen.getAllByText(pct, { exact: false })).toHaveLength(2);
    view.rerender(<MacroDailyTable data={[{ ...row, fat: null }]} />);
    expect(screen.queryByText(/\d+%/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/150g/)).toHaveLength(2);
  });
});
