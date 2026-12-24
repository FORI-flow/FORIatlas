import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.TEST_BASE||'http://127.0.0.1:18126';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-first-run']});
const context=await browser.newContext({viewport:{width:1440,height:900},userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36"});
const page=await context.newPage();page.setDefaultTimeout(10000);
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const b=name=>page.getByRole('button',{name,exact:true}).first();
const ready=()=>page.waitForFunction(()=>!document.querySelector('main')?.inert);
const shot=async n=>{if(process.env.TEST_SHOTS){fs.mkdirSync(process.env.TEST_SHOTS,{recursive:true});await page.screenshot({path:process.env.TEST_SHOTS+'/'+n+'.png',fullPage:true})}};
try{
 await page.goto(base);await b('Создать мероприятие').waitFor();await shot('01-workspace');
 await b('Создать мероприятие').click();await b('Заполнить пример').click();await shot('02-create');
 await b('Подобрать даты').click();await page.getByRole('heading',{name:'Когда лучше провести мероприятие?'}).waitFor();await shot('03-dates');
 await b('Утвердить дату').click();await page.getByRole('heading',{name:'Где найти вашу аудиторию?'}).waitFor();await ready();
 const channels=page.locator('input[type=checkbox]');assert.equal(await channels.count(),3);
 await channels.nth(0).click();await ready();await page.waitForFunction(()=>document.querySelectorAll("input:checked").length===1);await channels.nth(1).click();await ready();await page.waitForFunction(()=>document.querySelectorAll("input:checked").length===2);assert.equal(await page.locator('input:checked').count(),2);await shot('04-channels');
 await b('Сформировать план').click();await page.getByRole('heading',{name:'Ваш план готов'}).waitFor();await ready();
 assert.equal(await page.getByLabel('Действие',{exact:true}).count(),11);await shot('05-plan');
 await b('Подготовить материалы').click();await page.getByRole('heading',{name:'Материалы для продвижения'}).waitFor();await ready();
 await b('Подготовить черновики').click();await page.getByText('Шаблон: ИИ не использован').waitFor();await ready();
 let plans=await (await context.request.get(base+'/api/plans')).json();let plan=plans[0];assert.equal(Object.keys(plan.links).length,1);assert.ok(Object.values(plan.materials)[0].letter.includes('Пицца-питч МФТИ'));await shot('06-materials');
 await page.getByRole('button',{name:'Демо · клуб технологических стартапов',exact:true}).click();
 await b('Подготовить черновики').click();await page.getByText('Шаблон: ИИ не использован').waitFor();await ready();
 plans=await (await context.request.get(base+'/api/plans')).json();plan=plans[0];assert.equal(Object.keys(plan.links).length,2);
 for(const [i,url] of Object.values(plan.links).entries()){
   const reg=await context.newPage();
   for(let j=0;j<(i===0?3:2);j++)await reg.goto(base+url);
   if(i===0){await reg.getByRole('button',{name:'Подтвердить регистрацию'}).click();await reg.getByText('Регистрация подтверждена').waitFor();}
   await reg.close();
 }
 await b('К результатам').click();await page.getByRole('heading',{name:'Результаты кампании'}).first().waitFor();await ready();await shot('07-results');
 const stats=await (await context.request.get(base+'/api/stats?campaignId='+plan.campaignId)).json();
 assert.equal(stats.reduce((a,x)=>a+x.clicks,0),5);assert.equal(stats.reduce((a,x)=>a+x.signups,0),1);
 await page.reload();await b('Продолжить').waitFor();await b('Продолжить').click();await ready();
 await page.setViewportSize({width:390,height:844});await shot('08-mobile');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow');
 await page.setViewportSize({width:1440,height:900});
 await b('Обзор').click();await page.getByRole('heading',{name:'Рабочее пространство'}).waitFor();await shot('09-overview-active');
 await b('Мероприятия').click();await page.getByRole('heading',{name:'Мероприятия'}).waitFor();await shot('10-event-cards');
 await b('База событий').click();await page.getByRole('heading',{name:'База событий'}).waitFor();await ready();
 await page.getByLabel('Ссылка на публичный пост').fill('https://t.me/atlas_demo_test/123');
 await page.getByLabel('Текст анонса').fill('Демо · проверка конкурирующего события\n25 января 2027, 18:00\nСобытие для теста');
 await b('Разобрать анонс').click();await page.getByRole('heading',{name:'Проверьте карточку'}).waitFor();await ready();
 assert.equal(await page.getByLabel('Дата',{exact:true}).inputValue(),'2027-01-25');
 await page.getByLabel('Город / Онлайн').fill('Долгопрудный');await page.getByLabel('Аудитория',{exact:true}).fill('Студенты');
 await page.getByRole('checkbox',{name:/Проверил дату/}).check();
 await shot('11-import-preview');await b('Добавить в базу').click();await page.getByText('Событие добавлено. Учтётся в новых рекомендациях.').waitFor();await ready();await shot('12-import-saved');
 assert.equal((await (await context.request.get(base+'/api/catalog')).json()).length,1);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({date:plan.selectedDate,channels:plan.selectedChannelIds.length,statistics:stats,errors}));
 }catch(e){console.error((await page.locator('body').innerText()).slice(0,3500));throw e}finally{await browser.close()}
