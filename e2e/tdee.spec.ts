import { expect, test, type Page } from "@playwright/test";
import { addDaysStr, toJstDateStr } from "../src/lib/utils/date";
import { macroFixture } from "./macroFixture";
import { loginForWrite } from "./writeSession";

test.skip(process.env.E2E_WRITE_TESTS !== "true", "一時環境での検証専用です。");
test.describe.configure({ retries: 0 });
test.use({ hasTouch: true });

const widths = [[1440, 960], [1024, 768], [390, 844], [375, 812], [320, 680], [768, 1024]] as const;

async function checkWidth(page: Page) {
  // 文字倍率の切り替え後は、ResizeObserver によるグラフの再描画まで確認する。
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

async function swipe(page: Page, x: number, y: number, dx: number, dy: number) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 5; i++) {
      const point = { x: x + dx * i / 5, y: y + dy * i / 5 };
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

// SQLの保存済み推定結果は表示例B専用。Pythonで推定を再実行しない。
test("TDEEの表示例Bで3指標、3モード、期間と日別の連動を確認し、閲覧で保存値を変えない", async ({ page, baseURL }) => {
  test.setTimeout(150_000);
  const { client, userId } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  const today = toJstDateStr();
  const read = async () => {
    const logs = await client.from("daily_logs").select("log_date,weight,calories,protein,fat,carbs,nutrition_status,nutrition_revision,updated_at")
      .eq("user_id", userId).order("log_date");
    const settings = await client.from("settings").select("key,value_num,value_str").eq("user_id", userId).order("key");
    expect(logs.error).toBeNull();
    expect(settings.error).toBeNull();
    expect(logs.data!.length).toBeGreaterThanOrEqual(240);
    expect(settings.data!.length).toBeGreaterThan(0);
    return { logs: logs.data, settings: settings.data };
  };
  const before = await read();
  const main = page.getByRole("main");
  const home = main.locator("summary").filter({ hasText: "平均摂取量" });
  await expect(home).toContainText("2,200 kcal");
  await home.click();
  await expect(main.getByText(/^[-−]450 kcal\/日$/).first()).toBeVisible();
  const kpis = main.getByRole("region", { name: "推定消費量と摂取量" });
  const graph = main.getByRole("region", { name: "消費・摂取・収支の推移" });
  const period = graph.getByRole("combobox", { name: "グラフと日別の表示期間" });
  const seek = graph.getByRole("slider");
  const detail = main.getByRole("region", { name: "選択日の詳細" });
  const rows = main.locator("[data-tdee-day]");
  const button = (name: string) => main.getByRole("button", { name, exact: true });
  const current = main.locator('[data-tdee-day="' + today + '"]');

  for (const [width, height] of widths) {
    const mobile = width < 768;
    const mode = async (value: "both" | "tdee" | "net") => {
      if (mobile) await graph.getByRole("combobox", { name: "グラフの種類" }).selectOption(value);
      else await button({ both: "消費と摂取", tdee: "TDEE推移", net: "エネルギー収支" }[value]).press("Enter");
    };
    await page.setViewportSize({ width, height });
    await page.goto("/tdee");
    await expect(kpis.getByRole("group")).toHaveCount(3);
    for (const [name, value] of [["推定TDEE", "2,650"], ["平均摂取", "2,200"], ["エネルギー収支", "−450"]] as const) {
      await expect(kpis.getByRole("group", { name, exact: true })).toContainText(value);
    }
    await expect(kpis).toContainText("信頼度 高");
    for (const name of ["集計の詳細", "グラフの表示設定", "期間比較・体重変化", "日別の内訳"]) {
      await expect(button(name)).toHaveAttribute("aria-expanded", "false");
    }
    await expect(detail).toHaveCount(0);
    await expect(period).toHaveValue("30");
    await expect(graph.locator(".recharts-area-curve")).toHaveCount(2);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const area = (await seek.boundingBox())!;
    expect(area.y + 60).toBeLessThan(height - (mobile ? 60 : 0));
    await checkWidth(page);

    if (mobile) {
      await page.touchscreen.tap(area.x + 1, area.y + 20);
      await expect(button("前日")).toBeDisabled();
      await swipe(page, area.x + 1, area.y + 20, area.width - 2, 0);
      await expect(button("翌日")).toBeDisabled();
    } else {
      await seek.press("Home");
      await expect(button("前日")).toBeDisabled();
      await seek.press("End");
    }
    await expect(detail).toContainText("−450");
    await expect(detail).toContainText("摂取 620 kcal");
    await expect(detail).toContainText("日別収支 —");
    await expect(detail).toContainText("集計外");
    await seek.press("ArrowLeft");
    await expect(detail).toContainText("摂取 2,180 kcal");
    await button("翌日").press("Enter");
    await mode("tdee");
    await expect(detail).toContainText("推定TDEE・7日平均");
    await button("グラフの表示設定").click();
    await graph.getByLabel("日別の推定TDEE").check();
    await graph.getByLabel(/設定値からの推定/).check();
    await button("グラフの表示設定").click();
    await expect(graph.locator(".recharts-line-curve")).toHaveCount(3);
    await mode("net");
    await expect(period).toHaveValue("30");
    await expect(detail).toContainText("目標と同じ方向");
    await expect(graph.locator(".recharts-line-curve")).toHaveCount(0);
    const bars = graph.locator(".recharts-bar-rectangle rect");
    const zero = graph.locator(".recharts-reference-line-line");
    const checkBar = async (positive: boolean) => {
      const edge = positive ? bars.first() : bars.last();
      await expect(edge).toBeVisible();
      const base = (await zero.boundingBox())!.y;
      const bar = (await edge.boundingBox())!;
      expect(bar.height).toBeGreaterThan(5);
      expect(Math.abs((positive ? bar.y + bar.height : bar.y) - base)).toBeLessThan(2);
    };
    await checkBar(false);
    await period.selectOption("previous");
    await expect(detail).toHaveCount(0);
    await expect(graph).toContainText("増量期");
    await checkBar(true);
    await seek.press("Home");
    await expect(detail).toContainText("+240");
    await expect(detail).toContainText("目標と同じ方向");
    await period.selectOption("current");
    await expect(graph).toContainText("減量期");
    await mode("both");
    await button("日別の内訳").click();
    await expect(rows).toHaveCount(7);
    await period.selectOption("all");
    await expect(graph).toContainText(addDaysStr(today, -239)!);
    await expect(button("日別の内訳")).toHaveAttribute("aria-expanded", "true");
    await expect(rows).toHaveCount(7);
    await button("日別の内訳").click();
    for (const days of [180, 90, 60, 14, 30]) {
      await period.selectOption(String(days));
      await expect(seek).toHaveAttribute("aria-valuemax", String(days - 1));
    }

    await seek.press("Home");
    await button("日別の内訳").click();
    await expect(rows).toHaveCount(2);
    await expect(button("過去の日")).toBeDisabled();
    await button("新しい日").click();
    await expect(rows).toHaveCount(7);
    await rows.last().press("Enter");
    const close = button("日付の選択を解除");
    await expect(close).toBeFocused();
    await button("前日").press("Enter");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toHaveAttribute("aria-pressed", "true");
    await close.press("Enter");
    await expect(rows.first()).toBeFocused();
    await seek.press("End");
    await expect(current).toHaveAttribute("aria-pressed", "true");
    const row = main.getByRole("row").filter({ has: page.locator('[aria-pressed="true"]') });
    await expect(row).toContainText("入力中");
    await expect(row).toContainText("620 kcal");
    await expect(row.getByRole("cell").last()).toContainText("—");
    await button("集計の詳細").click();
    for (const value of ["11/14日", "7/7日", "6/7日", "入力中の1日は集計外", "旧記録1日"]) {
      await expect(kpis).toContainText(value);
    }
    await button("期間比較・体重変化").click();
    const compare = main.getByRole("table", { name: "14日前との比較" }).getByRole("row");
    await expect(compare.nth(1).getByRole("cell")).toHaveText(["2,650", "2,780", "−130"]);
    await expect(compare.nth(2).getByRole("cell")).toHaveText(["2,200", "2,300", "−100"]);
    await expect(compare.nth(3).getByRole("cell")).toHaveText(["−450", "−480", "+30"]);
    await expect(main.getByText("−0.44 kg")).toBeVisible();
    await expect(main.getByText("−0.37 kg")).toBeVisible();
    for (const dark of [false, true]) {
      for (const size of ["100%", "125%"]) {
        await page.evaluate(({ dark, size }) => {
          document.documentElement.classList.toggle("dark", dark);
          document.documentElement.style.fontSize = size;
        }, { dark, size });
        await checkWidth(page);
        await expect(current).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        const prev = (await button("過去の日").boundingBox())!;
        expect(prev.y + prev.height).toBeLessThanOrEqual(height - (mobile ? 54 : 0));
      }
    }
    await seek.press("Escape");
    await expect(detail).toHaveCount(0);
    await expect(seek).toBeFocused();
    if (mobile) {
      await seek.evaluate(el => el.scrollIntoView({ block: "center" }));
      const box = (await seek.boundingBox())!;
      const start = await page.evaluate(() => window.scrollY);
      await swipe(page, box.x + 20, box.y + 90, 0, -80);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(start);
      await expect(detail).toHaveCount(0);
    }
    await button("表示を更新").click();
    await expect(main.getByText("保存済みの結果で表示を更新しました。")).toBeVisible();
    await expect(kpis).toContainText("−450");
  }
  expect(await read()).toEqual(before);
});

// ここから集計例A。表示例Bの推定結果は食事変更後の新しい収支として使えない。
test("直近の食事を確定・解除してもホーム、栄養、TDEEの集計対象は一致する", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const { client } = await loginForWrite(page, baseURL, "E2E_WRITE_TESTS");
  const today = toJstDateStr();
  const main = page.getByRole("main");
  for (const { log_date, nutrition_status, ...values } of macroFixture(today).slice(-7)) {
    const { error } = nutrition_status === null
      ? await client.rpc("save_daily_log_partial", { p_log_date: log_date, p_fields: values })
      : await client.rpc("save_daily_log_with_status", { p_log_date: log_date, p_fields: { ...values, nutrition_status } });
    expect(error).toBeNull();
  }
  const check = async (value: string) => {
    await page.goto("/");
    const summary = main.locator("summary").filter({ hasText: "平均摂取量" });
    await expect(summary).toContainText(value + " kcal");
    await page.goto("/macro");
    await expect(main.getByRole("group", { name: "カロリーの1日平均" })).toContainText(value);
    await page.goto("/tdee");
    await expect(main.getByRole("group", { name: "平均摂取" })).toContainText(value);
    await expect(main.getByText("再計算待ち")).toBeVisible();
    await expect(main.getByRole("group", { name: "エネルギー収支" })).toContainText("—");
    await checkWidth(page);
  };
  await check("2,028");
  expect((await client.rpc("save_daily_log_partial", {
    p_log_date: addDaysStr(today, 2), p_fields: { weight: 72, calories: 3850 },
  })).error).toBeNull();
  await page.setViewportSize({ width: 375, height: 812 });
  await check("2,028");
  for (const nutrition_status of ["confirmed", "draft"]) {
    expect((await client.rpc("save_daily_log_with_status", {
      p_log_date: today, p_fields: { calories: 620, nutrition_status },
    })).error).toBeNull();
    await check(nutrition_status === "confirmed" ? "1,794" : "2,028");
  }
});
