// @jest-environment jest-environment-jsdom

import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SeasonPhase, SeasonStatus } from "@/lib/domain/season";
import { updateSeasonSelection } from "@/lib/utils/seasonSelection";
import { SeasonComparisonPicker } from "./SeasonComparisonPicker";

function record(id: number, phase: SeasonPhase = "Cut", status: SeasonStatus = "completed") {
  return {
    season: {
      id,
      phase,
      startDate: `${2020 + id}-01-01`,
      status,
    },
    seriesLabel: `履歴${id}`,
  };
}

const six = Array.from({ length: 6 }, (_, index) => record(index + 1));

function Example({ records }: { records: typeof six }) {
  const [selection, setSelection] = useState(() => updateSeasonSelection(records));
  return (
    <SeasonComparisonPicker records={records} selection={selection} onChange={setSelection} />
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const checkbox = (name: string) => screen.getByRole("checkbox", { name });
const base = () => screen.getByRole("combobox", { name: "基準シーズン" });
const peer = () => screen.getByRole("combobox", { name: "比較先" });

describe("SeasonComparisonPicker", () => {
  it("進行中の増量期から減量期に切り替え、任意の3件を全件表示後に復元できる", async () => {
    const user = userEvent.setup();
    render(<Example records={[...six, record(7, "Bulk", "active")]} />);
    expect(button("増量期 1")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    await user.click(button("減量期 6"));
    expect(button("2件比較")).toHaveAttribute("aria-pressed", "true");
    expect(base()).toHaveValue("6");
    expect(peer()).toHaveValue("5");
    await user.click(button("複数選択"));
    expect(checkbox("履歴6 基準")).toBeDisabled();
    expect(screen.queryByRole("checkbox", { name: /履歴7/ })).not.toBeInTheDocument();
    await user.click(checkbox("履歴5"));
    await user.click(checkbox("履歴4"));
    expect(checkbox("履歴3")).toBeDisabled();
    await user.click(checkbox("履歴1"));
    expect(button("表示 3/6件")).toHaveAttribute("aria-expanded", "true");
    await user.click(button("閉じる"));
    expect(button("複数選択")).toHaveFocus();
    await user.click(button("全6件"));
    expect(button("表示 6/6件")).toBeInTheDocument();
    await user.click(button("複数選択"));
    expect(checkbox("履歴1")).toBeChecked();
    expect(checkbox("履歴3")).toBeChecked();
    expect(checkbox("履歴6 基準")).toBeChecked();
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3);
    await user.keyboard("{Escape}");
    expect(button("複数選択")).toHaveFocus();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("増量期7件でキーボード操作と基準・相手の交換に対応する", async () => {
    const user = userEvent.setup();
    render(<Example records={Array.from({ length: 7 }, (_, i) => record(i + 1, "Bulk"))} />);
    await user.selectOptions(peer(), "2");
    await user.selectOptions(base(), "2");
    expect(peer()).toHaveValue("7");
    button("全7件").focus();
    await user.keyboard("{Enter}");
    expect(button("全7件")).toHaveAttribute("aria-pressed", "true");
    await user.click(button("表示 7/7件"));
    expect(screen.getAllByRole("checkbox")).toHaveLength(7);
    checkbox("履歴5").focus();
    await user.keyboard(" ");
    expect(button("表示 6/7件")).toHaveAttribute("aria-expanded", "true");
  });

  it("親が編集保護で変更を保留すると元のフェーズ・基準・比較先を保つ", async () => {
    const user = userEvent.setup();
    const records = [record(0, "Bulk"), ...six];
    const next = jest.fn();
    render(<SeasonComparisonPicker records={records} selection={updateSeasonSelection(records)} onChange={next} />);
    await user.selectOptions(base(), "1");
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ baseId: 1 }));
    await user.click(button("増量期 1"));
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ phase: "Bulk" }));
    expect(button("減量期 6")).toHaveAttribute("aria-pressed", "true");
    expect(base()).toHaveValue("6");
    expect(peer()).toHaveValue("5");
  });

  it("2件なら重複するモードを省き、表示名が同じ候補を区別できる", async () => {
    const user = userEvent.setup();
    const records = [record(1), record(2)].map((r) => ({ ...r, seriesLabel: "大会 (2026-01-01)" }));
    render(<Example records={records} />);
    expect(screen.queryByRole("group", { name: "比較モード" })).not.toBeInTheDocument();
    expect(within(base()).getByRole("option", { name: /#1/ })).toBeInTheDocument();
    await user.selectOptions(base(), "1");
    expect(base()).toHaveValue("1");
    expect(within(base()).getByRole("option", { name: /#2/ })).toBeInTheDocument();
  });

  it("未登録なら比較操作を表示しない", () => {
    const { container } = render(<Example records={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
