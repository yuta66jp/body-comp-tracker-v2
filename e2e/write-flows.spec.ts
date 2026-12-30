import { test, expect, type Page } from "@playwright/test";
import { loginForWrite } from "./writeSession";

// テストデータは run-smoke.mjs がジョブ終了時に一時環境ごと回収する。
test.skip(process.env.E2E_WRITE_TESTS !== "true", "一時環境で保存テストを明示的に有効化してください。");
test.describe.configure({ retries: 0 });
const TEST_LOG_DATE = "2099-12-31";

async function openLog(page: Page) {
  await page.getByRole("button", { name: "食事・体重を記録する" }).click();
  const dialog = page.getByRole("dialog", { name: "食事・体重ログ入力" });
  await dialog.getByLabel("日付", { exact: true }).fill(TEST_LOG_DATE);
  return dialog;
}

test("記録ダイアログで保存した体重がDBと再読込後の画面で一致する", async ({ page, baseURL }) => {
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  const readWeight = async () => {
    const { data, error } = await client.from("daily_logs").select("weight")
      .eq("user_id", userId).eq("log_date", TEST_LOG_DATE).maybeSingle();
    expect(error).toBeNull();
    return data;
  };
  expect(await readWeight()).toBeNull();
  const dialog = await openLog(page);
  const date = dialog.getByLabel("日付", { exact: true });
  const weight = dialog.getByLabel("体重 (kg)", { exact: true });
  await weight.fill("65.4");
  await date.fill("2099-12-30");
  const confirm = page.getByRole("dialog", { name: "未保存の入力の確認" });
  await expect(confirm).toBeVisible();
  await expect(date).toHaveValue(TEST_LOG_DATE);
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(weight).toHaveValue("65.4");
  await dialog.getByRole("button", { name: "日付をクリア" }).click();
  await confirm.getByRole("button", { name: "編集を続ける" }).click();
  await expect(date).toHaveValue(TEST_LOG_DATE);
  await expect(weight).toHaveValue("65.4");
  expect(await readWeight()).toBeNull();
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await readWeight()).toEqual({ weight: 65.4 });
  await page.reload();
  const reopened = await openLog(page);
  await expect(reopened.getByLabel("体重 (kg)", { exact: true })).toHaveValue("65.4");
});

test("年齢の変更がDBと再読込後の設定に反映される", async ({ page, baseURL }) => {
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  await page.goto("/settings");
  const age = page.getByRole("region", { name: "目標・身体情報" }).getByPlaceholder("30", { exact: true });
  await expect(age).toHaveValue("30");
  await age.fill("31");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("保存しました", { exact: true })).toBeVisible();
  const { data, error } = await client.from("settings").select("value_num")
    .eq("user_id", userId).eq("key", "age").single();
  expect(error).toBeNull();
  expect(data).toEqual({ value_num: 31 });
  await page.reload();
  await expect(age).toHaveValue("31");
});
test("同時の追記は同じ操作なら1回、別操作なら競合する", async ({ page, baseURL }) => {
  const { client } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  const date = "2098-03-30";
  const start = await client.rpc("save_daily_log_partial", {
    p_log_date: date, p_fields: { weight: 70, calories: 420, protein: 22, fat: 8, carbs: 65 },
  });
  expect(start.error).toBeNull();
  const read = async () => {
    const { data, error } = await client.from("daily_logs").select("nutrition_revision,calories,protein,fat,carbs")
      .eq("log_date", date).single();
    expect(error).toBeNull();
    return data!;
  };
  const first = await read();
  const append = (revision: string, id = crypto.randomUUID()) => client.rpc("save_daily_nutrition_once", {
    p_mode: "append", p_log_date: date, p_fields: { calories: 350, protein: 20, fat: 6, carbs: 54 },
    p_request_id: id, p_expected_revision: revision,
  });
  const request = crypto.randomUUID();
  const same = await Promise.all([append(first.nutrition_revision, request), append(first.nutrition_revision, request)]);
  expect(same.map(r => r.data).sort()).toEqual(["already_applied", "applied"]);
  const after = await read();
  expect(after).toMatchObject({ calories: 770, protein: 42, fat: 14, carbs: 119 });
  const different = await Promise.all([append(after.nutrition_revision), append(after.nutrition_revision)]);
  expect(different.map(r => r.data ?? r.error?.message).sort()).toEqual(["applied", "nutrition_conflict"]);
  expect((await append(first.nutrition_revision, request)).data).toBe("already_applied");
  expect((await read()).calories).toBe(1120);
});
