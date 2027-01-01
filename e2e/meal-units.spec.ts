import { expect, test, type Locator } from "@playwright/test";
import { RECIPE_FOOD } from "./smokeEnv";
import { loginForWrite } from "./writeSession";

test.skip(process.env.E2E_RECIPE_TESTS !== "true", "一時環境の食品・料理テストでのみ実行します。");
test.describe.configure({ retries: 0 });

for (const [width, height, date] of [[1440, 960, "2098-01-11"], [390, 844, "2098-01-12"]] as const) {
  test.describe(width + "px の単位と食事合計", () => {
    const mobile = width < 768;
    test.use({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile });

    test("200mLの栄養表示から混在セット・料理を作り、追記と置換でも丸め前の合計を保存する", async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      const { client, userId } = await loginForWrite(page, baseURL, "E2E_RECIPE_TESTS");
      const drink = "試験飲料" + width;
      const set = "混在セット" + width;
      const recipe = "混在料理" + width;
      const dialog = page.getByRole("dialog");
      const field = (label: string) => dialog.getByLabel(label, { exact: true });
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const click = (target: Locator) => mobile ? target.tap() : target.click();
      const tab = (name: string) => click(page.getByRole("tab", { name, exact: true }));

      await page.goto("/foods");
      await click(button("単品を登録"));
      await field("食品名").fill(drink);
      await field("基準単位").selectOption("mL");
      await click(button("1包装あたり"));
      await field("1包装の内容量 (mL)").fill("200");
      await field("kcal").fill("95");
      await field("P (g)").fill("7.2");
      await field("F (g)").fill("2.9");
      await field("C (g)").fill("9.9");
      await expect(dialog).toContainText("47.5 kcal ・ P 3.6g F 1.45g C 4.95g");
      await click(dialog.getByText("出典・補足情報（任意）"));
      await dialog.getByLabel("出典の種類").selectOption("package");
      await click(button("保存"));
      await expect(dialog).toHaveCount(0);
      await page.reload();
      await page.getByLabel("単品名で検索", { exact: true }).fill(drink);
      await click(button(drink + "の詳細"));
      await expect(dialog).toContainText("100mLあたり");
      await expect(dialog).toContainText("元の栄養表示（200mLあたり）");
      await expect(dialog).toContainText("商品パッケージ");
      await click(button("閉じる"));

      // 両経路でテスト用食品（100gあたり100kcal・P20g・F1g・C0g）30gと飲料300mLを使用。
      for (const kind of ["セット", "料理"] as const) {
        const isSet = kind === "セット";
        await tab(kind);
        await click(button(kind + "を登録"));
        await field(isSet ? "セット名（必須）" : "料理名").fill(isSet ? set : recipe);
        for (const [food, unit, amount] of [[RECIPE_FOOD, "g", "30"], [drink, "mL", "300"]] as const) {
          await field(isSet ? "セットに追加する食品" : "追加する材料").fill(food);
          await click(dialog.getByRole("option", { name: new RegExp(food + " .*100" + unit) }));
          const input = field((isSet ? "セットに追加する分量" : "使用量") + " (" + unit + ")");
          await expect(input).toBeFocused();
          await input.fill(amount);
          await click(button(isSet ? "セットに食品を追加" : "材料を追加"));
        }
        await expect(dialog).toContainText("172.5 kcal");
        await click(button(isSet ? "保存" : "料理を保存"));
        await expect(dialog).toHaveCount(0);
      }

      async function openMeal() {
        await page.goto("/");
        await click(page.getByRole("button", { name: /^(体重・体調|今日の体重を記録)$/ }));
        await field("日付").fill(date);
        await click(button("食品を追加"));
      }
      async function checkSaved(action: string, calories: number, protein: number, fat: number, carbs: number) {
        await click(button(action));
        await expect(dialog).toHaveCount(0);
        const { data, error } = await client.from("daily_logs").select("calories,protein,fat,carbs,nutrition_status")
          .eq("user_id", userId).eq("log_date", date).single();
        expect(error).toBeNull();
        expect(data).toEqual({ calories, protein, fat, carbs, nutrition_status: "draft" });
      }
      const preview = dialog.getByRole("region", { name: "保存後の見込み" });
      const cells = (label: string) => preview.getByRole("row").filter({ hasText: label }).getByRole("cell");
      await openMeal();
      await tab("セット");
      await dialog.getByPlaceholder("セットメニューを検索...").fill(set);
      await expect(dialog.getByText("2 品 | 計 173 kcal")).toBeVisible();
      await click(button("まとめて追加"));
      await expect(field(drink + "の数量 (mL)")).toHaveValue("300");
      await expect(field(RECIPE_FOOD + "の数量 (g)")).toHaveValue("30");
      await expect(cells("今回分")).toHaveText(["173", "16.8", "4.7", "14.9"]);
      await tab("料理");
      await field("記録する料理を検索").fill(recipe);
      await click(button(recipe + "を1食追加"));
      await click(dialog.locator("summary").filter({ hasText: recipe }));
      await expect(dialog.getByText(drink + "：300mL / 1食")).toBeVisible();
      await expect(dialog.getByText(RECIPE_FOOD + "：30g / 1食")).toBeVisible();
      // 同じ内容を2回。172.5 + 172.5 = 345。表示済みの173を2回足してはいけない。
      await expect(cells("今回分")).toHaveText(["345", "33.6", "9.3", "29.7"]);
      await field(recipe + "の食数").fill("0.5");
      await expect(cells("保存後")).toHaveText(["259", "25.2", "7", "22.3"]);
      await expect.poll(() => dialog.locator("[data-meal-scroll]").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await checkSaved("保存", 258.75, 25.2, 6.975, 22.275);

      for (const append of [true, false]) {
        await openMeal();
        await dialog.getByPlaceholder("食品名で検索...").fill(drink);
        await expect(dialog.getByRole("listitem").filter({ hasText: drink })).toContainText("100mL");
        await click(button(drink + "を追加"));
        await field(drink + "の数量 (mL)").fill("300");
        await expect(cells("今回分")).toHaveText(["143", "10.8", "4.4", "14.9"]);
        if (append) {
          await expect(cells("保存済み")).toHaveText(["259", "25.2", "7", "22.3"]);
          await expect(cells("保存後")).toHaveText(["401", "36", "11.3", "37.1"]);
          await checkSaved("追記して保存", 401.25, 36, 11.325, 37.125);
        } else {
          await click(button("一日分を置換"));
          await expect(cells("保存後")).toHaveText(["143", "10.8", "4.4", "14.9"]);
          await checkSaved("食事を置き換えて保存", 142.5, 10.8, 4.35, 14.85);
        }
      }
      await openMeal();
      await expect(dialog).toContainText("143 kcal / P 10.8g / F 4.4g / C 14.9g");

      const csv = await page.request.get("/api/export?table=food_master");
      expect(csv.ok()).toBe(true);
      const row = (await csv.text()).split(/\r?\n/).find(line => line.startsWith(drink + ","));
      expect(row?.split(",").slice(1, 5)).toEqual(["47.5", "3.6", "1.45", "4.95"]);
      expect(row?.split(",").slice(6, 8)).toEqual(["mL", "package"]);
      expect(row?.split(",").slice(-6)).toEqual(["200", "mL", "95", "7.2", "2.9", "9.9"]);
    });
  });
}
