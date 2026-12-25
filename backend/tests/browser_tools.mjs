import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE || "http://127.0.0.1:18127";
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: "chrome" }),
  headless: true,
  args: ["--no-first-run", "--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  permissions: ["clipboard-read", "clipboard-write"],
  acceptDownloads: true,
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36",
});
const page = await context.newPage();
page.setDefaultTimeout(25000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const b = (name) => page.getByRole("button", { name, exact: true }).first();
const ready = () =>
  page.waitForFunction(
    () =>
      !document.querySelector(".campaign-workspace") ||
      document
        .querySelector(".campaign-workspace")
        .getAttribute("aria-busy") === "false",
  );
const shot = async (n) => {
  if (process.env.TEST_SHOTS) {
    fs.mkdirSync(process.env.TEST_SHOTS, { recursive: true });
    await page.screenshot({
      path: process.env.TEST_SHOTS + "/" + n + ".png",
      fullPage: true,
    });
  }
};
const mobile = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    name + " mobile overflow",
  );
  await shot(name + "-mobile");
  await page.setViewportSize({ width: 1440, height: 900 });
};
try {
  await page.goto(base);
  await b("Справочник каналов").click();
  await page.locator(".directory-channel").first().waitFor();
  const search = page.getByLabel("Поиск каналов");
  await search.fill("Канал которого нет 999");
  assert.equal(await page.locator(".directory-channel").count(), 0);
  await search.fill("");
  await page.getByLabel("Тип источника").selectOption({ index: 1 });
  assert.ok(await page.locator(".directory-channel").count());
  await page.getByLabel("Тип источника").selectOption("");
  await b("Показать ещё").click();
  assert.equal(await page.locator(".directory-channel").count(), 16);
  await page.locator(".tool-help summary").click();
  await page
    .getByLabel("Аудитория для подбора")
    .fill("Студенты технических вузов");
  await b("Подобрать").click();
  await b("Все каналы").waitFor();
  assert.equal(await page.locator(".directory-channel").count(), 3);
  console.log(await page.locator(".tools-head").last().innerText());
  await shot("directory");
  await mobile("directory");
  const name = await page.locator(".directory-channel b").first().innerText();
  await b("В кампанию").click();
  await page.locator(".channel-chips b").first().waitFor();
  assert.equal(
    await page.locator(".channel-chips b").first().innerText(),
    name,
  );
  await page
    .getByLabel("Название", { exact: true })
    .fill("Тест перехода из справочника");
  await page.getByLabel("Аудитория", { exact: true }).fill("Студенты");
  await b("Получить ссылки").click();
  await b("Копировать ссылку").waitFor();
  await b("Обзор").click();
  await b("ИИ · что проверить").click();
  await page.locator(".tipline p").waitFor();
  console.log(await page.locator(".tipline p").innerText());
  await shot("overview-advice");
  await b("Мероприятия").click();
  await page.getByLabel("Фильтр событий").selectOption("check");
  assert.equal(await page.locator(".event-record").count(), 0);
  assert.equal(await page.locator(".tool-row").count(), 4);
  await page.getByLabel("Фильтр событий").selectOption("due");
  await page.getByLabel("Поиск мероприятий").fill("zzzzz");
  assert.equal(await page.locator(".tool-row").count(), 0);
  await page.getByLabel("Поиск мероприятий").fill("");
  await page.getByLabel("Фильтр событий").selectOption("");
  await shot("events");
  await mobile("events");
  await b("В календаре").click();
  await page.locator(".full-calendar").waitFor();
  assert.deepEqual(errors, []);
  console.log("Directory, overview and events passed");
} finally {
  await browser.close();
}
