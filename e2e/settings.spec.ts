import { expect, test, type Locator, type Page } from "@playwright/test";
import { addDaysStr, toJstDateStr } from "../src/lib/utils/date";
import { loginForWrite } from "./writeSession";

test.skip(process.env.E2E_WRITE_TESTS !== "true", "専用の一時環境でのみ実行します。");
test.describe.configure({ retries: 0, timeout: 90_000 });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const menu = (page: Page, id: string) => page.locator("#menu-" + id);
const goal = (page: Page) => page.getByRole("region", { name: "月別目標" });

// 元の検査と独立に、同じ描画時点の DOM を集計する。テキストや入力値は戻さない。
async function recordMonthlyGoalCounts(page: Page, label: string, error: unknown) {
  const counts = await page.evaluate(month => {
    const tables = [...document.querySelectorAll('section[aria-label="月別目標"] table')];
    const rows = tables.flatMap(table => [...table.querySelectorAll("tbody tr")])
      .filter(row => row.querySelector("td")?.textContent?.includes(month));
    const badges = tables.flatMap(table => [...table.querySelectorAll("span")])
      .filter(span => span.textContent?.trim() === "今月");
    const inputs = rows.flatMap(row => [...row.querySelectorAll('input[type="number"]')]);
    const panel = document.getElementById("panel-season");
    const controls = [...document.querySelectorAll("button")].filter(el => el.textContent?.includes("手動設定をすべて解除"));
    const parents: Element[] = [];
    for (let el: Element | null = tables[0] ?? null; el; el = el.parentElement) parents.push(el);
    const blocked = parents.find(el => getComputedStyle(el).display === "none");
    const visible = (el: Element | null) => Number(!!el?.checkVisibility({ visibilityProperty: true }));
    return [tables, rows, badges, inputs].flatMap(items => [
      items.length, items.filter(el => el.checkVisibility({ visibilityProperty: true })).length,
    ]).concat([
      Number(location.pathname === "/settings"), Number(location.hash === "#settings-season"), visible(document.querySelector("#menu-season")),
      Number(document.querySelector("#menu-season")?.getAttribute("aria-current") === "page"), visible(panel),
      visible(controls[0] ?? null), parents.indexOf(blocked!) + 1, Number(blocked?.classList.contains("hidden") ?? false),
      Number(blocked?.matches("main") ?? false), Number(blocked?.matches("fieldset") ?? false), Number(blocked === panel),
      Number(blocked instanceof HTMLElement && blocked.style.display === "none"),
      document.querySelectorAll("main").length, [...document.querySelectorAll("main")].filter(visible).length,
      Number(!!tables[0]?.closest("[hidden]")), Number(document.hidden), Number(innerWidth >= 768),
    ]);
  }, label);
  const [year, month] = toJstDateStr().split("-").map(Number);
  const actual = (error as { matcherResult?: { actual?: unknown } })?.matcherResult?.actual;
  const received = typeof actual === "number" && Number.isSafeInteger(actual) ? actual : -1;
  test.info().annotations.push({
    type: "monthly-goal-counts",
    description: [received, Number(label === `${year}年${month}月`), ...counts].join(" "),
  });
}

async function fits(page: Page, panel: Locator) {
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}

// 下部ナビや固定ヘッダーの裏に隠れていないことも確認する。
async function reachable(control: Locator) {
  await control.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(control).toBeInViewport({ ratio: 1 });
  await expect.poll(() => control.evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  })).toBe(true);
}

