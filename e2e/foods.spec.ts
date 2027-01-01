import { expect, test, type Page } from "@playwright/test";
import { loginForWrite } from "./writeSession";

test.skip(process.env.E2E_RECIPE_TESTS !== "true", "一時環境の食品・料理テストでのみ実行します。");
test.describe.configure({ retries: 0 });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
async function fits(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll("dialog[open]")].every(el => el.scrollWidth <= el.clientWidth))).toBe(true);
}

test("単品21件のページ境界、見える行数、キーボード操作と明暗", async ({ page, baseURL }, info) => {
  test.setTimeout(80_000);
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_RECIPE_TESTS");
  const names = ["あじ", "いちご", "オートミール", "牛乳", "ご飯（白米）", "さつまいも", "鮭", "じゃがいも", "全粒粉パン", "卵", "豆腐", "鶏むね肉", "納豆", "バナナ", "ひじき", "豚ロース", "ほうれん草", "ホエイ", "ヨーグルト"];
  const categories = ["魚", "果物", "主食", "乳製品", "主食", "野菜", "魚", "野菜", "主食", "卵", "大豆", "肉", "大豆", "果物", "海藻", "肉", "野菜", "乳製品", "乳製品"];
  // スモークと料理の2品に、書き込みテストを有効にするともう1品が加わる。
  const existing = await client.from("food_master").select("name", { count: "exact", head: true });
  expect(existing.error).toBeNull();
  expect([2, 3]).toContain(existing.count);
  const { error } = await client.from("food_master").insert(names.slice((existing.count ?? 2) - 2).map((name, i) => ({
    user_id: userId, name, category: categories[i], calories: 100 + i, protein: i + 1, fat: i / 2, carbs: 10,
  })));
  expect(error).toBeNull();
  for (const [width, height, minimum] of [[1440, 960, 15], [1024, 768, 10], [390, 844, 5], [375, 812, 5], [320, 680, 4], [430, 900, 5], [768, 1024, 10]] as const) {
    const wide = width >= 768;
    const size = wide ? 15 : 7;
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: width === 375 || width === 1024 ? "dark" : "light" });
    await page.goto("/foods");
    const rows = page.getByRole("tabpanel", { name: "単品" }).locator(wide ? "tbody tr" : "ul > li");
    await expect(rows).toHaveCount(size);
    await expect(page.getByText("1〜" + size + "件 / 21件", { exact: true })).toBeVisible();
    await fits(page);
    expect(await page.locator("html").evaluate(el => el.classList.contains("dark"))).toBe(width === 375 || width === 1024);
    const visible = await rows.evaluateAll(elements => {
      const bottom = document.querySelector('[aria-label="モバイルナビゲーション"]')?.getBoundingClientRect().top;
      return elements.filter(el => {
        const rect = el.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= (bottom || innerHeight);
      }).length;
    });
    info.annotations.push({ type: "表示行数", description: width + "px " + visible + "行" });
    expect(visible).toBeGreaterThanOrEqual(minimum);
    await button(page, "次へ").click();
    if (!wide) await button(page, "次へ").click();
    await expect(rows).toHaveCount(wide ? 6 : 7);
    await expect(button(page, "次へ")).toBeDisabled();
    await button(page, "前へ").scrollIntoViewIfNeeded();
    await expect(button(page, "前へ")).toBeInViewport({ ratio: 1 });
    expect(await button(page, "前へ").evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })).toBe(true);
    await tab(page, "料理").click();
    await tab(page, "料理").press("ArrowLeft");
    await expect(rows).toHaveCount(wide ? 6 : 7);
    await expect(button(page, "次へ")).toBeDisabled();
    await field(page, "単品名で検索").fill("　ﾎｴｲ　");
    await button(page, "ホエイの詳細").press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button(page, "ホエイの詳細")).toBeFocused();
    await button(page, "ホエイの操作").press("Enter");
    await expect(button(page, "ホエイを複製")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button(page, "ホエイの操作")).toBeFocused();
    await page.locator("html").evaluate(el => { el.style.fontSize = "125%"; });
    await fits(page);
    await button(page, "ホエイの操作").click();
    await button(page, "ホエイを複製").click();
    await field(page, "食品名").fill("長い食品名の折り返し".repeat(5));
    await fits(page);
    await expect(button(page, "保存")).toBeInViewport({ ratio: 1 });
    await button(page, "閉じる").click();
    await button(page, "破棄して閉じる").click();
  }
});

