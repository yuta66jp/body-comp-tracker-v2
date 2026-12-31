import { tdeeStatus } from "./tdeeStatus";

it("推定対象日と反映状況を分け、日付が同じでも訂正を識別する", () => {
  const day = "2026-12-30";
  expect(tdeeStatus("fresh", day, day, false).label).toBe("12/30 更新済み");
  expect(tdeeStatus("stale", day, day, true).label).toBe("再計算待ち");
  expect(tdeeStatus("fresh", "2026-12-29", day, true).message).toContain("12/29 時点");
  expect(tdeeStatus("unknown", day, "2027-01-01", false).message).toContain("2026/12/30");
  expect(tdeeStatus("fresh", null, day, false).label).toBe("計算前");
});
