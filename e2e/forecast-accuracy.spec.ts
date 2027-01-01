import { expect, test, type Page } from "@playwright/test";
import { loginForWrite } from "./writeSession";

test.skip(process.env.E2E_WRITE_TESTS !== "true", "一時DB専用");
test.describe.configure({ retries: 0, timeout: 90_000 });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const panel = (page: Page) => page.getByRole("tabpanel");
const fits = async (page: Page) => {
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
};

test("採点取得だけ失敗しても履歴と過去検証を残し、再読み込みで復帰する", async ({ page, baseURL }) => {
  await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  await page.goto("/forecast-accuracy");
  await expect(page.getByText("保存結果の一部を取得できません。再読み込みしてください。")).toBeVisible();
  await expect(panel(page).getByText("採点未確認", { exact: true }).first()).toBeVisible();
  await expect(panel(page).getByText("週別の推移")).toHaveCount(0);
  await page.getByRole("tab").nth(2).click();
  await expect(button(page, "7日平均")).toBeVisible();
  await page.getByRole("tab").first().click();
  await button(page, "再読み込み").press("Enter");
  await expect(page.getByText("週別の推移")).toBeVisible();
  await expect(button(page, "再読み込み")).toBeFocused();
});

for (const [width, height] of [[1440,960], [1024,768], [390,844], [375,812]] as const) {
  test.describe(`予測精度 ${width}`, () => {
    const mobile = width < 640;
    test.use({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile });

    test("週平均から指定の未確定週に進み、戻る・進む、実績と比較と過去検証を区別する", async ({ page, baseURL }) => {
      const { client } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
      const h = mobile ? "30日先" : "翌々週";
      await button(page, "体重予測を見る").click();
      const home = page.getByRole("region", { name: "週平均の予測" });
      await expect(home).toContainText("70.20 kg");
      await expect(home).toContainText("＋0.10 kg");
      await expect(page.getByText("日別の長期推移（参考・NeuralProphet）")).toBeVisible();
      await home.getByText(h, { exact: true }).click();
      const link = home.getByRole("link", { name: "この予測の精度を見る" });
      const { data } = await client.from("forecast_weeks").select("id,week_start,week_end")
        .eq("horizon", mobile ? 30 : 14).eq("mode", "served").order("origin", { ascending: false }).limit(1).single();
      expect(data).toBeTruthy();
      const target = "/forecast-accuracy?forecast=" + data!.id;
      await expect(link).toHaveAttribute("href", target);
      await link.evaluate(el => el.scrollIntoView({ block: "center" }));
      const position = await page.evaluate(() => window.scrollY);
      if (mobile) await link.tap();
      else await link.press("Enter");
      await expect(page).toHaveURL(target);
      const row = page.locator("#forecast-" + data!.id);
      await expect(row).toHaveAttribute("open", "");
      await expect(row).toContainText("個別の予測");
      await expect(row).toContainText("結果待ち");
      await expect(row).toContainText(data!.week_start + " 〜 " + data!.week_end);
      await expect(page.getByLabel("シーズン", { exact: true })).toHaveValue("1");
      await expect(button(page, h)).toHaveAttribute("aria-pressed", "true");
      await page.goBack();
      await expect(link).toBeFocused();
      await expect(home.getByText(h, { exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - position)).toBeLessThan(6);
      await page.goForward();
      await expect(row).toHaveAttribute("open", "");
      await page.reload();
      await expect(row).toHaveAttribute("open", "");
      await page.goto("/forecast-accuracy");
      await expect(button(page, "翌週")).toHaveAttribute("aria-pressed", "true");
      const stats = panel(page).locator("summary").first();
      await expect(stats).toContainText("0.30");
      await expect(stats).toContainText("＋0.10");
      await expect(stats).toContainText("12週");
      expect((await stats.boundingBox())!.y + (await stats.boundingBox())!.height).toBeLessThan(height);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(height * (mobile ? 3 : 2));
      const history = page.getByRole("region", { name: "予測履歴" });
      await expect(history.locator("details:visible")).toHaveCount(mobile ? 3 : 5);
      await fits(page);
      await page.getByLabel("シーズン", { exact: true }).selectOption("1");
      await expect(stats).toContainText("4週");
      const graph = page.getByRole("region", { name: "週別の推移" });
      await expect(graph).toContainText("差 −0.30 kg");
      await button(page, "予測と実測").click();
      if (mobile) await button(page, "前の評価週").tap();
      else await button(page, "前の評価週").press("Enter");
      await expect(graph).toContainText("差 ＋0.60 kg");
      await history.getByLabel("履歴の絞り込み").selectOption("評価済み");
      for (const [index, label] of ["初回採点", "再採点あり"].entries()) {
        const row = history.locator("details").nth(index);
        await row.locator("summary").click();
        await expect(row.getByText(new RegExp("実測 7/7日.*" + label))).toBeVisible();
      }
      await page.getByRole("tab").first().press("ArrowRight");
      await expect(panel(page)).toContainText("共通の評価週　3週");
      await expect(panel(page).locator("summary").filter({ hasText: "使用中" })).toContainText("Theta");
      const candidate = panel(page).locator("details").filter({ hasText: "NeuralProphet" }).first();
      await expect(candidate.locator("summary")).toContainText("最小");
      await candidate.locator("summary").click();
      await expect(candidate).toContainText("75%");
      await button(page, "移行期").click();
      await expect(panel(page)).toContainText("共通の評価週　1週");
      await button(page, "通常期").click();
      await expect(panel(page)).toContainText("共通の評価週　2週");
      await fits(page);
      await page.getByRole("tab").last().click();
      await expect(button(page, "7日平均")).toHaveAttribute("aria-pressed", "true");
      await button(page, "単日").click();
      await expect(panel(page)).toContainText("同日の実測値");
      await panel(page).getByText("条件別の比較", { exact: true }).click();
      await expect(panel(page).getByText(/評価 1件・除外 0件/).first()).toBeVisible();
      await fits(page);
    });
  });
}

test("補足幅・明暗と文字拡大でも各タブの比較と明細が収まる", async ({ page, baseURL }) => {
  await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  await page.goto("/forecast-accuracy");
  await expect(page.getByText("週別の推移")).toBeVisible();
  for (const width of [320, 430, 640, 768]) {
    await page.setViewportSize({ width, height: 840 });
    for (const dark of [false, true]) {
      await page.evaluate(dark => {
        document.documentElement.classList.toggle("dark", dark);
        document.documentElement.style.fontSize = dark ? "150%" : "100%";
      }, dark);
      for (const i of [0, 1, 2]) {
        await page.getByRole("tab").nth(i).click();
        await fits(page);
        const detail = panel(page).locator("summary").first();
        await detail.press("Enter");
        await expect(detail.locator("..")).toHaveAttribute("open", "");
        await fits(page);
        await detail.press("Enter");
      }
    }
  }
});
