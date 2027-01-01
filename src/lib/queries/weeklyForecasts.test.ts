import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/types";
import { selectWeeks, fetchHomeWeeks, fetchWeekHistory } from "./weeklyForecasts";
import { fetchSeasons } from "./seasons";

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));
jest.mock("./seasons", () => ({ fetchSeasons: jest.fn(async () => ({ kind: "ok", data: [] })) }));

const ready = { role: "primary", status: "ready", value: 70, config: {}, version: "v1" };
const row = {
  id: "a", user_id: "owner", mode: "served", cutoff: "2030-01-06T03:00:00Z", origin: "2030-01-06",
  week_start: "2030-01-07", week_end: "2030-01-13", horizon: 7, models: { theta_k: ready },
  representative: true, context: {}, observed_until: null, trained_until: null, definition: "v1",
  input_version: "a", created_at: "2030-01-06T03:01:00Z",
};
const score: Tables<"forecast_week_scores"> = {
  user_id: row.user_id, forecast_id: row.id, week_start: row.week_start, week_end: row.week_end,
  scored_at: "2030-01-14", status: "scored", actual: 71, actual_version: "a",
  revision: 1, valid_days: 7, missing: [], events: [], phase: {},
};

function mockDb(...pages: unknown[]) {
  const chain = { then: (resolve: (value: unknown) => void) => resolve(pages.shift()) };
  for (const name of ["select", "order", "limit", "range", "neq", "eq"]) {
    Object.assign(chain, { [name]: jest.fn(() => chain) });
  }
  (createClient as jest.Mock).mockResolvedValue({ from: () => chain });
}

test("初回提供と最新の採点だけを保持し別所有者を混ぜない", () => {
  const attempt = { ...row, mode: "attempt", cutoff: "2030-01-06T04:00:00Z", id: "b" };
  const [week] = selectWeeks([attempt, { ...row, forecast_week_scores: [{ ...score, revision: 2 }, score] }, attempt]);
  expect(week?.id).toBe("a");
  expect(week?.score?.revision).toBe(2);
  expect(week).not.toHaveProperty("user_id");
  expect(selectWeeks([{ ...row, mode: "preview" }])).toEqual([]);
  expect(() => selectWeeks([row, { ...row, user_id: "other" }])).toThrow();
  expect(() => selectWeeks([{ ...row, forecast_week_scores: [{ ...score, valid_days: 5 }] }])).toThrow();
});

test("複数ページを取り切り、採点取得の失敗を空履歴と区別する", async () => {
  const page = { data: [row], count: 2 };
  mockDb(page, { data: [{ ...row, id: "b", mode: "attempt" }], count: 2 });
  expect(await fetchWeekHistory()).toMatchObject({ kind: "ok", data: { weeks: [{ id: "a" }], scoreError: false } });
  const error = { error: { code: "failure", message: "private" } };
  mockDb(error, { data: [row], count: 1 });
  expect(await fetchWeekHistory()).toMatchObject({ kind: "ok", data: { scoreError: true } });
  mockDb(error, error);
  const failed = await fetchWeekHistory();
  expect(failed.kind).toBe("error");
  expect(JSON.stringify(failed)).not.toContain("private");
});

test("進捗を7回更新した初回確定と、その後の再採点を区別する", async () => {
  const pending = { ...score, revision: 7, status: "pending", actual: null };
  const first = { ...score, revision: 8 };
  const next = { ...score, revision: 10 };
  expect(selectWeeks([{ ...row, forecast_week_scores: [pending, first] }])[0]?.score?.rescored).toBe(false);
  expect(selectWeeks([{ ...row, forecast_week_scores: [pending, first, next] }])[0]?.score?.rescored).toBe(true);
  const page = (latest: typeof score) => ({
    data: [{ ...row, forecast_week_scores: [latest], first_scored: [{ revision: 8 }] }], count: 1,
  });
  mockDb(page(first), page(next));
  expect(await fetchWeekHistory()).toMatchObject({ data: { weeks: [{ score: { revision: 8, rescored: false } }] } });
  const result = await fetchWeekHistory();
  expect(result).toMatchObject({ data: { weeks: [{ score: { revision: 10, rescored: true } }] } });
  expect(JSON.stringify(result)).not.toContain("first_scored");
});

test("未採点の試行の所属だけ補い、シーズン取得失敗を識別する", async () => {
  const pending = { ...row, mode: "attempt", origin: "2024-01-07", week_start: "2024-01-08", week_end: "2024-01-14",
    models: { theta_k: { ...ready, status: "failed", reason: "test" } } };
  const page = { data: [pending], count: 1 };
  mockDb(page, page);
  (fetchSeasons as jest.Mock).mockResolvedValueOnce({ kind: "ok", data: [
    { id: 2, startDate: "2024-01-01", endDate: null, name: "減量", phase: "Cut" },
  ] });
  expect(await fetchWeekHistory()).toMatchObject({ kind: "ok", data: { weeks: [
    { score: null, context: {}, targetPhase: { name: "減量", season_id: 2, unknown: false } },
  ] } });
  (fetchSeasons as jest.Mock).mockResolvedValueOnce({ kind: "error", message: "private" });
  expect(await fetchWeekHistory()).toMatchObject({ kind: "ok", data: { seasonError: true, scoreError: false } });
});

test("最新が保留なら古い成功に置き換えない", async () => {
  const held = { ...row, mode: "attempt", models: { theta_k: {
    role: "primary", version: "v1", status: "held", reason: "stale", config: {},
  } } };
  mockDb({ data: [held] }, { data: [] }, { data: [] });
  expect(await fetchHomeWeeks()).toMatchObject({ kind: "ok", data: [{ primary: { status: "held" } }] });
});