test.describe("一覧と詳細", () => {
  test.use({ hasTouch: true, colorScheme: "light" });
  test("6項目、履歴、月別の可読幅とテーマを画面サイズを変えながら確認する", async ({ page, baseURL }) => {
    await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings");
    const list = page.getByRole("navigation", { name: "設定項目" });
    await expect(list.getByRole("button")).toHaveCount(6);
    for (const entry of await list.getByRole("button").all()) {
      await expect(entry).toBeInViewport({ ratio: 1 });
    }
    await reachable(menu(page, "data"));
    await menu(page, "theme").tap();
    await expect(page.locator("#detail-theme")).toBeFocused();
    await page.getByRole("radio", { name: "ライト" }).check();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.goBack();
    await expect(menu(page, "theme")).toBeFocused();
    await expect(menu(page, "theme")).toContainText("ダーク");
    await page.goForward();
    await expect(page.getByRole("radio", { name: "ダーク" })).toBeChecked();
    await button(page, "設定一覧に戻る").tap();
    await menu(page, "season").tap();
    await button(page, "月別目標を編集").tap();
    for (const [width, height] of [[1440, 960], [1024, 768], [768, 900], [640, 840],
      [430, 900], [390, 844], [375, 812], [320, 680]] as const) {
      await page.setViewportSize({ width, height });
      if (width >= 768) {
        await expect(list).toBeVisible();
        expect((await list.boundingBox())!.x).toBeLessThan((await goal(page).boundingBox())!.x);
      } else {
        await expect(list).toBeHidden();
      }
      await fits(page, goal(page));
      await fits(page, goal(page).getByRole("table"));
      await reachable(button(page, "閉じる"));
    }
    await button(page, "閉じる").tap();
    await button(page, "設定一覧に戻る").tap();
    await menu(page, "profile").tap();
    // 詳細への移動に伴うフォーカスとスクロールの後に、キーボード表示相当の高さにする。
    await expect(page.locator("#detail-profile")).toBeFocused();
    await page.setViewportSize({ width: 375, height: 450 });
    await page.locator("#setting-age").fill("32");
    await reachable(button(page, "身体情報を保存"));
    await page.reload();
    await expect(page.locator("#setting-age")).toBeVisible();
    await expect(page.locator("#setting-age")).toHaveValue("31");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addStyleTag({ content: "html { font-size: 200% !important }" });
    await fits(page, page.locator("#panel-profile"));
  });
});

test("従来の直リンクから摂取目標だけを保存して身体情報の下書きと反映先を照合する", async ({ page, baseURL }) => {
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  const inputs = { age: 30, target_calories_kcal: 2200, target_protein_g: 150, target_fat_g: 60, target_carbs_g: 265 };
  expect((await client.from("settings").upsert(Object.entries(inputs).map(([key, value_num]) => ({
    user_id: userId, key, value_num,
  })))).error).toBeNull();
  const age = page.locator("#setting-age");
  const calories = page.locator("#setting-target_calories_kcal");
  await page.goto("/settings#settings-heading-macro");
  await expect(calories).toBeVisible();
  await expect(calories).toHaveValue("2200");
  await expect(page.locator("#panel-macro")).toContainText("2200 kcal");
  await menu(page, "profile").click();
  await expect(age).toHaveValue("30");
  await age.fill("31");
  await menu(page, "macro").click();
  await calories.fill("2301");
  await expect(page.getByText(/101 kcal多く/)).toBeVisible();
  await calories.fill("2300");
  await expect(page.getByText(/kcal多く/)).toHaveCount(0);
  await button(page, "摂取目標を保存").click();
  await expect(page.getByText("摂取目標を保存しました", { exact: true })).toBeVisible();
  const read = async () => {
    const { data, error } = await client.from("settings").select("key,value_num")
      .eq("user_id", userId).in("key", ["age", "target_calories_kcal"]);
    expect(error).toBeNull();
    return Object.fromEntries(data!.map(row => [row.key, row.value_num]));
  };
  expect(await read()).toEqual({ age: 30, target_calories_kcal: 2300 });
  await menu(page, "profile").click();
  await expect(age).toHaveValue("31");
  await button(page, "身体情報を保存").click();
  await expect(page.getByText("身体情報を保存しました", { exact: true })).toBeVisible();
  expect(await read()).toEqual({ age: 31, target_calories_kcal: 2300 });
  await page.reload();
  await expect(age).toBeVisible();
  await expect(age).toHaveValue("31");
  await menu(page, "macro").click();
  await expect(calories).toHaveValue("2300");
  await page.goto("/");
  await expect(page.getByRole("region", { name: "今日の食事" })).toContainText("1,680");
  await page.goto("/macro");
  await expect(page.getByRole("region", { name: "摂取量の推移" })).toContainText("目標 2,300 kcal");
});

