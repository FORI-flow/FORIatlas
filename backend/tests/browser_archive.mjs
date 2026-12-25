import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.TEST_BASE||'http://127.0.0.1:18127';
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'chrome'}),headless:true,args:['--no-first-run','--no-sandbox']});
const context=await browser.newContext({viewport:{width:1440,height:900}});
const page=await context.newPage();page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
const b=name=>page.getByRole('button',{name,exact:true}).first();
const archive=async()=>{page.once('dialog',d=>d.accept());await b('В архив').click()};
try{
 await page.goto(base);await b('Попробовать демо').waitFor();
 const params={eventType:"Семинар",title:"МИРЭА ПИТЧ — тест",topic:"Стартапы",audience:"Студенты",city:"Долгопрудный",format:"Очный",budget:0,goal:"50",start:"2027-01-15",end:"2027-01-30",venues:[{id:"room",name:"МФТИ",cost:0,availableDates:["2027-01-25"]}],constraints:{excludedDates:[]}};
 const rec={mode:"rules",recommendedDates:[{date:"2027-01-25",venueId:"room",time:null,reason:"Тест",conflicts:[]}],channels:[],actions:[],warnings:[]};
 const id=crypto.randomUUID();const create=await context.request.post(base+'/api/plans',{data:{campaignId:id,params,recommendations:rec,selectedDate:"2027-01-25",selectedChannelIds:[],actions:[],links:{}}});assert.equal(create.status(),200,await create.text());
 await page.reload();await b('Планирование').click();await page.getByText('МИРЭА ПИТЧ — тест',{exact:true}).first().waitFor();await archive();await page.getByText('Мероприятие в архиве. Восстановить можно в разделе «Кампании» → «Архив».').waitFor();
 assert.equal((await (await context.request.get(base+'/api/plans')).json()).length,0);
 await b('Кампании').click();await b('Восстановить').waitFor();await b('Восстановить').click();await page.getByText('Восстановлено.',{exact:true}).waitFor();assert.equal((await (await context.request.get(base+'/api/plans')).json()).length,1);
 await b('Попробовать демо').click();await b('Получить ссылки').click();await page.getByText('План сохранён. У каждого размещения своя ссылка.').waitFor();
 const campaign=(await (await context.request.get(base+'/api/campaigns')).json())[0];
 await b('К списку').click();await archive();await page.getByText('Кампания в архиве. Можно восстановить.').waitFor();assert.deepEqual(await (await context.request.get(base+'/api/campaigns')).json(),[]);
 await b('Восстановить').click();await page.getByText('Восстановлено.',{exact:true}).waitFor();const restored=(await (await context.request.get(base+'/api/campaigns')).json())[0];assert.deepEqual(restored.placements.map(x=>x.code),campaign.placements.map(x=>x.code));assert.deepEqual(errors,[]);
 console.log(JSON.stringify({eventArchived:true,eventRestored:true,campaignArchived:true,campaignRestored:true,linksPreserved:true,errors}));
 }catch(e){console.error((await page.locator('body').innerText()).slice(0,3200));throw e}finally{try{await context.request.post(base+'/api/reset',{data:{}})}catch{}await browser.close()}
