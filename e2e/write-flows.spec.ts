import { test, expect, type Page } from "@playwright/test";
import { addDaysStr, toJstDateStr } from "../src/lib/utils/date";
import { macroFixture } from "./macroFixture";
import { loginForWrite } from "./writeSession";

// テストデータは run-smoke.mjs がジョブ終了時に一時環境ごと回収する。
test.skip(process.env.E2E_WRITE_TESTS !== "true", "一時環境で保存テストを明示的に有効化してください。");
test.describe.configure({ retries: 0 });
const TEST_LOG_DATE = addDaysStr(toJstDateStr(), -180)!;

async function openLog(page: Page) {
  await page.getByRole("button", { name: /体重・体調|今日の体重を記録/ }).click();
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
  await date.fill(addDaysStr(TEST_LOG_DATE, -1)!);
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
  await page.getByRole("button", { name: /身体情報・活動量/ }).click();
  const age = page.getByRole("region", { name: "身体情報と活動係数" }).getByPlaceholder("30", { exact: true });
  await expect(age).toHaveValue("30");
  await age.fill("31");
  await page.getByRole("button", { name: "身体情報を保存", exact: true }).click();
  await expect(page.getByText("身体情報を保存しました", { exact: true })).toBeVisible();
  const { data, error } = await client.from("settings").select("value_num")
    .eq("user_id", userId).eq("key", "age").single();
  expect(error).toBeNull();
  expect(data).toEqual({ value_num: 31 });
  await page.reload();
  // 通常の入口では再読込後にシーズンが選択される。保存先をもう一度開いて照合する。
  await page.getByRole("button", { name: /身体情報・活動量/ }).click();
  await expect(age).toHaveValue("31");
});
test("同時の追記は同じ操作なら1回、別操作なら競合する", async ({ page, baseURL }) => {
  const { client } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  const date = addDaysStr(toJstDateStr(), -182)!;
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
test("当日の追記、残量、確定をホームと週集計で確認できる", async ({ page, baseURL }, testInfo) => {
  test.setTimeout(90_000);
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  const today = toJstDateStr();
  const iso = (days: number) => addDaysStr(today, days)!;
  const capture = async (name: string) => {
    await page.screenshot({ path: testInfo.outputPath(`p2-${name}.png`) });
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const card = page.getByRole("region", { name: "今日の食事" });
  const start = page.getByRole("region", { name: "今日の記録" });
  await expect(start.getByRole("button", { name: "今日の体重を記録" })).toBeVisible();
  await start.getByRole("link", { name: "設定で摂取目標を入力" }).click();
  await expect(page.getByRole("region", { name: "1日の摂取目標" })).toBeVisible();
  await capture("settings");
  const goals = { target_calories_kcal: 2200, target_protein_g: 152, target_fat_g: 60, target_carbs_g: 263 };
  expect((await client.from("settings").upsert(Object.entries(goals).map(([key, value_num]) => ({
    user_id: userId, key, value_num,
  })))).error).toBeNull();
  expect((await client.from("food_master").insert({
    user_id: userId, name: "チキンと雑穀ごはん", calories: 350, protein: 20, fat: 6, carbs: 54,
  })).error).toBeNull();
  for (let i = -13; i <= 0; i++) {
    const fields = i === 0
      ? { weight: 70.5, calories: 420, protein: 22, fat: 8, carbs: 65, nutrition_status: "draft" }
      : { weight: 70.5, calories: 2100, protein: 150, fat: 60, carbs: 240, nutrition_status: "confirmed" };
    expect((await client.rpc("save_daily_log_with_status", { p_log_date: iso(i), p_fields: fields })).error).toBeNull();
  }
  const started = await client.rpc("start_or_switch_season", {
    p_expected_active_season_id: null, p_expected_active_season_updated_at: null, p_name: "減量期", p_phase: "Cut",
    p_previous_plan_snapshot: null, p_start_date: iso(-13), p_target_date: iso(72), p_target_weight: 70,
  });
  expect(started.error).toBeNull();
  await page.goto("/");
  const trigger = card.getByRole("button", { name: "食事を追記" });
  const dialog = page.getByRole("dialog", { name: "食事・体重ログ入力" });
  const week = page.locator("summary").filter({ hasText: "平均摂取量" });
  const openWeek = async () => {
    if (!(await page.getByText("調整後の試算").isVisible())) await week.click();
  };
  for (const width of [320, 360, 768, 1024, 1440, 390]) {
    await page.setViewportSize({ width, height: width === 1440 ? 960 : width === 320 ? 680 : 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(trigger).toBeInViewport({ ratio: 1 });
    await expect(card.getByText("1,780")).toBeInViewport();
    await expect(card.getByRole("button", { name: "体重・体調" })).toBeInViewport({ ratio: 1 });
    const weight = page.getByRole("region", { name: "体重と目標" });
    if (width >= 1024) {
      const top = await card.getByRole("heading", { name: "今日の食事" }).locator("../..").boundingBox();
      const right = await weight.boundingBox();
      expect(top!.y).toBeCloseTo(right!.y, 0);
      expect(top!.x + top!.width).toBeLessThan(right!.x);
      expect((await trigger.boundingBox())!.y).toBeLessThan(top!.y);
    }
    if (width === 390 || width >= 1024) {
      await expect(week).toBeInViewport({ ratio: 1 });
      const bottom = await page.locator("nav:visible").evaluateAll(nodes => Math.min(innerHeight,
        ...nodes.filter(n => getComputedStyle(n).position === "fixed").map(n => n.getBoundingClientRect().top)));
      expect(await week.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(bottom);
    }
    await capture("home-" + width);
    await expect(card.getByText("残り 130 g")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(week).toContainText("2,100 kcal");
    await expect(week).toContainText("確定6日");
    await expect(page.getByText("調整後の試算")).toBeHidden();
    await week.focus();
    await page.keyboard.press("Enter");
    await expect(week).toBeFocused();
    await expect(page.getByText("調整後の試算")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByText("調整後の試算").scrollIntoViewIfNeeded();
    await capture("nav-" + width);
    await week.click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await trigger.click();
    await expect(dialog.getByPlaceholder("食品名で検索...")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "この日に追記" })).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByPlaceholder("食品名で検索...")).toBeInViewport();
    await dialog.getByRole("button", { name: "チキンと雑穀ごはんを追加" }).click();
    await expect(dialog.getByRole("button", { name: "追記して保存" })).toBeInViewport({ ratio: 1 });
    await dialog.getByRole("button", { name: /内訳/ }).click();
    await expect(dialog.getByRole("region", { name: "設定目標と残量" })).toContainText("残り 1,430 kcal");
    await capture("append-" + width);
    await expect(dialog.getByRole("region", { name: "設定目標と残量" })).toContainText("P 残り 110 g");
    await expect(dialog.getByRole("region", { name: "設定目標と残量" })).toContainText("F 残り 46 g");
    await expect(dialog.getByRole("region", { name: "設定目標と残量" })).toContainText("C 残り 144 g");
    if (width !== 390) {
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "破棄して閉じる" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
  await dialog.getByRole("button", { name: "追記して保存" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card.getByText("1,430")).toBeVisible();
  await expect(card.getByText("残り 110 g")).toBeVisible();
  await openWeek();
  await expect(page.getByText("調整後の試算").locator("..")).toContainText("2,050");
  await expect(page.getByText(/集計6日（確定6日）.*入力中1日は集計外/).first()).toBeVisible();
  await capture("saved");
  await card.getByRole("button", { name: "入力中の食事を確認" }).click();
  await dialog.getByRole("checkbox", { name: "この日の食事を確定" }).check();
  await dialog.getByRole("button", { name: "確定して保存" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card.getByText("確定済み")).toBeVisible();
  await capture("confirmed");
  await expect(page.getByText(/集計6日（確定6日）.*入力中1日は集計外/)).toHaveCount(0);
  await openWeek();
  await expect(page.getByText("集計7日（確定7日）").first()).toBeVisible();
  const { data } = await client.from("daily_logs").select("calories,protein,fat,carbs,nutrition_status").eq("log_date", today).single();
  expect(data).toEqual({ calories: 770, protein: 42, fat: 14, carbs: 119, nutrition_status: "confirmed" });
  const opener = page.getByRole("button", { name: /カレンダーを開く/ });
  await opener.click();
  const yesterday = iso(-1);
  if (yesterday.slice(0, 7) !== today.slice(0, 7)) await page.getByRole("button", { name: "前月", exact: true }).click();
  const selected = page.locator(`[data-calendar-date="${yesterday}"]`);
  await selected.click();
  const edit = page.getByRole("button", { name: "この日を編集" });
  await edit.click();
  await expect(dialog.getByLabel("日付", { exact: true })).toHaveValue(yesterday);
  const weight = dialog.getByLabel("体重 (kg)", { exact: true });
  await expect(weight).toHaveValue("70.5");
  await weight.fill("70.6");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect(selected).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: /日の記録|）の記録/ }).getByText("70.6 kg")).toBeVisible();
  await expect(card.getByText("1,430")).toBeVisible();
  await page.getByRole("button", { name: "カレンダーを閉じる" }).click();
  await expect(opener).toBeFocused();
  await page.goto("/macro");
  await expect(page.getByRole("group", { name: "カロリーの1日平均" }).locator("strong")).toContainText("1,910");
  await capture("macro");

  // このテストで開始した減量期を使い、追加の書き込みなしで履歴を確認する。
  await page.goto("/history");
  await expect(page.getByRole("heading", { name: "シーズン比較", level: 1 })).toBeVisible();
  const list = page.getByRole("heading", { name: /シーズン一覧/, level: 2 }).getByRole("button");
  const monthly = page.getByRole("heading", { name: /月次計画と実績/ });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    await expect(list).toHaveAttribute("aria-expanded", "false");
    await list.click();
    await expect(list).toHaveAttribute("aria-expanded", "true");
    await expect(monthly).toBeVisible();
    await list.press("Enter");
    await expect(list).toHaveAttribute("aria-expanded", "false");
    await expect(monthly).toBeHidden();
  }
});
test("栄養の共通例をPC・スマホで閲覧しても保存値は変わらない", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  // ホームの保存シナリオが使う直近の記録から十分離れた過去の週を利用する。
  const end = addDaysStr(toJstDateStr(), -84)!;
  const yesterday = addDaysStr(end, -1)!;
  const goals = { target_calories_kcal: 2200, target_protein_g: 160, target_fat_g: 60, target_carbs_g: 255 };
  expect((await client.from("settings").upsert(Object.entries(goals).map(([key, value_num]) => ({
    key, user_id: userId, value_num,
  })))).error).toBeNull();
  for (const { log_date, nutrition_status, ...values } of macroFixture(end)) {
    const { error } = nutrition_status === null
      ? await client.rpc("save_daily_log_partial", { p_log_date: log_date, p_fields: values })
      : await client.rpc("save_daily_log_with_status", { p_log_date: log_date, p_fields: { ...values, nutrition_status } });
    expect(error).toBeNull();
  }
  const read = async () => {
    const { data, error } = await client.from("daily_logs")
      .select("log_date,weight,calories,protein,fat,carbs,nutrition_status,nutrition_revision")
      .eq("user_id", userId).gte("log_date", addDaysStr(end, -14)!).lte("log_date", end).order("log_date");
    expect(error).toBeNull();
    expect(data).toHaveLength(15);
    return data;
  };
  const before = await read();
  const main = page.getByRole("main");
  const average = main.getByRole("group", { name: "カロリーの1日平均" });
  const trend = main.getByRole("region", { name: "摂取量の推移" });
  const detail = main.getByRole("region", { name: "選択日の栄養内訳" });
  const button = (name: string) => main.getByRole("button", { name, exact: true });
  for (const [width, height] of [[1440, 960], [1024, 768], [390, 844], [375, 812]] as const) {
    const mobile = width < 768;
    await page.setViewportSize({ width, height });
    await page.goto(`/macro?end=${end}`);
    await expect(average).toContainText("2,028");
    await expect(average).toContainText("−172 kcal");
    await expect(main.getByRole("group", { name: "タンパク質の1日平均" })).toContainText("140 g");
    await expect(main.getByRole("group", { name: "脂質の1日平均" })).toContainText("64.3 g");
    await expect(main.getByRole("group", { name: "炭水化物の1日平均" })).toContainText("219.3 g");
    await expect(trend.getByText("目標 2,200 kcal")).toBeVisible();
    // 途中に欠測日があっても、入力中の棒だけが斜線になる。
    await expect(trend.locator('rect[fill^="url"]')).toHaveCount(1);
    await expect(button("日別の内訳")).toHaveAttribute("aria-expanded", "false");
    await expect(detail).toHaveCount(0);
    await expect(main.getByRole("link", { name: /食事|記録|編集|確定/ })).toHaveCount(0);
    const values = (await main.innerText()).match(/[+−]?\d[\d,]*(?:\.\d+)?\s*(?:kcal|kg|g|%)/g);
    expect(values).toHaveLength(mobile ? 9 : 12);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const bottom = await page.locator("nav:visible").evaluateAll(nodes => Math.min(innerHeight,
      ...nodes.filter(n => getComputedStyle(n).position === "fixed").map(n => n.getBoundingClientRect().top)));
    expect(await trend.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(bottom);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width !== 390 && width !== 1440) continue;

    await main.getByRole("link", { name: "前の7日間" }).click();
    await expect(average).toContainText("2,000");
    await main.getByRole("link", { name: "次の7日間" }).click();
    await expect(average).toContainText("2,028");
    if (mobile) await main.getByRole("combobox", { name: "平均の比較対象" }).selectOption("前7日比");
    else await button("前7日比").click();
    await expect(average).toContainText("+28 kcal");
    await button("集計の詳細").click();
    await expect(main.getByText(/対象4日、PFC由来は平均2,015/)).toBeVisible();
    await button("集計の詳細").click();
    if (mobile) await button("PFCバランス").click();
    await expect(main.getByLabel("PFCの熱量比")).toContainText("28%");
    if (mobile) await button("PFCバランス").click();
    await main.getByLabel("推移と日別内訳の期間").selectOption("14");
    await main.getByLabel("推移を表示する指標").selectOption("fat");
    await expect(trend.locator(`#macro-bar-${yesterday}`)).toHaveAccessibleDescription("脂質 75 g");
    await expect(trend.locator(`#macro-bar-${yesterday}`)).toHaveAttribute("title", "脂質 75 g");
    await trend.locator(`#macro-bar-${yesterday}`).click();
    await expect(detail).toContainText("目標差 +15 g");
    await main.getByLabel("推移を表示する指標").selectOption("calories");
    await button("翌日").click();
    await expect(detail).toContainText("入力中（週集計外）");
    await expect(detail).toContainText("目標まで 1,580 kcal");
    await button("選択日の詳細を閉じる").click();
    await expect(trend.locator(`#macro-bar-${end}`)).toBeFocused();
    await button("日別の内訳").click();
    await main.getByLabel("日別の絞り込み").selectOption("入力中");
    await expect(main.getByRole("table")).toContainText("620 kcal");
    await button("絞り込みを解除").click();
    await main.locator(`#macro-row-${yesterday}`).click();
    await expect(detail).toContainText("2,043 kcal");
    await expect(trend.locator(`#macro-bar-${yesterday}`)).toHaveAttribute("aria-pressed", "true");
    await main.getByRole("link", { name: "直近へ" }).click();
    await expect(button("次の7日間")).toBeDisabled();
    await expect(detail).toHaveCount(0);
  }
  expect(await read()).toEqual(before);
});
