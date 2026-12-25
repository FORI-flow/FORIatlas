import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.TEST_BASE||'http://127.0.0.1:18126';
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'}),headless:true,args:['--no-first-run','--no-sandbox']});
const context=await browser.newContext({viewport:{width:1440,height:900},userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36"});
const page=await context.newPage();page.setDefaultTimeout(25000);
const errors=[];const modes=[];const mobileChecks=[];const started=Date.now();page.on('pageerror',e=>errors.push(e.message));
const b=name=>page.getByRole('button',{name,exact:true}).first();
const ready=()=>page.waitForFunction(()=>!document.querySelector('main')?.inert);
const mobileCheck=async name=>{await page.evaluate(()=>window.scrollTo(0,0));await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);const bounds=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,header:document.querySelector('header').getBoundingClientRect().bottom,title:document.querySelector('h1').getBoundingClientRect().top}));assert.equal(bounds.overflow,false,name+': mobile overflow');assert.ok(bounds.title>=bounds.header,name+': sticky header overlap');mobileChecks.push(name);await page.setViewportSize({width:1440,height:900});};
const shot=async n=>{if(process.env.TEST_SHOTS){fs.mkdirSync(process.env.TEST_SHOTS,{recursive:true});await page.screenshot({path:process.env.TEST_SHOTS+'/'+n+'.png',fullPage:true})}};
try{
 await page.goto(base);await b('Планирование').waitFor();await b('Планирование').click();await b('Создать мероприятие').waitFor();await shot('01-workspace');await mobileCheck('overview');
 await ready();const directory=await (await context.request.get(base+'/api/events')).json();assert.equal(directory.length,15);assert.equal(directory.filter(e=>e.review==='true').length,4);
 assert.ok(await page.locator('.mini-calendar .calendar-dots i').count()>0);
 await b('Календарь').click();await page.getByRole('heading',{name:'Календарь',exact:true}).waitFor();await ready();
 assert.ok(await page.locator('.full-calendar .calendar-chip').count()>0);await shot('00-calendar');await mobileCheck('calendar');
 await page.getByRole('button',{name:/2027-01-26, событий:/}).click();assert.ok(await page.getByText('Требуется ручная сверка. Не используется в подборе.').count()>0);
 await b('Справочник каналов').click();await page.getByRole('heading',{name:'Каналы привлечения'}).waitFor();assert.ok(await page.locator('.directory-channel').count()>0);await shot('00-channels-directory');
 await b('Отчёты событий').click();await page.getByText('Демо-данные · пример интерфейса').waitFor();await page.getByRole('img',{name:/Динамика подтверждённых регистраций: 34/}).waitFor();await page.getByLabel('Период графика').selectOption('week');
 assert.match(await page.locator('.report-numbers').innerText(),/23/);
 const file=page.waitForEvent('download');await b("Экспорт отчёта").click();
 const csv=fs.readFileSync(await(await file).path(),"utf8")
 assert.ok(csv.includes('2027-01-18')&&csv.includes('Нет данных'))
 await page.getByLabel('Период графика').selectOption('all');await shot('00-analytics-example');await mobileCheck('analytics-example');await b('По неделям').click();await b('По дням').click();await b('Планирование').click();

 await b('Создать мероприятие').click();await b('Заполнить пример').click();await ready();await shot('02-create');await mobileCheck('create');
 await b('Подобрать даты').click();await page.getByRole('heading',{name:'Когда лучше провести мероприятие?'}).waitFor();await shot('03-dates');await mobileCheck('dates');
 await b('Утвердить дату').click();await page.getByRole('heading',{name:'Каналы продвижения',exact:true}).waitFor();await ready();
 const channels=page.locator('input[type=checkbox]');assert.equal(await channels.count(),3);
 await channels.nth(0).click();await ready();await page.waitForFunction(()=>document.querySelectorAll("input:checked").length===1);await channels.nth(1).click();await ready();await page.waitForFunction(()=>document.querySelectorAll("input:checked").length===2);assert.equal(await page.locator('input:checked').count(),2);await shot('04-channels');await mobileCheck('channels');
 await b('Сформировать план').click();await page.getByRole('heading',{name:'Ваш план готов'}).waitFor();await ready();
 assert.equal(await page.getByLabel('Действие',{exact:true}).count(),11);await b("Добавить действие").click()
 await page.getByLabel("Действие",{exact:true}).last().fill("Тестовая задача")
 assert.equal(await page.getByLabel("Действие",{exact:true}).count(),12)
 await page.getByLabel("Удалить задачу").last().click()
 await page.locator(".plan-list input[type=checkbox]").first().check()
 await b("Сохранить план").click();await ready()
 const savedPlan=(await (await context.request.get(base+"/api/plans")).json())[0]
 assert.equal(savedPlan.actions.length,11);assert.ok(savedPlan.actions[0].done)
 await shot('05-plan');await mobileCheck('plan');
 await b('Подготовить материалы').click();await page.getByRole('heading',{name:'Материалы для продвижения'}).waitFor();await ready();
 await b('Подготовить черновики').click();await page.getByText(/Шаблон: ИИ не использован|Черновик модели; проверьте содержание перед отправкой/).waitFor();await ready();
 let plans=await (await context.request.get(base+'/api/plans')).json();let plan=plans[0];assert.equal(Object.keys(plan.links).length,1);assert.ok(Object.values(plan.materials)[0].letter.includes('Пицца-питч МФТИ'));modes.push(Object.values(plan.materials)[0].mode);await shot('06-materials');
 const firstId=Object.keys(plan.materials)[0];const secondId=plan.selectedChannelIds.find(id=>id!==firstId);const secondName=plan.recommendations.channels.find(x=>x.id===secondId).name;await page.getByRole('button',{name:secondName,exact:true}).click();
 await b('Подготовить черновики').click();await page.getByText(/Шаблон: ИИ не использован|Черновик модели; проверьте содержание перед отправкой/).waitFor();await ready();
 plans=await (await context.request.get(base+'/api/plans')).json();plan=plans[0];assert.equal(Object.keys(plan.links).length,2);modes.push(plan.materials[secondId].mode);await mobileCheck('materials');
 for(const [i,url] of Object.values(plan.links).entries()){
   const reg=await context.newPage();
   for(let j=0;j<(i===0?3:2);j++)await reg.goto(base+url);
   if(i===0){await reg.getByRole('button',{name:'Подтвердить регистрацию'}).click();await reg.getByText('Регистрация подтверждена').waitFor();}
   await reg.close();
 }
 await b('К результатам').click();await page.getByRole('heading',{name:'Отчёты событий'}).first().waitFor();await ready();await b('Получить совет ИИ').click();await ready();await page.getByText(/Рекомендация, не гарантированный результат/).waitFor();await page.getByLabel("Период графика").selectOption("week");await b("Получить совет ИИ").click();await ready();await page.getByText(/За 7 дн. 5 перех./).waitFor();await shot('07-results');
 await page.getByLabel("Период графика").selectOption("all")
 const cost=page.getByLabel("Фактические расходы, ₽")
 await cost.fill("750");await cost.blur();await ready()
 await page.getByText("750.00 ₽ за регистрацию").waitFor()
 await b("Обновить").click();await ready()
 await page.getByText("750.00 ₽ за регистрацию").waitFor()
 await mobileCheck('analytics');
 const stats=await (await context.request.get(base+'/api/stats?campaignId='+plan.campaignId)).json();
 assert.equal(stats.reduce((a,x)=>a+x.clicks,0),5);assert.equal(stats.reduce((a,x)=>a+x.signups,0),1);
 await page.reload();await b('Планирование').waitFor();await b('Планирование').click();await b('Продолжить').waitFor();await b('Продолжить').click();await ready();
 await page.setViewportSize({width:390,height:844});await shot('08-mobile');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow');
 await page.setViewportSize({width:1440,height:900});
 await b('Планирование').click();await page.getByRole('heading',{name:'Планирование'}).waitFor();await shot('09-overview-active');
 await b('Мероприятия').click();await page.getByRole('heading',{name:'Мероприятия'}).waitFor();await page.locator('.event-record summary').first().click();await b("Получить совет ИИ").click();await ready();await page.getByText(/Ближайшая задача|Пропущен срок/).waitFor();await shot('10-event-cards');await mobileCheck('events');
 await b('Календарь').click();await b('Импорт анонсов').click();await page.getByRole('heading',{name:'Импорт анонсов'}).waitFor();await ready();
 await page.getByLabel('Ссылка на публичный пост').fill('https://t.me/atlas_demo_test/123');
 await page.getByLabel('Текст анонса').fill('Демо · проверка конкурирующего события\n25 января 2027, 18:00\nСобытие для теста');
 await b('Разобрать анонс').click();await page.getByRole('heading',{name:'Проверьте карточку'}).waitFor();await ready();
 assert.equal(await page.getByLabel('Дата',{exact:true}).inputValue(),'2027-01-25');await b('ИИ: разобрать сроки').click();await page.getByRole('heading',{name:'Анализ сроков'}).waitFor();await ready();
 await page.getByLabel('Город / Онлайн').fill('Долгопрудный');await page.getByLabel('Аудитория',{exact:true}).fill('Студенты');
 await page.getByRole('checkbox',{name:/Проверил дату/}).check();
 await shot('11-import-preview');await b('Добавить в базу').click();await page.getByText('Событие добавлено. Учтётся в новых рекомендациях.').waitFor();await ready();await shot('12-import-saved');
 assert.equal((await (await context.request.get(base+'/api/catalog')).json()).length,1);await mobileCheck('catalog');
 await page.getByText('Загрузить готовую базу событий (CSV)',{exact:true}).click();
 await page.locator('input[type=file]').setInputFiles({name:'demo-events.csv',mimeType:'text/csv',buffer:Buffer.from('id;title;city;start;end;audience;source;review;channels\n1;Демо — CSV;Долгопрудный;2027-01-25;2027-01-25;Студенты;https://example.org/csv-demo;false;Канал демо\n2;Демо — на проверке;Долгопрудный;2027-01-28;2027-01-28;Студенты;https://example.org/csv-review;true;Канал демо')});
 await b('Проверить CSV').click();await page.getByText('2 корректных по формату · 1 на проверке · 0 с ошибками').waitFor();
 await page.getByRole('checkbox',{name:/Проверил источники/}).check();await b('Импортировать CSV').click();await page.getByText('Добавлено: 2 · дубликаты: 0 · отклонено: 0').waitFor();
 assert.equal((await (await context.request.get(base+'/api/catalog')).json()).length,3);await shot('13-csv-import');
 await b('Планирование').click();await b('Создать мероприятие').click();await b('Заполнить пример').click();await b('Мои источники').click();
 await b('Подобрать даты').click();await page.getByRole('heading',{name:'Когда лучше провести мероприятие?'}).waitFor();await ready();
 const importedPlans=await (await context.request.get(base+'/api/plans')).json();
 const importedPlan=importedPlans.find(x=>x.recommendations.sourceMode==='imported');
 assert.ok(importedPlan);assert.ok(importedPlan.recommendations.eventReferences.length>0);
 assert.ok(importedPlan.recommendations.eventReferences.every(x=>x.id.startsWith('tg-')||x.id.startsWith('csv-')||x.origin==='team'));assert.ok(importedPlan.recommendations.eventReferences.some(x=>x.origin==='team'));
 assert.ok(importedPlan.recommendations.eventReferences.every(x=>!x.title.includes('на проверке')));
 await shot('14-imported-only');


 assert.deepEqual(errors,[]);
 const cleanup=await context.request.post(base+'/api/reset',{data:{}});assert.equal(cleanup.status(),200);
 console.log(JSON.stringify({date:plan.selectedDate,channels:plan.selectedChannelIds.length,statistics:stats,planMode:plan.recommendations.mode,materialModes:modes,mobileChecks,elapsedSec:Math.round((Date.now()-started)/1000),errors}));
 }catch(e){console.error((await page.locator('body').innerText()).slice(0,3500));throw e}finally{await browser.close()}
