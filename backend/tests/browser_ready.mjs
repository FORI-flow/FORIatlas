import {createRequire} from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.TEST_BASE||"http://127.0.0.1:18128";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:["--no-sandbox","--no-first-run"]});
const ctx=await browser.newContext({viewport:{width:1440,height:900},permissions:["clipboard-read","clipboard-write"],userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36"});
const page=await ctx.newPage();page.setDefaultTimeout(45000);const errors=[];page.on("pageerror",e=>errors.push(e.message));
const b=name=>page.getByRole("button",{name,exact:true}).filter({visible:true}).first();
const ready=()=>page.waitForFunction(()=>document.querySelector(".campaign-workspace")?.getAttribute("aria-busy")==="false");
const shot=async n=>{if(process.env.TEST_SHOTS){fs.mkdirSync(process.env.TEST_SHOTS,{recursive:true});await page.screenshot({path:process.env.TEST_SHOTS+"/"+n+".png",fullPage:true})}};
const detail=async()=>{const p=(await(await ctx.request.get(base+"/api/campaigns")).json()).find(x=>x.demoBaseline);assert.ok(p);return p};
try{
 await page.goto(base+"/?demo=ready",{waitUntil:"domcontentloaded",timeout:90000});
 await page.getByText("Учебные данные",{exact:true}).waitFor();await ready();
 let p=await detail();assert.equal(p.summary.clicks,280);assert.equal(p.summary.signups,70);
 assert.equal(p.placements.length,2);assert.notEqual(p.placements[0].code,p.placements[1].code);assert.ok(p.placements.every(x=>x.illustrativeTarget.includes("utm_content=")));
 await shot("01-overview");
 await b("К списку").click();await b("Готовый демо-план").waitFor();await ready();await shot("02-events");
 await b("Готовый демо-план").click();await page.getByText("Учебные данные",{exact:true}).waitFor();await ready();
 assert.equal((await detail()).campaignId,p.campaignId); await b("Аналитика").click();await ready();await shot("03-analytics");
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await shot("04-mobile");await page.setViewportSize({width:1440,height:900});
 await b("Продвижение").click();await page.getByRole("button",{name:"Копировать ссылку",exact:true}).first().waitFor();await shot("05-promotion");
 const visitor=await ctx.newPage();await visitor.goto(p.placements[0].link);await visitor.getByRole("button",{name:"Подтвердить регистрацию"}).click();await visitor.getByText("Регистрация подтверждена").waitFor();await visitor.close();
 await b("Аналитика").click();await ready();let next=await detail();assert.equal(next.summary.clicks,281);assert.equal(next.summary.signups,71);await shot("06-after-test");
 await b("ИИ-помощник").click();await page.getByRole("dialog",{name:"ИИ-помощник"}).waitFor();await shot("07-assistant");
 assert.deepEqual(errors,[]);console.log("PASS READY",next.summary.clicks,next.summary.signups,p.campaignId);
}finally{try{console.log("TEST CLEANUP",(await ctx.request.post(base+"/api/reset",{data:{}})).status())}catch{}await browser.close()}
