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
page.setDefaultTimeout(6500);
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
  await b("Создать мероприятие").waitFor();
  await ready();
  await shot("01-home");
  await mobile("01-home");
  await b("Создать мероприятие").click();
  await shot("create");
  await mobile("create");
  await page
    .getByLabel("Название", { exact: true })
    .fill("Тест — семинар стартапов");
  await page.getByLabel("Аудитория", { exact: true }).fill("Студенты");
  await page.locator(".campaign-span summary").first().click();
  await page.getByLabel("Краткое описание").fill("Проверка бизнес-идеи");
  await page.locator(".custom summary").click();
  for (const [kind, name] of [
    ["telegram", "Telegram Офиса"],
    ["telegram", "Telegram партнёра"],
    ["email", "Письмо вузу"],
  ]) {
    await page.getByLabel("Тип", { exact: true }).selectOption(kind);
    await page.getByLabel("Название канала").fill(name);
    await b("Добавить канал").click();
  }

  await page.getByText("Черновик сохранён", { exact: true }).waitFor();
  await page.reload();
  await b("Продолжить черновик").click();
  assert.equal(await page.locator(".channel-chips > div").count(), 3);
  assert.equal(
    await page.getByLabel("Название", { exact: true }).inputValue(),
    "Тест — семинар стартапов",
  );
  await b("Получить ссылки").click();
  await page
    .getByText("План сохранён. У каждого размещения своя ссылка.")
    .waitFor();
  let data = (
    await (await context.request.get(base + "/api/campaigns")).json()
  )[0];
  const cid = data.campaignId;
  let links = data.placements.map((x) => x.link);
  assert.equal(new Set(links).size, 3);
  await page
    .locator("[role=status]")
    .filter({ hasText: "План сохранён" })
    .waitFor({ state: "hidden" });
  await shot("02-plan");
  await mobile("02-plan");
  await b("Копировать анонс").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copied.includes(links[0]));
  assert.equal(copied.split(links[0]).length, 2);
  await b("Копировать ссылку").click();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    links[0],
  );
  assert.equal(
    (
      await (
        await context.request.get(base + "/api/campaigns/" + cid + "/results")
      ).json()
    ).clicks,
    0,
  );
  const dt = data.start;
  const next = new Date(Date.parse(dt + "T12:00Z") + 86400000)
    .toISOString()
    .slice(0, 10);
  await page.locator(".editor summary").first().click();
  await page.getByLabel("Дата размещения 1", { exact: true }).fill(next);
  await page
    .getByLabel("Текст размещения 1", { exact: true })
    .fill("Ручной текст для организатора");
  await b("Сохранить").click();
  await page
    .getByText("План сохранён. У каждого размещения своя ссылка.")
    .waitFor();
  await page.reload();
  await b("Продвижение").click();
  await page.locator(".editor summary").first().click();
  await page.getByLabel("Текст размещения 1", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("Дата размещения 1", { exact: true }).inputValue(),
    next,
  );
  assert.equal(
    await page.getByLabel("Текст размещения 1", { exact: true }).inputValue(),
    "Ручной текст для организатора",
  );

  await b("Повторить размещение").click();
  await b("Сохранить").click();
  await page
    .getByText("План сохранён. У каждого размещения своя ссылка.")
    .waitFor();
  data = await (
    await context.request.get(base + "/api/campaigns/" + cid)
  ).json();
  const all = data.placements.map((x) => x.link);
  assert.deepEqual(all.slice(0, 3), links);
  assert.equal(new Set(all).size, 4);
  // Clean recipient navigation: exactly 3, 1, 0, 0; one confirmed demo signup.
  const recipient = await context.newPage();
  recipient.on("pageerror", (e) => errors.push(e.message));
  for (let k = 0; k < 3; k++) await recipient.goto(all[0]);
  await recipient
    .getByRole("button", { name: "Подтвердить регистрацию" })
    .click();
  await recipient.getByText("Регистрация подтверждена").waitFor();
  await recipient.goto(all[1]);
  await recipient
    .getByRole("button", { name: "Подтвердить регистрацию" })
    .click();
  await recipient.getByText("Регистрация подтверждена").waitFor();
  await recipient.close();
  await b("Аналитика").click();
  await page.getByRole("heading", { name: "Результаты кампании" }).waitFor();
  const stats = await (
    await context.request.get(base + "/api/campaigns/" + cid + "/results")
  ).json();
  assert.equal(stats.clicks, 4);
  assert.deepEqual(
    stats.rows.map((r) => r.share),
    [75, 25, 0, 0],
  );
  assert.equal(stats.signups, 1);
  assert.equal(
    stats.days.reduce((a, b) => a + b.clicks, 0),
    4,
  );
  await b("7 дней").click();
  await page.waitForFunction(()=>document.querySelectorAll(".column").length===7);
  await ready();
  assert.equal(await page.locator(".column").count(), 7);
  assert.deepEqual(
    await page
      .locator(".column")
      .evaluateAll((nodes) =>
        nodes.map((n) =>
          Number(n.getAttribute("aria-label").split(" ").at(-1)),
        ),
      ),
    [0, 0, 0, 0, 0, 0, 4],
  );
  assert.equal(await page.locator(".chart-current-line").count(),1);
  await b("Столбчатый график").click();
  assert.equal(await page.locator(".chart-current-bar").count(),7);
  await shot("04-results-bars");
  await b("Линейный график").click();
  await shot("04-results");
  await mobile("04-results");
  await b("Регистрации").click();
  await b("Сравнить с предыдущим периодом").click();
  await page.locator(".delta").waitFor();
  assert.ok((await page.locator(".delta").innerText()).includes("+1"));
  assert.equal(await page.locator(".past").count(), 7);
  assert.equal(await page.locator(".chart-prior-line").count(),1);
  await page.locator(".column").last().hover();
  assert.match(await page.locator(".trend-key").innerText(), /· 1 .*· 0/);
  await b("ИИ-помощник").click();
  assert.equal(await page.locator("header .desk-assistant-trigger").count(),1);
  assert.ok(await page.locator(".assistant-welcome").isVisible());
  await shot("assistant-welcome-desktop");
  await b("Как идёт продвижение?").click();
  await page.locator(".thread p").waitFor({timeout:60000});console.log(await page.locator(".thread small").first().innerText());
  await shot("assistant-answer-desktop");
  await mobile("chat");
  await b("Закрыть").click();

  await shot("comparison");
  await mobile("comparison");
  await b("Переходы").click();
  assert.ok((await page.locator(".delta").innerText()).includes("+4"));
  await b("Убрать сравнение").click();

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Скачать CSV" }).click();
  const d = await download;
  const path = await d.path();
  assert.ok(fs.readFileSync(path, "utf8").includes("75.0"));
  await b("30 дней").click();
  await page.waitForFunction(
    () => document.querySelectorAll(".column").length === 30,
  );
  await mobile("30-days");
  await b("Всё время").click();
  await page.locator(".single-day").waitFor();
  await page.getByLabel("Период с", { exact: true }).fill("2099-01-01");
  await b("Применить фильтр").click();
  await page
    .getByText(
      "Переходов пока нет. Скопируйте отдельные ссылки и разместите материалы.",
    )
    .waitFor();
  await b("Сегодня").click();
  await ready();
  await page.getByLabel("Канал отчёта").selectOption(data.channels[0].id);
  await ready();
  assert.equal(await page.locator(".result-group").count(), 1);
  await b("К списку").click();
  await b("Создать мероприятие").click();
  await page.getByLabel("Название", { exact: true }).fill("Event B");
  await page.getByLabel("Аудитория", { exact: true }).fill("B students");
  await b("Создать мероприятие").click();
  await b("ИИ-помощник").click();
  assert.equal(await page.locator(".thread p").count(), 0);
  await b("Как идёт продвижение?").click();
  await page.getByText(/Нет размещений/).waitFor();
  await b("Закрыть").click();
  await b("Продвижение").click();
  await page.getByText(/Справочник каналов · добавить в/).click();
  await page.getByLabel("Поиск каналов").fill("Нет такого канала 999");
  assert.equal(await page.locator(".directory-candidate").count(),0);
  await page.getByLabel("Поиск каналов").fill("");
  await page.getByLabel("Тип источника").selectOption("telegram");
  const candidates=await page.locator(".directory-candidate").count();
  assert.ok(candidates>0);
  await b("Планирование").click();
  await page.getByPlaceholder("Новая задача").fill("Test B");
  await b("Добавить задачу").click();
  await b("Сохранить").click();
  await ready();
  await page.reload();
  await b("Планирование").click();
  await page.getByText("Test B").waitFor();
  await b("К списку").click();
  await page
    .locator(".record")
    .filter({ hasText: "семинар" })
    .getByText("Открыть")
    .click();
  await b("ИИ-помощник").click();
  await page.locator(".thread p").waitFor()
  assert.match(await page.locator(".thread").innerText(), /предыдущий период/);
  const selector=page.getByLabel("Выбранное мероприятие")
  const second=await selector.locator("option").filter({hasText:"Event B"}).getAttribute("value")
  await selector.selectOption(second);await ready()
  await page.locator(".thread").getByText(/Нет размещений/).waitFor()
  assert.doesNotMatch(await page.locator(".thread").innerText(),/предыдущий период/)
  await selector.selectOption(cid);await ready()
  await page.locator(".leaders button").first().click();await ready()
  assert.equal(await page.locator(".result-group").count(),1)
  await page.locator(".sources select").first().selectOption("name")
  await mobile("switch")
  await b("Закрыть").click();
  await b("К списку").click();
  page.once("dialog", (d) => d.accept());
  await page
    .locator(".record")
    .filter({ hasText: "семинар" })
    .getByText("В архив")
    .click();
  await b("Восстановить").click();
  await ready();
  const restored = await (
    await context.request.get(base + "/api/campaigns/" + cid)
  ).json();
  assert.equal(restored.placements[0].link, links[0]);
  assert.equal(
    (
      await (
        await context.request.get(base + "/api/campaigns/" + cid + "/results")
      ).json()
    ).clicks,
    4,
  );
  assert.deepEqual(errors, []);
  console.log("PASS", stats.clicks, stats.signups);
} catch (e) {
  console.error((await page.locator("body").innerText()).slice(0, 4500));
  throw e;
} finally {
  await browser.close();
}
