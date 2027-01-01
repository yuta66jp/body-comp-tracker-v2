import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExportSection } from "./ExportSection";

const fetchMock = jest.fn();
function csv(filename: string) {
  return {
    ok: true,
    headers: new Headers({ "Content-Disposition": `attachment; filename="${filename}"`, "Content-Type": "text/csv; charset=utf-8" }),
    blob: async () => new Blob(["csv"]),
  };
}

beforeEach(() => {
  global.fetch = fetchMock.mockReset();
  URL.createObjectURL = jest.fn(() => "blob:csv");
  URL.revokeObjectURL = jest.fn();
});

afterEach(() => {
  jest.restoreAllMocks();
  Reflect.deleteProperty(global, "fetch");
});

it("空欄と逆転では取得せず、同日の両端を指定して1回だけ取得する", async () => {
  fetchMock.mockResolvedValueOnce(csv("bodymake_log_2026-04-02_2026-04-02.csv"));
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
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith("/api/export?table=daily_logs&start=2026-04-02&end=2026-04-02");
  expect(click.mock.instances[0]).toHaveAttribute("href", "blob:csv");
  expect(click.mock.instances[0]).toHaveAttribute("download", "bodymake_log_2026-04-02_2026-04-02.csv");
});

it.each(["food_master", "predictions"])("対象を%sに変えたら期間を送らず確認もやり直す", async table => {
  fetchMock.mockResolvedValueOnce(csv(table + ".csv"));
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<ExportSection />);
  fireEvent.click(screen.getByText("書き出し内容を確認"));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: table } });
  expect(screen.queryByLabelText("開始日")).toBeNull();
  expect(screen.queryByText("CSVを書き出す")).toBeNull();
  fireEvent.click(screen.getByText("書き出し内容を確認"));
  expect(screen.getByRole("status")).toHaveTextContent("全件");
  fireEvent.click(screen.getByText("CSVを書き出す"));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenCalledWith("/api/export?table=" + table);
  expect(click.mock.instances[0]).toHaveAttribute("download", table + ".csv");
});

it.each([
  [400, "日付を確認"],
  [401, "ログインし直してください"],
  [500, "再試行"],
] as const)("失敗時 (%s) は案内を出し再試行できる", async (status, guidance) => {
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  fetchMock.mockResolvedValueOnce({ ok: false, status, json: async () => ({ error: "internal-detail" }) })
    .mockResolvedValueOnce(csv("bodymake_log_all_all.csv"));
  render(<ExportSection />);
  fireEvent.click(screen.getByText("書き出し内容を確認"));
  fireEvent.click(screen.getByText("CSVを書き出す"));
  expect(await screen.findByRole("alert")).toHaveTextContent(guidance);
  expect(screen.queryByText(/internal-detail/)).toBeNull();
  expect(click).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("CSVを書き出す"));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("alert")).toBeNull();
});