test("月別のTab移動・個別解除・全解除・下書きの復帰と目標日短縮を検証する", async ({ page, baseURL }) => {
  // write-flows で開始した、今日から72日後を最終日にする架空の減量期を使用する。
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  const read = async () => {
    const { data, error } = await client.from("seasons").select("target_date,target_weight,monthly_plan_overrides")
      .eq("user_id", userId).eq("status", "active").single();
    expect(error).toBeNull();
    return data!;
  };
  const before = await read();
  expect(before.monthly_plan_overrides).toEqual([]);
  await page.setViewportSize({ width: 1024, height: 768 });
  const net = [0, 0, 0, 0, 0, 0];
  page.on("request", req => {
    if (req.method() === "PATCH") net[0]!++;
    if (req.headers().rsc) net[1]!++;
  });
  page.on("requestfinished", req => {
    if (req.method() === "PATCH") net[2]!++;
    if (req.headers().rsc) net[3]!++;
  });
  page.on("pageerror", () => net[4]!++);
  page.on("framenavigated", () => net[5]!++);
  // #1314 の切り分け専用。各試行で設定ページを開き直し、最初の失敗で終了する。
  for (let i = 0; i < 12; i++) {
    await page.goto("/settings#settings-season");
    await expect(page.locator("#detail-season")).toBeFocused();
    const [year, month] = toJstDateStr().split("-").map(Number);
    const label = `${year}年${month}月`;
    const table = goal(page).getByRole("table");
    const currentRow = table.getByRole("row").filter({ hasText: label });
    await expect(table).toBeVisible();
    await expect(currentRow).toHaveCount(1);
    await expect(currentRow.getByText("今月", { exact: true })).toBeVisible();
    const edit = button(page, "月別目標を編集");
    await edit.focus();
    await expect(edit).toBeFocused();
    await edit.press("Enter");
    await expect(edit).toBeHidden();
    await expect(button(page, "手動設定をすべて解除")).toBeVisible();
    try {
      await expect(table.getByText("今月", { exact: true })).toHaveCount(1);
    } catch (error) {
      test.info().annotations.push({type:"monthly-goal-network",description:net.join(" ")});
      await recordMonthlyGoalCounts(page, label, error).catch(() => {});
      throw error;
    }
    await expect(currentRow).toHaveCount(1);
    await expect(currentRow.getByText("今月", { exact: true })).toBeVisible();
    await expect(currentRow.getByText(label, { exact: true })).toBeVisible();
    const currentMonth = currentRow.getByRole("spinbutton");
    await expect(currentMonth).toHaveCount(1);
    await expect(currentMonth).toHaveAccessibleName(`${label} 目標体重`);
    await expect(currentMonth).toBeVisible();
    await expect(currentMonth).toBeEditable();
    const release = goal(page).getByRole("button", { name: /手動設定を解除$/ });
    await currentMonth.focus();
    await expect(currentMonth).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(release).toHaveCount(0);
    await expect(button(page, "月別目標を保存")).toBeHidden();
    await page.goto("/");
  }
  await page.goto("/settings#settings-season");
  await expect(page.locator("#detail-season")).toBeFocused();
  const [year, month] = toJstDateStr().split("-").map(Number);
  const label = `${year}年${month}月`;
  const table = goal(page).getByRole("table");
  const currentRow = table.getByRole("row").filter({ hasText: label });
  await expect(table).toBeVisible();
  await expect(currentRow).toHaveCount(1);
  await expect(currentRow.getByText("今月", { exact: true })).toBeVisible();
  const edit = button(page, "月別目標を編集");
  await edit.focus();
  await expect(edit).toBeFocused();
  await edit.press("Enter");
  await expect(edit).toBeHidden();
  await expect(button(page, "手動設定をすべて解除")).toBeVisible();
  try {
    await expect(table.getByText("今月", { exact: true })).toHaveCount(1);
  } catch (error) {
    test.info().annotations.push({type:"monthly-goal-network",description:net.join(" ")});
    await recordMonthlyGoalCounts(page, label, error).catch(() => {});
    throw error;
  }
  await expect(currentRow).toHaveCount(1);
  await expect(currentRow.getByText("今月", { exact: true })).toBeVisible();
  await expect(currentRow.getByText(label, { exact: true })).toBeVisible();
  const currentMonth = currentRow.getByRole("spinbutton");
  await expect(currentMonth).toHaveCount(1);
  await expect(currentMonth).toHaveAccessibleName(`${label} 目標体重`);
  await expect(currentMonth).toBeVisible();
  await expect(currentMonth).toBeEditable();
  const release = goal(page).getByRole("button", { name: /手動設定を解除$/ });
  await currentMonth.focus();
  await expect(currentMonth).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(release).toHaveCount(0);
  await expect(button(page, "月別目標を保存")).toBeHidden();
  await currentMonth.fill("71.1");
  await currentMonth.press("Tab");
  await expect(release).toHaveCount(1);
  const draftAge = page.locator("#setting-age");
  const leaveDraft = async () => {
    await menu(page, "profile").click();
    await expect(page.locator("#detail-profile")).toBeFocused();
    await draftAge.fill("33");
    await menu(page, "season").click();
    await expect(page.locator("#detail-season")).toBeFocused();
  };
  await leaveDraft();
  await expect(currentMonth).toHaveValue("71.1");
  await release.click();
  await expect(release).toHaveCount(0);
  const pin = goal(page).getByRole("button", { name: /この値で固定$/ }).last();
  await pin.click();
  await expect(release).toHaveCount(1);
  await expect(button(page, "手動設定をすべて解除")).toBeEnabled();
  await button(page, "手動設定をすべて解除").click();
  await button(page, "自動に戻す").click();
  await expect(release).toHaveCount(0);
  expect(await read()).toEqual(before);
  await pin.click();
  await expect(release).toHaveCount(1);
  await expect(button(page, "月別目標を保存")).toBeEnabled();
  await button(page, "月別目標を保存").click();
  await expect(page.getByText("月別目標を保存しました", { exact: true })).toBeVisible();
  const saved = await read();
  expect(saved.monthly_plan_overrides).toHaveLength(1);
  await expect(goal(page).getByText("手動", { exact: true })).toHaveCount(1);
  await expect(button(page, "月別目標を編集")).toBeVisible();
  await expect(menu(page, "season")).not.toContainText("未保存の変更あり");
  await menu(page, "profile").click();
  await expect(page.locator("#detail-profile")).toBeFocused();
  await expect(draftAge).toHaveValue("33");

  // 画面の下書きとDBの保存値を区別し、保存済みの月別計画を読み直して次の変更を始める。
  await page.reload();
  await expect(page.locator("#detail-profile")).toBeFocused();
  await expect(draftAge).toHaveValue("31");
  await menu(page, "season").click();
  await expect(page.locator("#detail-season")).toBeFocused();
  await expect(goal(page).getByText("手動", { exact: true })).toHaveCount(1);
  await leaveDraft();
  await expect(button(page, "目標を変更")).toBeEnabled();
  await button(page, "目標を変更").click();
  await expect(page.getByLabel("変更後の目標日")).toBeEditable();
  // 翌月を最終月にすると、翌月以降の手動設定は解除対象になる。
  const date = new Date(Date.UTC(year!, month!, 25)).toISOString().slice(0, 10);
  await page.getByLabel("変更後の目標日").fill(date);
  await page.getByLabel("変更後の目標体重").fill("69.5");
  await button(page, "変更内容を確認").click();
  await expect(page.getByText(/保存時に解除される手動設定/)).toBeVisible();
  await button(page, "戻る").click();
  expect(await read()).toEqual(saved);
  await button(page, "変更内容を確認").click();
  await expect(button(page, "目標変更を確定")).toBeEnabled();
  await button(page, "目標変更を確定").click();
  await expect(page.getByText("目標を更新しました", { exact: true })).toBeVisible();
  expect(await read()).toEqual({ target_date: date, target_weight: 69.5, monthly_plan_overrides: [] });
  await expect(goal(page).getByText("手動", { exact: true })).toHaveCount(0);
  await expect(goal(page).getByText("69.5 kg", { exact: true }).last()).toBeVisible();
  await menu(page, "profile").click();
  await expect(page.locator("#setting-age")).toHaveValue("33");
  await page.goto("/");
  await expect(page.getByRole("region", { name: "体重と目標" })).toContainText("目標 69.5 kg");
});

