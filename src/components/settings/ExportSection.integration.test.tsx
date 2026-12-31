import { fireEvent, render, screen } from "@testing-library/react";
import { ExportSection } from "./ExportSection";

afterEach(() => jest.restoreAllMocks());

it("空欄と逆転では取得せず、同日の両端を指定して1回だけ取得する", () => {
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<ExportSection />);
  const start = screen.getByLabelText("開始日");
  const end = screen.getByLabelText("終了日");
  fireEvent.change(start, { target: { value: "" } });
  fireEvent.click(screen.getByText("書き出し内容を確認"));
  expect(start).toHaveFocus();
  fireEvent.change(start, { target: { value: "2026-04-02" } });
  fireEvent.change(end, { target: { value: "2026-04-01" } });
  fireEvent.click(screen.getByText("書き出し内容を確認"));
  expect(end).toHaveFocus();
  expect(screen.getByRole("alert")).toHaveTextContent("開始日以降");
  fireEvent.change(end, { target: { value: "2026-04-02" } });
  fireEvent.click(screen.getByText("書き出し内容を確認"));
  expect(click).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("CSVを書き出す"));
  expect(click).toHaveBeenCalledTimes(1);
  expect(click.mock.instances[0]).toHaveAttribute("href", "/api/export?table=daily_logs&start=2026-04-02&end=2026-04-02");
});

it.each(["food_master", "predictions"])("対象を%sに変えたら期間を送らず確認もやり直す", table => {
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<ExportSection />);
  fireEvent.click(screen.getByText("書き出し内容を確認"));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: table } });
  expect(screen.queryByLabelText("開始日")).toBeNull();
  expect(screen.queryByText("CSVを書き出す")).toBeNull();
  fireEvent.click(screen.getByText("書き出し内容を確認"));
  expect(screen.getByRole("status")).toHaveTextContent("全件");
  fireEvent.click(screen.getByText("CSVを書き出す"));
  expect(click.mock.instances[0]).toHaveAttribute("href", "/api/export?table=" + table);
});
