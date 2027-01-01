import { expect, test, type APIResponse } from "@playwright/test";
import { splitCSVLine } from "../src/lib/utils/csvParser";
import { writeCredentials } from "./smokeEnv";
import { loginForWrite } from "./writeSession";

test.skip(process.env.E2E_WRITE_TESTS !== "true", "一時環境の CSV テストでのみ実行します。");
test.describe.configure({ retries: 0 });

function expectPrivate(response: APIResponse, status: number) {
  expect(response.status()).toBe(status);
  const directives = response.headers()["cache-control"]?.split(/,\s*/);
  expect(directives).toEqual(expect.arrayContaining(["private", "no-store"]));
  expect(directives).not.toContain("public");
}

test("日次・食品・予測 CSV の出力範囲をログイン前後で確認する", async ({ page, baseURL }) => {
  if (!writeCredentials(process.env, baseURL, "E2E_WRITE_TESTS")) throw new Error("隔離環境が必要です。");
  const get = (table: string, range = "") =>
    page.request.get(`/api/export?table=${table}${range}`, { maxRedirects: 0 });
  const foodsUrl = "/api/client-data?resource=food_master&units=1";
  expectPrivate(await page.request.get(foodsUrl), 401);
  expectPrivate(await page.request.get("/api/google-health/status"), 401);
  expectPrivate(await page.request.post("/api/auth/session", { data: {} }), 400);
  for (const table of ["daily_logs", "food_master", "predictions"]) {
    const response = await get(table);
    expectPrivate(response, 401);
    expect(response.headers()["content-disposition"]).toBeUndefined();
    expect(await response.json()).toEqual({ error: "ログインし直してください" });
  }

  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  expectPrivate(await page.request.get(foodsUrl), 200);
  expectPrivate(await page.request.get("/api/client-data"), 400);
  expectPrivate(await get("daily_logs", "&start=invalid"), 400);
  async function csv(table: string, range = "") {
    const response = await get(table, range);
    expectPrivate(response, 200);
    expect(response.headers()["content-type"]).toContain("text/csv");
    const [header, ...rows] = (await response.text()).split(/\r?\n/).map(splitCSVLine);
    expect(header).not.toContain("user_id");
    return { header: header!, rows };
  }

  const daily = await csv("daily_logs", "&start=2020-01-02&end=2020-01-03");
  expect(daily.rows).toHaveLength(1);
  const row = daily.rows[0]!;
  expect(row[0]).toBe("2020-01-02");
  expect(row[daily.header.indexOf("note")]).toBe("本人の記録");
  expect(row[daily.header.indexOf("google_health_step_count")]).toBe("3100");
  const empty = await csv("daily_logs", "&start=2020-01-03&end=2020-01-03");
  expect(empty.header).toEqual(daily.header);
  expect(empty.rows).toHaveLength(0);

  const foods = await csv("food_master");
  const names = foods.rows.map(cells => cells[0]);
  expect(names).toContain("CSV用食品A");
  expect(names).not.toContain("CSV用食品B");
  const own = await client.from("food_master").select("name").eq("user_id", userId);
  expect(own.error).toBeNull();
  expect(names.sort()).toEqual(own.data!.map(food => food.name).sort());

  const predictions = await csv("predictions");
  expect(predictions.header).toEqual(["ds", "yhat", "model_version", "created_at"]);
  const expected = await client.from("predictions").select("ds,yhat,model_version").order("ds");
  expect(expected.error).toBeNull();
  expect(expected.data!.length).toBeGreaterThan(0);
  expect(predictions.rows.map(cells => cells.slice(0, 3))).toEqual(
    expected.data!.map(item => [item.ds, String(item.yhat), item.model_version]),
  );
});
