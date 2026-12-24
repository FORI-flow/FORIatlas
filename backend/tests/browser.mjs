import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium} = createRequire(new URL('../../.local/package.json',import.meta.url))('playwright-core');
const base = process.env.TEST_VITE ? 'http://127.0.0.1:18127' : 'http://127.0.0.1:18126';
const health = await fetch(base + '/api/health', {signal:AbortSignal.timeout(3000)});
assert.ok(health.ok && (await health.json()).ok, 'Local API not ready');
const browser = await chromium.launch({channel:'chrome',headless:false,args:['--no-first-run']});
const context = await browser.newContext({viewport:{width:1320,height:920}});
const page = await context.newPage();
page.setDefaultTimeout(process.env.TEST_AI ? 24000 : 6000);
const errors = [];
page.on('pageerror', err=>errors.push(err.message));
const button = name => page.getByRole('button',{name,exact:true}).first();
const click = name => button(name).click();
const text = name => page.getByText(name,{exact:true}).first().waitFor();
const api = async path => (await (await context.request.get(base+'/api/'+path)).json());
const title = 'TEST-'+Date.now();
try {
  await page.goto(base);
  await click('Создать мероприятие');
  await page.getByLabel('Название',{exact:true}).fill(title);
  await page.getByLabel('Собственные каналы через запятую').fill('TEST A, TEST B');
  await page.getByLabel('Аудитория',{exact:true}).fill('TEST isolated audience');
  const cost = page.getByLabel('Стоимость площадки, ₽');
  await cost.fill('1');
  await click('Подобрать даты');
  await page.getByText(/Подходящих дат нет/).waitFor();
  await cost.fill('0');
  await click('Добавить интервал');
  await page.locator('input[type=time]').nth(0).fill('12:00');
  await page.locator('input[type=time]').nth(1).fill('14:00');
  await click('Подобрать даты');
  if (process.env.TEST_AI) {
    await text('ИИ · ранжирование каналов');
  } else {
    await text('Режим правил · без ИИ');
    if (process.env.TEST_FALLBACK) await text('Ранжирование ИИ недоступно, применены правила');
  }
  await page.locator('.line').filter({hasText:'12:00'}).getByRole('button',{name:'Выбрать',exact:true}).click();
  await text('План сохранён на сервере');
  await click('Подобрать каналы');
  const check = page.getByRole('checkbox',{name:'TEST A'});
  await check.click();
  await page.waitForFunction(()=>!document.querySelector('main').inert);
  assert.equal(await check.isChecked(),false);
  await check.click();
  await page.waitForFunction(()=>!document.querySelector("main").inert);
  assert.equal(await check.isChecked(),true);
  await click('Открыть план');
  const action = page.getByLabel('Действие',{exact:true}).first();
  await action.fill('TEST edited');
  await click('Сохранить план');
  await text('План сохранён на сервере');
  await page.reload();
  await page.locator('.line').filter({hasText:title}).getByText('Продолжить').click();
  await click('Подобрать каналы');
  await click('Открыть план');
  assert.equal(await action.inputValue(),'TEST edited');
  await click('К материалам');
  for (const name of ["TEST A", "TEST B"]) {
    const line=page.locator(".line").filter({hasText:name});
    await line.getByText("Создать ссылку").click();
    await line.locator("a").waitFor();
  }
  await page.locator('a[href*="/r/"]').nth(1).waitFor();
  const urls = await Promise.all(["TEST A","TEST B"].map(name =>
    page.locator(".line").filter({hasText:name}).locator("a").getAttribute("href")));
  assert.equal(new Set(urls).size,2);
  const plan = (await api('plans')).find(p=>p.params.title===title);
  assert.equal(plan.selectedDate,'2027-01-25');
  assert.equal(Object.keys(plan.links).length,2);
  for (const [i,url] of urls.entries()){
    const reg = await context.newPage();
    const calls=[];
    reg.on('request',r=>calls.push(r.url()));
    await reg.goto(url);
    assert.equal(reg.url(),base+'/register?code='+url.split('/').pop());
    await reg.getByText('Тестовая регистрация').waitFor();
    if (!i) for(let j=0;j<2;j++){
      await reg.getByRole('button',{name:'Подтвердить регистрацию'}).click();
      await reg.getByText('Регистрация подтверждена').waitFor();
      await reg.reload();
    }
    assert.ok(!calls.some(x=>x.includes('/api/plans')));
    await reg.close();
  }
  await click('К результатам');
  await text('Регистрации — 1');
  await text('Регистрации — 0');
  const stats=await api('stats?campaignId='+plan.campaignId);
  const pairs=["TEST A","TEST B"].map(name=>stats.find(x=>x.positionId===plan.recommendations.channels.find(c=>c.name===name).id)).map(x=>[x.clicks,x.signups]);
  assert.deepEqual(pairs,[[1,1],[1,0]]);
  await click("Обзор");
  await click('Создать мероприятие');
  await page.getByLabel('Собственные каналы через запятую').fill('');
  await page.getByLabel("Аудитория",{exact:true}).fill("TEST no-match");
  await click('Подобрать даты');
  await click('Подобрать каналы');
  await text('Каналов нет. План доступен без них.');
  await page.setViewportSize({width:390,height:844});
  await click('Открыть план');
  await action.waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await click('Меню');
  await click('Обзор');
  await text('Рабочее пространство');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:1320,height:920});
  await click('Создать мероприятие');
  await page.getByLabel('Аудитория',{exact:true}).fill('стартапы');
  await click('Подобрать даты');
  await text('События с похожей аудиторией');
  if (process.env.TEST_AI) await text('ИИ · ранжирование каналов');
  await page.locator('details summary').first().click();
  await page.getByText('Срок из карточки · не указан').first().waitFor();
  await click('Подобрать каналы');
  await page.getByText(/Публикация на внешних ресурсах/).waitFor();
  assert.ok(await page.locator('input[type=checkbox]').count() > 0);
  assert.equal(await page.locator('input:checked').count(),0);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({campaignId:plan.campaignId,mode:plan.recommendations.mode,pairs,edited:plan.actions[0],errors}));
} catch(e){
  console.error((await page.locator('body').innerText()).slice(-1100));
  throw e;
} finally {await browser.close();}