test("認可からの復帰とCSVの期間・上書き確認をスマホ幅で行う", async ({ page, baseURL }) => {
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/settings?google_health=cancelled");
  await expect(page.getByText(/連携手続きをキャンセルしました/)).toBeVisible();
  await expect(page).toHaveURL(/settings#settings-health$/);
  await button(page, "設定一覧に戻る").click();
  await menu(page, "data").click();
  await page.locator("#records-output").click();
  const today = toJstDateStr();
  await page.getByLabel("開始日", { exact: true }).fill(today);
  const end = page.getByLabel("終了日", { exact: true });
  await end.fill(addDaysStr(today, -1)!);
  await button(page, "書き出し内容を確認").click();
  await expect(end).toBeFocused();
  await expect(page.getByText(/終了日は開始日以降/)).toBeVisible();
  await end.fill(today);
  await button(page, "書き出し内容を確認").click();
  const download = page.waitForEvent("download");
  await button(page, "CSVを書き出す").click();
  expect(await (await download).failure()).toBeNull();
  await page.locator("#records-back").click();
  await page.locator("#records-input").click();
  // TDEEや食事記録のシナリオで利用する期間と重ならない3日間を使う。
  const existing = addDaysStr(today, -1000)!;
  const next = addDaysStr(existing, 1)!;
  const dates = [existing, next, addDaysStr(existing, 2)!];
  expect((await client.rpc("save_daily_log_partial", {
    p_log_date: existing, p_fields: { weight: 72 },
  })).error).toBeNull();
  const read = async () => {
    const { data, error } = await client.from("daily_logs").select("log_date,weight,calories,nutrition_status")
      .eq("user_id", userId).in("log_date", dates).order("log_date");
    expect(error).toBeNull();
    return data;
  };
  const before = await read();
  expect(before).toEqual([{ log_date: existing, weight: 72, calories: null, nutrition_status: null }]);
  await page.getByLabel("CSV ファイルを選択").setInputFiles({
    name: "sample.csv", mimeType: "text/csv",
    buffer: Buffer.from([
      "log_date,weight,calories,nutrition_status", existing + ",71,2200,", next + ",71,1800,confirmed",
      dates[2] + ",71,1800,confirmed", next + ",73,430,draft",
    ].join("\n")),
  });
  const confirm = button(page, "インポートを確認");
  await confirm.click();
  await expect(page.getByText(/上書き対象日/)).toContainText(existing);
  await expect(page.getByText(/旧記録として週集計に含まれる食事/)).toContainText("1件");
  await expect(page.getByText(/新規 2 件の追加/)).toBeVisible();
  await button(page, "確認に戻る").click();
  expect(await read()).toEqual(before);
  await confirm.click();
  await fits(page, page.locator("#panel-data"));
  const submit = button(page, "3件を取り込む");
  await reachable(submit);
  await submit.press("Enter");
  await expect(page.getByText("3 件をインポートしました")).toBeVisible();
  expect(await read()).toEqual([
    { log_date: existing, weight: 71, calories: 2200, nutrition_status: null },
    { log_date: next, weight: 73, calories: 430, nutrition_status: "draft" },
    { log_date: dates[2], weight: 71, calories: 1800, nutrition_status: "confirmed" },
  ]);
  await reachable(button(page, "別のファイルを読み込む"));
});
