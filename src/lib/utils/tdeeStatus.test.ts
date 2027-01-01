import { homeBalanceNote, tdeeStatus } from "./tdeeStatus";

it("推定対象日と反映状況を分け、日付が同じでも訂正を識別する", () => {
  const day = "2026-12-30";
  expect(tdeeStatus("fresh", day, day, false).label).toBe("12/30 更新済み");
  expect(tdeeStatus("stale", day, day, true).label).toBe("再計算待ち");
  expect(tdeeStatus("fresh", "2026-12-29", day, true).message).toContain("12/29 時点");
  expect(tdeeStatus("unknown", day, "2027-01-01", false).message).toContain("2026/12/30");
  expect(tdeeStatus("fresh", null, day, false).label).toBe("計算前");
});

it("正常な前日集計と推定不能、訂正後の再計算待ちを区別する", () => {
  const day = "2027-01-01";
  expect(homeBalanceNote("fresh", "2026-12-31", day, null, 2100)).toContain("2026/12/31 時点の推定結果です。本日分は集計待ち");
  expect(homeBalanceNote("fresh", day, day, null, 2100)).toContain("14日平均を確認できません");
  expect(homeBalanceNote("fresh", day, day, 2600, null)).toContain("集計対象日がありません");
  expect(homeBalanceNote("stale", day, day, null, 2100)).toContain("次回の計算");
});
