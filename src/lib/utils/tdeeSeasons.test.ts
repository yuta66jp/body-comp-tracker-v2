import { seasonAt, seasonRanges, type TdeeSeason } from "./tdeeSeasons";
import { timeline } from "./tdeeTimeline";
import { revalidatePath } from "next/cache";
import { revalidateAfterCompletedSeasonMutation } from "@/lib/cache/revalidate";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
const today = "2026-12-30";
const active: TdeeSeason = { id: 2, phase: "Cut", startDate: "2026-12-01", endDate: null, status: "active", monthlyPlanStartDate: null };
const previous: TdeeSeason = { ...active, id: 1, phase: "Bulk", startDate: "2026-02-01", endDate: "2026-11-01", status: "completed" };

it("実終了日までを使い、進行中なし・前期なし・重複も区別", () => {
  expect(seasonRanges([active, previous], today)).toMatchObject({ current: { endDate: today }, previous });
  expect(seasonRanges([previous], today)).toEqual({ current: null, previous });
  expect(seasonRanges([active], today).previous).toBeNull();
  expect(seasonRanges([active, active], today)).toEqual({ current: null, previous: null });
  expect(seasonAt([active, active], today)).toBeNull();
  expect(seasonAt([active, previous], "2026-11-15")).toBeNull();
  expect(seasonAt([active, previous], "2026-11-01")).toBe(previous);
});

it("180日を超える前シーズンの両端と、未所属・当時のフェーズを維持する", () => {
  const logs = [
    { log_date: "2026-02-01", weight: 70, calories: 2490, season_id: 1 },
    { log_date: "2026-11-01", weight: 70, calories: 2400, season_id: null },
    { log_date: today, weight: 70, calories: 2210, season_id: 2 },
  ];
  const source = { logs, estimates: [], today, season: active, seasons: [previous, active], phase: active.phase, fresh: true, theoretical: null };
  const past = timeline(source, "previous");
  expect(past.length).toBeGreaterThan(180);
  expect(past[0]).toMatchObject({ date: previous.startDate, phase: "Bulk", intake: 2490 });
  expect(past.at(-1)).toMatchObject({ date: previous.endDate, phase: null, intake: null });
  expect(timeline(source, "current")).toHaveLength(30);
  expect(timeline(source, "all").at(-1)?.phase).toBe("Cut");
  revalidateAfterCompletedSeasonMutation();
  expect(revalidatePath).toHaveBeenCalledWith("/tdee");
});
