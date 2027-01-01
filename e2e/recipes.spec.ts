import { test, expect } from "@playwright/test";
import { RECIPE_FOOD } from "./smokeEnv";
import { loginForWrite } from "./writeSession";

test.skip(process.env.E2E_RECIPE_TESTS !== "true", "一時環境で料理テストを明示的に有効化してください。");
test.describe.configure({ retries: 0 });

for (const [label, width, height, date] of [["PC", 1280, 900, "2098-01-01"], ["スマートフォン", 390, 844, "2098-01-02"]] as const) {
  test(`${label}: 料理管理から食数変更・日次合計保存まで`, async ({ page, baseURL }, testInfo) => {
    test.setTimeout(60_000);
    const recipeName = `料理E2E-${label}-${Date.now()}`;
    const copiedName = `${recipeName}-複製`;
    const foodName = RECIPE_FOOD;
    await page.setViewportSize({ width, height });
    const { client } = await loginForWrite(page, baseURL, "E2E_RECIPE_TESTS");
    await page.goto("/foods");
    await page.getByRole("tab", { name: "料理" }).click();
    await page.getByRole("button", { name: "料理を登録" }).click();
    await page.getByLabel("料理名", { exact: true }).fill(recipeName);
    await page.getByLabel("追加する材料").fill(foodName);
    await page.getByRole("option", { name: new RegExp(foodName) }).click();
    await page.getByLabel("使用量 (g)", { exact: true }).fill("150.5");
    await page.getByRole("button", { name: "材料を追加" }).click();
    await page.getByLabel("メモ（任意）").fill("1食分の検証メモ");
    await page.getByRole("button", { name: "料理を保存" }).click();
    await expect(page.getByText("料理を保存しました", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: `${recipeName}の操作`, exact: true }).click();
    await page.getByRole("button", { name: `${recipeName}を編集`, exact: true }).click();
    await page.getByLabel(`${foodName}の使用量`, { exact: true }).fill("200");
    await page.getByRole("button", { name: "料理を保存" }).click();
    await expect(page.getByRole("button", { name: `${recipeName}の操作`, exact: true })).toBeEnabled();
    await page.getByRole("button", { name: `${recipeName}の操作`, exact: true }).click();
    await page.getByRole("button", { name: `${recipeName}を複製`, exact: true }).click();
    await expect(page.getByLabel(`${foodName}の使用量`, { exact: true })).toHaveValue("200");
    await page.getByLabel("料理名", { exact: true }).fill(copiedName);
    await page.getByRole("button", { name: "料理を保存" }).click();
    await page.getByRole("button", { name: `${copiedName}の操作`, exact: true }).click();
    await page.getByRole("button", { name: `${copiedName}を非表示`, exact: true }).click();
    await expect(page.getByRole("button", { name: `${copiedName}の操作`, exact: true })).toHaveCount(0);
    await page.getByLabel("非表示を含む").check();
    await page.getByRole("button", { name: `${copiedName}の操作`, exact: true }).click();
    await page.getByRole("button", { name: `${copiedName}を再表示`, exact: true }).click();
    await expect(page.getByRole("button", { name: `${copiedName}の操作`, exact: true })).toBeEnabled();
    await page.getByLabel("料理名で検索", { exact: true }).fill(copiedName);
    await page.locator("#recipes").screenshot({ path: testInfo.outputPath(`recipes-${width}.png`) });
    for (const name of ["単品", "セット", "料理"]) {
      await page.getByRole("tab", { name }).click();
      await expect(page.getByRole("tabpanel", { name })).toBeVisible();
    }
    await expect(page.getByLabel("料理名で検索", { exact: true })).toHaveValue(copiedName);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.goto("/");
    await page.getByRole("button", { name: /体重・体調|今日の体重を記録/ }).click();
    const dialog = page.getByRole("dialog", { name: "食事・体重ログ入力" });
    await expect(dialog.getByRole("button", { name: "食品を追加", exact: true })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole("button", { name: "保存", exact: true })).toBeInViewport({ ratio: 1 });
    await dialog.getByLabel("日付", { exact: true }).fill(date);
    const weight = dialog.getByLabel("体重 (kg)", { exact: true });
    await expect(weight).toBeDisabled();
    const note = dialog.getByLabel("メモ", { exact: true });
    await note.fill("予定");
    const confirm = page.getByRole("dialog", { name: "未保存の入力の確認" });
    for (const requestClose of [
      () => page.mouse.click(5, 5),
      () => dialog.getByRole("button", { name: "食事ログを閉じる" }).click(),
      () => page.keyboard.press("Escape"),
    ]) {
      await requestClose();
      await expect(confirm.getByRole("button", { name: "編集を続ける" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(confirm.getByRole("button", { name: "破棄して閉じる" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(confirm).toHaveCount(0);
      await expect(note).toBeFocused();
      await expect(note).toHaveValue("予定");
    }
    await dialog.getByRole("button", { name: "食品を追加", exact: true }).click();
    await dialog.getByRole("tab", { name: "料理", exact: true }).click();
    await dialog.getByLabel("記録する料理を検索").fill(copiedName);
    await dialog.getByRole("button", { name: `${copiedName}を1食追加`, exact: true }).click();
    await dialog.getByLabel(`${copiedName}の食数`, { exact: true }).fill("0");
    await expect(dialog.getByRole("button", { name: "保存", exact: true })).toBeDisabled();
    await dialog.getByLabel(`${copiedName}の食数`, { exact: true }).fill("0.5");
    await expect(dialog.getByText("100 kcal · P 20g F 1g C 0g", { exact: true })).toBeVisible();
    await dialog.getByLabel(`${copiedName}の食数`, { exact: true }).fill("1.5");
    await dialog.getByRole("tab", { name: "単品", exact: true }).click();
    await dialog.getByPlaceholder("食品名で検索...").fill(foodName);
    await dialog.getByRole("button", { name: `${foodName}を追加`, exact: true }).click();
    await expect(dialog.getByRole("button", { name: "保存", exact: true })).toBeInViewport({ ratio: 1 });
    for (const checkWidth of [320, 360, 390, 1440]) {
      await page.setViewportSize({ width: checkWidth, height: checkWidth === 360 ? 460 : 844 });
      await expect(dialog.getByRole("button", { name: "保存", exact: true })).toBeInViewport({ ratio: 1 });
      const scroll = dialog.locator("[data-meal-scroll]");
      await expect.poll(() => scroll.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await dialog.getByLabel(`${copiedName}の食数`, { exact: true }).focus();
      await expect(dialog.getByLabel(`${copiedName}の食数`, { exact: true })).toBeInViewport();
    }
    await page.setViewportSize({ width, height });
    await dialog.screenshot({ path: testInfo.outputPath(`cart-${width}.png`) });
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const { data: log, error } = await client.from("daily_logs").select("calories,protein,fat,carbs,weight,nutrition_status").eq("log_date", date).single();
    expect(error).toBeNull();
    expect(log).toEqual({ calories: 400, protein: 80, fat: 4, carbs: 0, weight: null, nutrition_status: "draft" });
    await page.goto("/foods");
    await page.getByRole("tab", { name: "料理" }).click();
    await page.getByRole("button", { name: `${copiedName}の操作`, exact: true }).click();
    await page.getByRole("button", { name: `${copiedName}を編集`, exact: true }).click();
    await page.getByLabel(`${foodName}の使用量`, { exact: true }).fill("300");
    await page.getByRole("button", { name: "料理を保存" }).click();
    await expect(page.getByText("料理を保存しました", { exact: true })).toBeVisible();
    const { data: unchanged } = await client.from("daily_logs").select("calories,protein,fat,carbs,weight,nutrition_status").eq("log_date", date).single();
    expect(unchanged).toEqual(log);
    await page.goto("/");
    await page.getByRole("button", { name: /体重・体調|今日の体重を記録/ }).click();
    await page.getByLabel("日付", { exact: true }).fill(date);
    await expect(page.getByText("記録済みマクロ:", { exact: true })).toBeVisible();
    await expect(page.getByLabel(`${copiedName}の食数`, { exact: true })).toHaveCount(0);

    await dialog.getByRole("button", { name: "食品を追加", exact: true }).click();
    await dialog.getByRole("tab", { name: "料理", exact: true }).click();
    await dialog.getByLabel("記録する料理を検索").fill(copiedName);
    await dialog.getByRole("button", { name: `${copiedName}を1食追加` }).click();
    await expect(dialog.getByRole("button", { name: "追記して保存" })).toBeEnabled();
    await dialog.getByRole("button", { name: "一日分を置換" }).click();
    await expect(dialog.getByText(/400 kcal を上書き/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "食事を置き換えて保存" })).toBeEnabled();
    await dialog.getByRole("button", { name: `${copiedName}をカートから削除` }).click();
    await expect(dialog.getByRole("button", { name: "保存", exact: true })).toBeDisabled();
    await dialog.getByRole("button", { name: "食事合計を消去する" }).click();
    await expect(dialog.getByText(/保存後.*未記録/)).toBeVisible();
    await dialog.getByRole("button", { name: "食事合計を元に戻す" }).click();
    await dialog.getByLabel("メモ", { exact: true }).fill("食事合計を保持");
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const { data: afterUndo } = await client.from("daily_logs").select("calories,protein,fat,carbs,weight,nutrition_status,note").eq("log_date", date).single();
    expect(afterUndo).toEqual({ ...log, note: "食事合計を保持" });

    for (const action of ["追記して保存", "食事を置き換えて保存"]) {
      await page.getByRole("button", { name: /体重・体調|今日の体重を記録/ }).click();
      await dialog.getByLabel("日付", { exact: true }).fill(date);
      await dialog.getByRole("button", { name: "食品を追加", exact: true }).click();
      await dialog.getByPlaceholder("食品名で検索...").fill(foodName);
      await dialog.getByRole("button", { name: `${foodName}を追加`, exact: true }).click();
      const append = action === "追記して保存";
      if (!append) await dialog.getByRole("button", { name: "一日分を置換" }).click();
      const expected = append ? 500 : 100;
      await expect(dialog.getByRole("row").filter({ hasText: "保存後" })).toContainText(String(expected));
      await dialog.getByRole("button", { name: action, exact: true }).click();
      await expect(dialog).toHaveCount(0);
      const { data } = await client.from("daily_logs").select("calories,nutrition_status").eq("log_date", date).single();
      expect(data).toEqual({ calories: expected, nutrition_status: "draft" });
    }

    // この環境の保存日はすべて未来。保存済みでも栄養分析の実績には含めない。
    await page.goto("/macro");
    await expect(page.getByText(/この7日間に栄養の記録はありません/)).toBeVisible();
    await expect(page.getByRole("group", { name: "カロリーの1日平均" })).toHaveCount(0);
  });
}
