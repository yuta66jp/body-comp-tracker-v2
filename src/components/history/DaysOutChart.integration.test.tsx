// @jest-environment jest-environment-jsdom

import { useState, type ComponentProps } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { DaysOutChart } from "./DaysOutChart";

const series = [{ id: 1, name: "夏", index: 0 }, { id: 2, name: "春", index: 1 }];

function Chart(props: Omit<ComponentProps<typeof DaysOutChart>, "position" | "onPosition">) {
  const [position, setPosition] = useState(props.points[0]!.position);
  return <DaysOutChart {...props} position={position} onPosition={setPosition} />;
}

describe("シーズン比較の時点選択", () => {
  it("大会当日へ移動しても今日を残し、180日前や任意の日も選べる", () => {
    const points = Array.from({ length: 181 }, (_, i) => ({
      position: i - 180,
      label: i === 180 ? "大会当日" : `大会${180 - i}日前`,
      values: [i <= 150 ? 85 - i / 10 : null, 83 - i / 10],
    }));
    render(<Chart phase="Cut" series={series} points={points} todayPosition={-30} />);
    const slider = screen.getByRole("slider");
    const shortcuts = within(screen.getByRole("group", { name: "比較時点の選択" }));
    expect(slider).toHaveAttribute("aria-valuetext", "大会180日前");
    expect(shortcuts.getAllByRole("button")).toHaveLength(5);
    fireEvent.click(shortcuts.getByRole("button", { name: "30日前" }));
    expect(slider).toHaveAttribute("aria-valuetext", "大会30日前");
    fireEvent.change(slider, { target: { value: "151" } });
    expect(slider).toHaveAttribute("aria-valuetext", "大会29日前");
    fireEvent.click(shortcuts.getByRole("button", { name: "当日" }));
    expect(slider).toHaveAttribute("aria-valuetext", "大会当日");
    expect(screen.getByText("今日")).toBeVisible();
  });

  it("増量期の途中の週と9週目以降を選べる", () => {
    const points = Array.from({ length: 12 }, (_, i) => ({
      position: i + 1,
      label: i === 7 ? "第8週（途中）" : `第${i + 1}週`,
      values: [i <= 7 ? 70 + i / 4 : null, 69 + i / 4],
    }));
    render(<Chart phase="Bulk" series={series} points={points} todayPosition={8} />);
    const slider = screen.getByRole("slider", { name: /増量開始/ });
    fireEvent.change(slider, { target: { value: "7" } });
    expect(slider).toHaveAttribute("aria-valuetext", "第8週（途中）");
    fireEvent.click(screen.getByRole("button", { name: "12週目" }));
    expect(slider).toHaveAttribute("aria-valuetext", "第12週");
    expect(screen.getByText("今週")).toBeVisible();
  });

  it("実際の横軸の距離でタップとドラッグを解釈し、欠測を線で結ばない", () => {
    const points = [-120, -90, -30, -14, 0].map((position) => ({
      position, label: `D${position}`, values: position === -30 ? [null, null] : [70, 72],
    }));
    const { container } = render(<Chart phase="Cut" series={series} points={points} todayPosition={null} />);
    const slider = screen.getByRole("slider");
    const plot = slider.parentElement!;
    jest.spyOn(plot, "getBoundingClientRect").mockReturnValue({ left: 40, width: 240 } as DOMRect);
    // jsdomではPointerEventとポインターキャプチャを補う。
    plot.setPointerCapture = jest.fn();
    plot.hasPointerCapture = jest.fn().mockReturnValue(true);
    const pointer = (type: string, clientX: number, clientY = 0) => fireEvent(plot, Object.assign(
      new MouseEvent(type, { bubbles: true, clientX, clientY }), { pointerId: 1, isPrimary: true }
    ));
    pointer("pointerdown", 220);
    pointer("pointerup", 220);
    expect(slider).toHaveFocus();
    expect(slider).toHaveAttribute("aria-valuetext", "D-30");
    pointer("pointerdown", 90, 10);
    pointer("pointermove", 91, 11);
    pointer("pointermove", 92, 30);
    pointer("pointerup", 92, 31);
    expect(slider).toHaveAttribute("aria-valuetext", "D-30");
    pointer("pointerdown", 90);
    pointer("pointercancel", 90);
    pointer("pointerup", 90);
    expect(slider).toHaveAttribute("aria-valuetext", "D-30");
    const paths = container.querySelectorAll("path");
    expect(paths).toHaveLength(2);
    for (const path of paths) expect(path.getAttribute("d")?.match(/M/g)).toHaveLength(2);
    pointer("pointerdown", 220);
    pointer("pointermove", 90);
    expect(slider).toHaveAttribute("aria-valuetext", "D-90");
    pointer("pointermove", 30);
    expect(slider).toHaveAttribute("aria-valuetext", "D-120");
    pointer("pointerup", 300);
    expect(slider).toHaveAttribute("aria-valuetext", "D0");
  });

  it("全季が未測定の日を0 kgに置き換えず、1時点だけでも表示できる", () => {
    const point = { position: 1, label: "第1週", values: [null, null] };
    const { container, rerender } = render(<Chart phase="Bulk" series={series} points={[point]} todayPosition={null} />);
    expect(screen.getByText("この期間に記録はありません。")).toBeVisible();
    expect(container.querySelector("path")).toBeNull();
    rerender(<Chart phase="Bulk" series={series} points={[{ ...point, values: [70, 70] }]} todayPosition={null} />);
    expect(container.querySelector("path")?.getAttribute("d")).toMatch(/^M50\.000 [\d.]+h0$/);
  });
});
