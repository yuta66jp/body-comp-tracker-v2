import { calcDataQuality, type DataQualityLog } from "@/lib/utils/calcDataQuality";
import { reviewDates } from "./DataQualityPanel";

it("入力途中・未記録と重複を日ごとにまとめ、対象期間の外を数えない", () => {
  const today = "2026-09-05";
  const log: DataQualityLog = {
    log_date: today, weight: 70, calories: 310, nutrition_status: "draft",
    had_bowel_movement: false, work_mode: null, training_type: null,
  };
  const logs = [{ ...log, log_date: "2026-09-01" }, log, log];
  const report = calcDataQuality(logs, today, { startDate: today });
  const days = reviewDates(report, logs, today);
  expect(days).toEqual([{ date: today, reasons: ["食事の入力途中", "勤務情報の未記録", "トレーニングの未記録", "重複"] }]);
  expect(report.period14.anomalies).toHaveLength(0);
});