// サンプル名と記録日は各ケース専用。既存のスモーク・料理フローの後に別グループで実行する。
for (const [width, height] of [[1440, 960], [1024, 768], [390, 844], [375, 812], [320, 680]] as const) {
  test.describe(width + "px の食品管理", () => {
    const mobile = width < 768;
    test.use({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile });

    test("単品変更、セット修正、料理の入力中に単品を登録して一覧へ戻る", async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      const { client, userId } = await loginForWrite(page, baseURL, "E2E_RECIPE_TESTS");
      const key = "検証" + width;
      const a = key + "A", b = key + "B", whey = key + "ホエイ", potato = key + "さつまいも";
      const missing = key + "旧商品", set = key + "朝食", snack = key + "補食", recipe = key + "料理";
      const pack = key + "ヨーグルト" + "長い名前".repeat(6), draft = key + "新作";
      const logDate = "2097-01-" + (width === 1440 ? "01" : width === 1024 ? "02" : width === 390 ? "03" : width === 375 ? "04" : "05");
      const foods = [
        { name: a, calories: 100, protein: 5, fat: 2, carbs: 15 },
        { name: b, calories: 70, protein: 3, fat: 2, carbs: 10 },
        { name: whey, calories: 390, protein: 75, fat: 6, carbs: 9 },
        { name: potato, calories: 131, protein: 1.2, fat: 0.2, carbs: 31.9 },
      ];
      expect((await client.from("food_master").insert(foods.map(food => ({ ...food, user_id: userId })))).error).toBeNull();
      expect((await client.from("menu_master").insert([
        { user_id: userId, name: set, recipe: [{ name: a, amount: 100 }, { name: b, amount: 100 }] },
        { user_id: userId, name: snack, recipe: [{ name: potato, amount: 120 }, { name: missing, amount: 30 }] },
      ])).error).toBeNull();
      expect((await client.from("recipe_master").insert({
        user_id: userId, name: recipe, ingredients: foods.slice(0, 2).map(food => ({ ...food, grams: 100 })),
      })).error).toBeNull();
      expect((await client.from("daily_logs").insert({ user_id: userId, log_date: logDate, calories: 170 })).error).toBeNull();

      const click = async (name: string) => {
        const target = button(page, name);
        if (mobile) await target.tap();
        else await target.click();
      };
      async function open(kind: string, name: string, action?: string) {
        await tab(page, kind).click();
        await field(page, kind + "名で検索").fill(name);
        if (action) {
          await click(name + "の操作");
          await click(name + action);
        } else {
          await click(name + "の詳細");
        }
        await fits(page);
      }
      const dialog = page.getByRole("dialog");
      async function select(label: string, name: string) {
        await field(page, label).fill(name);
        await page.getByRole("option", { name: new RegExp(name + " .*kcal") }).click();
      }
      await page.goto("/foods");
      await open("単品", a, "を削除");
      await expect(dialog).toContainText("使用中のセット 1件");
      await click(set + "を編集");
      await expect(field(page, a + "の分量 (g)")).toHaveValue("100");
      await expect(dialog).toContainText("計 170 kcal");
      await click("閉じる");
      await open("単品", a, "を編集");
      await field(page, "kcal").fill("200");
      await click("保存");
      await click("変更を保存");
      await expect(dialog).toHaveCount(0);
      await open("セット", snack, "の材料を修正");
      await expect(dialog).toContainText("計 — kcal");
      await click(missing + "を置き換える");
      await select("セットに追加する食品", whey);
      await expect(field(page, "セットに追加する分量 (g)")).toBeFocused();
      await click("選択を取り消す");
      await expect(field(page, "セットに追加する食品")).toBeFocused();
      await expect(field(page, "セットに追加する食品")).toHaveValue("");
      await expect(field(page, "セットに追加する食品")).toHaveAttribute("aria-expanded", "false");
      await expect(field(page, "セットに追加する分量 (g)")).toHaveValue("100");
      await click(missing + "を置き換える");
      await select("セットに追加する食品", whey);
      await expect(field(page, "セットに追加する分量 (g)")).toHaveValue("30");
      await click("置き換える");
      await expect(dialog).toContainText("計 274.2 kcal");
      await expect(dialog).toContainText("P 23.94g F 2.04g C 40.98g");
      await click("保存");
      await expect(dialog).toHaveCount(0);

      await tab(page, "料理").click();
      await field(page, "料理名で検索").fill(recipe);
      await click("料理を登録");
      await field(page, "料理名").fill(draft);
      await field(page, "メモ（任意）").fill("保持するメモ");
      await select("追加する材料", a);
      await click("材料を追加");
      await select("追加する材料", b);
      await expect(field(page, "使用量 (g)")).toBeFocused();
      if (mobile) await click("選択を取り消す");
      else await button(page, "選択を取り消す").press("Enter");
      await expect(field(page, "追加する材料")).toBeFocused();
      await page.keyboard.insertText("次の検索");
      await expect(field(page, "追加する材料")).toHaveValue("次の検索");
      await click("選択を取り消す");
      await expect(field(page, "追加する材料")).toBeFocused();
      await expect(field(page, "追加する材料")).toHaveValue("");
      await field(page, "使用量 (g)").fill("55");
      await field(page, "追加する材料").fill(pack);
      await click("この名前で単品を登録");
      await expect(field(page, "食品名")).toHaveValue(pack);
      await click("1包装あたり");
      await field(page, "1包装の内容量 (g)").fill("150");
      await field(page, "kcal").fill("180");
      await field(page, "P (g)").fill("15");
      await field(page, "F (g)").fill("6");
      await field(page, "C (g)").fill("16.5");
      await expect(page.getByText("120 kcal ・ P 10g F 4g C 11g")).toBeVisible();
      await fits(page);
      await click("保存");
      await expect(field(page, "追加する材料")).toHaveValue(pack);
      await expect(field(page, "使用量 (g)")).toHaveValue("55");
      await expect(field(page, "料理名")).toHaveValue(draft);
      await expect(field(page, "メモ（任意）")).toHaveValue("保持するメモ");
      await click("料理を保存");
      await expect(dialog).toContainText("未追加");
      await expect(dialog).toContainText("200 kcal");
      await click("材料を追加");
      await expect(dialog).toContainText("266 kcal");
      await expect(button(page, "料理を保存")).toBeInViewport({ ratio: 1 });
      await click("料理を保存");
      await expect(dialog).toHaveCount(0);
      await expect(field(page, "料理名で検索")).toHaveValue(recipe);
      await click("表示する");
      await expect(button(page, draft + "の詳細")).toBeVisible();
      await open("料理", draft, "を複製");
      await field(page, "料理名").fill(draft + "別版");
      await click("閉じる");
      await click("入力を続ける");
      await expect(field(page, "料理名")).toHaveValue(draft + "別版");
      await click("料理を保存");
      await expect(dialog).toHaveCount(0);
      await page.reload();
      for (const [kind, name, kcal] of [
        ["セット", set, 270], ["セット", snack, 274.2], ["単品", pack, 120],
        ["料理", recipe, 170], ["料理", draft + "別版", 266],
      ] as const) {
        await open(kind, name);
        await expect(dialog).toContainText(kcal + " kcal");
        await click("閉じる");
      }
      const log = await client.from("daily_logs").select("calories").eq("log_date", logDate).single();
      expect(log.data).toEqual({ calories: 170 });
      await page.goto("/");
      await page.getByRole("button", { name: /体重・体調|今日の体重を記録/ }).click();
      await click("食品を追加");
      await dialog.getByPlaceholder("食品名で検索...").fill(a);
      await expect(dialog.getByText(/200 kcal.*P 5g/)).toBeVisible();
      await tab(page, "セット").click();
      await dialog.getByPlaceholder("セットメニューを検索...").fill(snack);
      await expect(dialog.getByText("2 品 | 計 274 kcal")).toBeVisible();
      await click("まとめて追加");
      const totals = dialog.getByText("合計", { exact: true }).locator("../..");
      for (const value of ["274 kcal", "P 23.9g", "F 2g", "C 41g"]) await expect(totals).toContainText(value);
    });
  });
}
