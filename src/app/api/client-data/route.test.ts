jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(),
  getCurrentUser: jest.fn(),
}));
jest.mock("@/lib/queries/recipes", () => ({ fetchRecipes: jest.fn() }));

import { NextRequest } from "next/server";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { GET } from "./route";
import { fetchRecipes } from "@/lib/queries/recipes";
import { TEST_RECIPE } from "@/test/recipeFixtures";

const mockCreateClient = createClient as jest.Mock;
const mockGetCurrentUser = getCurrentUser as jest.Mock;

function makeRequest(params: Record<string, string>): NextRequest {
  const url = new URL("http://localhost/api/client-data");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new NextRequest(url.toString());
}

function queryResult<T>(data: T) {
  return Promise.resolve({ data, error: null });
}

describe("GET /api/client-data", () => {
  beforeEach(() => {
    mockCreateClient.mockReset();
    mockGetCurrentUser.mockReset();
  });

  it("returns 401 when unauthenticated", async () => {
    mockGetCurrentUser.mockResolvedValue(null);

    const response = await GET(makeRequest({ resource: "daily_logs" }));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "ログインし直してください" });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("例外が起きた場合も固定のメッセージだけを返す", async () => {
    mockGetCurrentUser.mockRejectedValueOnce(new Error("internal-detail"));
    const response = await GET(makeRequest({ resource: "food_master" }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "データを取得できませんでした。時間をおいて再試行してください。" });
  });

  it("rejects unknown resources", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id", email: "owner@example.com" });

    const response = await GET(makeRequest({ resource: "settings" }));

    expect(response.status).toBe(400);
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("料理も未認証なら取得しない", async () => {
    mockGetCurrentUser.mockResolvedValue(null);
    (fetchRecipes as jest.Mock).mockClear();
    expect((await GET(makeRequest({ resource: "recipe_master" }))).status).toBe(401);
    expect(fetchRecipes).not.toHaveBeenCalled();
  });

  it.each([
    [{ kind: "ok", data: [TEST_RECIPE] }, 200],
    [{ kind: "error", message: "取得失敗" }, 500],
  ])("料理の取得結果をAPIに反映する", async (result, status) => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    (fetchRecipes as jest.Mock).mockResolvedValue(result);
    const response = await GET(makeRequest({ resource: "recipe_master" }));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(status === 200 ? { data: [TEST_RECIPE] } : { error: "データを取得できませんでした。時間をおいて再試行してください。" });
  });

  it.each(["food_master", "menu_master", "recipe_master"])("旧画面にはmLを含む%sを渡さない", async resource => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    const drink = { name: "飲料", unit: "mL" };
    const rows = resource === "menu_master" ? [{ name: "セット", recipe: [drink] }] : [drink];
    mockCreateClient.mockResolvedValue({ from: () => ({ select: () => ({ order: () => queryResult(rows) }) }) });
    (fetchRecipes as jest.Mock).mockResolvedValue({ kind: "ok", data: [{ ...TEST_RECIPE, ingredients: [drink] }] });
    const legacy = await GET(makeRequest({ resource }));
    expect(legacy.status).toBe(409);
    expect(await legacy.json()).not.toHaveProperty("data");
    const current = await GET(makeRequest({ resource, units: "1" }));
    expect(current.status).toBe(200);
    expect(JSON.stringify((await current.json()).data)).toContain("mL");
  });

  it("fetches recent daily logs through the server Supabase client", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id", email: "owner@example.com" });
    const limit = jest.fn().mockReturnValue(queryResult([{ log_date: "2026-04-26", calories: 420, nutrition_status: "draft" }]));
    const order = jest.fn().mockReturnValue({ limit });
    const select = jest.fn().mockReturnValue({ order });
    const from = jest.fn().mockReturnValue({ select });
    mockCreateClient.mockResolvedValue({ from });

    const response = await GET(makeRequest({ resource: "daily_logs" }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(from).toHaveBeenCalledWith("daily_logs");
    expect(select).toHaveBeenCalledWith("*");
    expect(order).toHaveBeenCalledWith("log_date", { ascending: false });
    expect(limit).toHaveBeenCalledWith(200);
    expect(body.data).toEqual([{ log_date: "2026-04-26", calories: 420, nutrition_status: "draft" }]);
  });

  it("fetches one daily log when date is specified", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id", email: "owner@example.com" });
    const limit = jest.fn().mockReturnValue(queryResult([{ log_date: "2024-01-01", calories: 420, nutrition_status: "confirmed" }]));
    const eq = jest.fn().mockReturnValue({ limit });
    const select = jest.fn().mockReturnValue({ eq });
    const from = jest.fn().mockReturnValue({ select });
    mockCreateClient.mockResolvedValue({ from });

    const response = await GET(makeRequest({ resource: "daily_logs", date: "2024-01-01" }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(from).toHaveBeenCalledWith("daily_logs");
    expect(select).toHaveBeenCalledWith("*");
    expect(eq).toHaveBeenCalledWith("log_date", "2024-01-01");
    expect(limit).toHaveBeenCalledWith(1);
    expect(body.data).toEqual({ log_date: "2024-01-01", calories: 420, nutrition_status: "confirmed" });
  });

  it("returns null when date-specified daily log is not found", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id", email: "owner@example.com" });
    const limit = jest.fn().mockReturnValue(queryResult([]));
    const eq = jest.fn().mockReturnValue({ limit });
    const select = jest.fn().mockReturnValue({ eq });
    const from = jest.fn().mockReturnValue({ select });
    mockCreateClient.mockResolvedValue({ from });

    const response = await GET(makeRequest({ resource: "daily_logs", date: "2024-01-01" }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data).toBeNull();
  });

  it("rejects invalid date for date-specified daily log", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id", email: "owner@example.com" });
    mockCreateClient.mockResolvedValue({ from: jest.fn() });

    const response = await GET(makeRequest({ resource: "daily_logs", date: "2024/01/01" }));

    expect(response.status).toBe(400);
  });

  it("照合の最終ページまで取得し、途中失敗時は日付の一部を返さない", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id" });
    const first = { data: [{ log_date: "2026-04-01" }], count: 2, error: null };
    const last = { data: [{ log_date: "2026-04-02" }], count: 2, error: null };
    const range = jest.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(last)
      .mockResolvedValueOnce(first).mockResolvedValueOnce({ error: { message: "offline" } });
    const query = { select: jest.fn().mockReturnThis(), gte: jest.fn().mockReturnThis(), lte: jest.fn().mockReturnThis(), order: jest.fn().mockReturnThis(), range };
    mockCreateClient.mockResolvedValue({ from: () => query });
    const request = () => GET(makeRequest({ resource: "daily_log_dates", start: "2026-04-01", end: "2026-04-02" }));
    expect(await (await request()).json()).toEqual({ data: [...first.data, ...last.data] });
    expect(query.select).toHaveBeenCalledWith("log_date,nutrition_status", { count: "exact" });
    expect(query.order).toHaveBeenCalledWith("log_date", { ascending: true });
    const failure = await request();
    expect(failure.status).toBe(500);
    expect(await failure.json()).toEqual({ error: "データを取得できませんでした。時間をおいて再試行してください。" });
  });

  it("validates date range for daily_log_dates", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: "user-id", email: "owner@example.com" });

    const response = await GET(makeRequest({
      resource: "daily_log_dates",
      start: "2026/04/01",
      end: "2026-04-26",
    }));

    expect(response.status).toBe(400);
    expect(mockCreateClient).toHaveBeenCalled();
  });
});
