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
    await page.waitForTimeout(220);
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
  await b("Создать кампанию").waitFor();
  await page.route(
    "**/api/campaigns/draft",
    (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 503, json: { error: "Test" } })
        : route.continue(),
    { times: 1 },
  );
  const start = Date.now();
  await b("Создать кампанию").click();
  await page
    .getByLabel("Название", { exact: true })
    .fill("День открытых дверей");
  await page.getByLabel("Аудитория", { exact: true }).fill("Студенты");
  await page.getByLabel(/Адрес формы для примера/).fill("https://dod.com/reg");
  await b("Telegram клуба").click();
  await b("VK").click();
  await b("Повторить сохранение").click();
  await page.getByText("Черновик сохранён", { exact: true }).waitFor();
  assert.equal(
    (await (await context.request.get(base + "/api/campaigns/draft")).json())
      .placements.length,
    2,
  );
  await b("Получить ссылки").click();
  await b("Копировать ссылку").waitFor();
  const links = page.getByRole("link", { name: "Тестовый переход" });
  assert.equal(await links.count(), 2);
  const popup = page.waitForEvent("popup");
  await links.first().click();
  const form = await popup;
  await form.getByText("Тестовая регистрация").waitFor();
  await form.close();
  await b("Результаты").click();
  await page.locator(".breakdown strong").first().waitFor();
  assert.deepEqual(await page.locator(".breakdown strong").allTextContents(), [
    "1",
    "0",
  ]);
  assert.match(
    await page.locator(".result-group summary").first().innerText(),
    /Telegram клуба/,
  );
  console.log("Automated two-link run (ms)", Date.now() - start);
  await page.locator(".result-group summary").first().click();
  await mobile("detail");
  await page.reload();
  await b("Аналитика").click();
  await page.locator(".result-group summary").first().waitFor();
  await b("Настройка").click();
  await b("Рассылка вуза").click();
  await b("Сохранить изменения").click();
  await page
    .getByText("План сохранён. У каждого размещения своя ссылка.")
    .waitFor();
  const data = (
    await (await context.request.get(base + "/api/campaigns")).json()
  )[0];
  assert.equal(data.placements.length, 3);
  for (const x of data.placements) {
    assert.equal(x.target, "demo");
    assert.ok(x.illustrativeTarget.startsWith("https://dod.com/reg?"));
    assert.ok(new URL(x.illustrativeTarget).searchParams.has("utm_content"));
  }
  await page.locator(".link-preview summary").first().click();
  await shot("external-preview");
  await b("Результаты").click();
  await page.locator(".result-group summary").first().waitFor();
  assert.deepEqual(await page.locator(".breakdown strong").allTextContents(), [
    "1",
    "0",
    "0",
  ]);
  await b("К списку").click();
  await b("Попробовать демо").click();
  await b("Получить ссылки").click();
  await b("Копировать ссылку").waitFor();
  await b("Результаты").click();
  await b("7 дней").click();
  await page.waitForFunction(
    () =>
      document
        .querySelector(".periods button")
        ?.getAttribute("aria-pressed") === "true",
  );
  await page
    .getByLabel("Кампания", { exact: true })
    .selectOption(data.campaignId);
  await page.locator(".single-day").waitFor();
  assert.equal(
    await page.getByLabel("Период с", { exact: true }).inputValue(),
    "",
  );
  assert.equal(await page.locator("nav .active").innerText(), "Аналитика");
  await shot("switch");
  await b("К списку").click();
  await page.locator(".campaign-list-row").first().waitFor();
  assert.equal(await page.locator("nav .active").innerText(), "Кампании");
  await shot("list");
  await mobile("list");
  await b("Обзор").click();
  await page.locator(".focus-campaign").waitFor();
  assert.equal(await page.locator("nav .active").innerText(), "Обзор");
  await shot("overview");
  await mobile("overview");
  assert.deepEqual(errors, []);
  console.log("B passed", errors);
} finally {
  await browser.close();
}
