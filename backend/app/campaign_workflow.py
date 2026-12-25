"""Campaign-first workflow. Legacy campaigns and tracking rows remain untouched.
New placement/version metadata maps to the existing atlas_links and click tables.
"""
import csv
import hashlib
import io
import ipaddress
import json
import os
import re
import secrets
from datetime import date, datetime, timedelta
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode
from zoneinfo import ZoneInfo
from fastapi import Request, Response, HTTPException

MOSCOW = ZoneInfo("Europe/Moscow")
TYPES = {"telegram":"Telegram","email":"Письмо вузу","vk":"VK","site":"Сайт","other":"Другое"}
STATUSES = ("draft","ready","sent","published")
MANAGED = {"utm_source","utm_medium","utm_campaign","utm_content"}
ID = re.compile(r"[A-Za-z0-9_-]{1,80}\Z")
SCHEMA = """
CREATE TABLE IF NOT EXISTS atlas_placement_links (campaign TEXT NOT NULL, placement TEXT NOT NULL, revision INTEGER NOT NULL, code TEXT NOT NULL UNIQUE, source_target TEXT NOT NULL, PRIMARY KEY(campaign,placement,revision));
CREATE TABLE IF NOT EXISTS atlas_event_drafts (owner TEXT NOT NULL, campaign TEXT NOT NULL, payload TEXT NOT NULL, modified TEXT NOT NULL, PRIMARY KEY(owner,campaign));
CREATE TABLE IF NOT EXISTS atlas_legacy_backups (owner TEXT NOT NULL, campaign TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(owner,campaign));
CREATE TABLE IF NOT EXISTS atlas_event_threads (owner TEXT NOT NULL, campaign TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(owner,campaign));
CREATE TABLE IF NOT EXISTS atlas_workflow_drafts (owner TEXT PRIMARY KEY, payload TEXT NOT NULL);
"""

def moscow_day():
    return datetime.now(MOSCOW).date().isoformat()

def fail(msg, status=400):
    raise HTTPException(status, msg)

def ident(value):
    if not isinstance(value,str) or not ID.fullmatch(value): fail("Некорректный идентификатор")
    return value

def clean(value, size, required=False):
    if not isinstance(value,str) or len(value)>size or (required and not value.strip()): fail("Проверьте текстовые поля")
    return value.strip()

def parse_date(value):
    try:
        if not isinstance(value,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",value): raise ValueError()
        return date.fromisoformat(value)
    except ValueError: fail("Проверьте дату")

def valid_https(value):
    value=clean(value,2048,True)
    if any(ord(x)<33 for x in value) or "\\" in value: fail("Некорректный HTTPS-адрес")
    try:
        u=urlsplit(value); host=u.hostname
        if u.scheme!="https" or not host or u.username or u.password or u.port not in (None,443): fail("Нужен публичный HTTPS-адрес без логина и пароля")
        if host=="localhost" or host.endswith((".local",".internal",".localhost")) or "." not in host: fail("Нужен публичный HTTPS-адрес")
        try:
            if not ipaddress.ip_address(host).is_global: fail("Нужен публичный HTTPS-адрес")
        except ValueError: pass
    except ValueError: fail("Некорректный HTTPS-адрес")
    return value

def utm_target(url, campaign, channel, placement, revision):
    u=urlsplit(valid_https(url))
    pairs=parse_qsl(u.query,keep_blank_values=True,max_num_fields=1000)
    if any(k.lower() in {"signature","sig","token","signed","x-amz-signature","x-goog-signature","expires"} or k.lower().startswith(("x-amz-","x-goog-")) for k,v in pairs):
        fail("Подписанная ссылка: используйте обычный адрес регистрации без подписи/токена")
    conflicts=sorted({k.lower() for k,v in pairs if k.lower() in MANAGED})
    kind=channel["type"]
    source=kind if kind in ("telegram","vk") else "partner_"+channel["id"]
    medium={"telegram":"social","vk":"social","email":"email","site":"referral","other":"referral"}[kind]
    params={"utm_source":source,"utm_medium":medium,"utm_campaign":campaign,"utm_content":f"{placement}_v{revision}"}
    result=urlunsplit((u.scheme,u.netloc,u.path,urlencode([(k,v) for k,v in pairs if k.lower() not in MANAGED]+list(params.items())),u.fragment))
    return result,conflicts,params

def suggested_dates(start,end,today=None):
    today=today or parse_date(moscow_day())
    first=max(parse_date(start),today); last=parse_date(end)
    if first>last: return []
    if (last-first).days<3: return [(first.isoformat(),"Одно объявление: короткое окно набора")]
    reminder=last-timedelta(days=1)
    return [(first.isoformat(),"Анонс в начале набора"),(reminder.isoformat(),"Напоминание за день до закрытия набора")]

def template(p,ch):
    desc=p["description"].strip()
    if ch["type"]=="email":
        return f'Здравствуйте! Просим разместить анонс «{p["title"]}» для аудитории: {p["audience"]}.\n{desc}\nНабор до {p["end"]}. Будем благодарны за распространение информации.'
    return f'«{p["title"]}»\nДля кого: {p["audience"]}.\n{desc}\nРегистрация до {p["end"]}. Присоединяйтесь!'

def safe_public(*values):
    # Opt-in and conservative screen: never send destination URLs, contacts or drafts with personal contacts.
    return not any(re.search(r"https?://|www\.|(?:t\.me|vk\.com|wa\.me)/|(?<!\w)@[\w_]{3,}|[\w.+-]+@[\w.-]+\.[A-Za-zА-Яа-я]{2,}|(?<!\d)\+?\d[\d ()-]{8,}\d(?!\d)",v,re.I) for v in (re.sub(r"\b\d{4}-\d{2}-\d{2}\b","",value) for value in values))

def counted(request):
    agent=request.headers.get("user-agent","").lower()
    purpose=(request.headers.get("purpose","")+request.headers.get("sec-purpose","")).lower()
    return request.method=="GET" and bool(agent) and not any(tag in purpose for tag in ("prefetch","preview","prerender")) and request.headers.get("sec-fetch-mode","navigate")=="navigate" and not any(x in agent for x in ("bot","preview","crawler","curl","wget","python","headless","facebookexternalhit","telegrambot","vkshare","slackbot","discordbot","whatsapp/","linkedinbot"))

def normalize(body, old=None):
    p={"workflow":"campaign","campaignId":ident(body.get("campaignId")),"title":clean(body.get("title",""),180,True),"audience":clean(body.get("audience",""),240,True),"description":clean(body.get("description",""),1500),"start":parse_date(body.get("start")).isoformat(),"end":parse_date(body.get("end")).isoformat()}
    if p["start"]>p["end"]:fail("Начало набора позже окончания")
    goal=body.get("goal")
    if goal is not None and (type(goal)!=int or goal<1 or goal>10000000):
        fail("Цель должна быть целым числом от 1 до 10 000 000")
    p["goal"]=goal
    budget=body.get("budget")
    if budget is not None and (type(budget) not in (int,float) or not 0<=budget<=100000000):fail("Проверьте бюджет")
    p["eventDate"]=parse_date(body["eventDate"]).isoformat() if body.get("eventDate") else ""
    p["venue"]=clean(body.get("venue",""),180)
    tasks=body.get("tasks",[])
    if not isinstance(tasks,list) or len(tasks)>100:fail("Допустимо до 100 задач")
    p["tasks"]=[]
    for task in tasks:
        if not isinstance(task,dict):fail("Проверьте задачу")
        p["tasks"].append({"title":clean(task.get("title",""),200,True),"due":parse_date(task["due"]).isoformat(),"done":task.get("done") is True})
    p["budget"]=budget
    p["registrationUrl"]=clean(body.get("registrationUrl",""),2048)
    p["demoPreviewUrl"]=clean(body.get("demoPreviewUrl",""),2048)
    channels=body.get("channels")
    placements=body.get("placements")
    if not isinstance(channels,list) or len(channels)>50 or not isinstance(placements,list) or len(placements)>100 or bool(channels)!=bool(placements):fail("Добавьте каналы и размещения (до 100)")
    p["channels"]=[]; p["placements"]=[]
    for raw in channels:
        if not isinstance(raw,dict) or raw.get("type") not in TYPES:fail("Проверьте канал")
        ch={"id":ident(raw.get("id")),"type":raw["type"],"name":clean(raw.get("name",""),150,True),"contact":clean(raw.get("contact",""),500),"evidence":clean(raw.get("evidence",""),500)}
        p["channels"].append(ch)
    cmap={x["id"]:x for x in p["channels"]}
    if len(cmap)!=len(p["channels"]):fail("Повтор ID канала")
    omap={x["id"]:x for x in (old or {}).get("placements",[])}
    for raw in placements:
        if not isinstance(raw,dict):fail("Проверьте размещение")
        rid=ident(raw.get("id")); cid=ident(raw.get("channelId"))
        if cid not in cmap:fail("Выберите канал")
        status=raw.get("status","draft")
        if status not in STATUSES:fail("Некорректный статус")
        dt=parse_date(raw.get("date")).isoformat()
        prev=omap.get(rid)
        if not prev and dt<moscow_day():fail("Нельзя планировать задним числом")
        if prev and dt!=prev["date"] and dt<moscow_day():fail("Нельзя переносить размещение в прошлое")
        if prev and prev["channelId"]!=cid:fail("Канал сохранённого размещения неизменяем; создайте повтор")
        if prev and STATUSES.index(prev["status"])>STATUSES.index(status):fail("Нельзя отменить историю отправки; создайте повтор")
        item={"id":rid,"channelId":cid,"date":dt,"text":clean(raw.get("text",""),4000),"status":status,"proof":clean(raw.get("proof",""),500),"reason":clean(raw.get("reason",""),350)}
        item["history"]=list((prev or {}).get("history",[]))
        if prev and prev["status"] in ("sent","published") and any(prev.get(k)!=item.get(k) for k in ("text","date","status","proof")):
            item["history"].append({k:prev.get(k) for k in ("text","date","status","proof","link","target","revision")})
        if not item["text"]:item["text"]=template(p,cmap[cid])
        p["placements"].append(item)
    if len({x["id"] for x in p["placements"]})!=len(p["placements"]):fail("Повтор ID размещения")
    if not set(omap)<={x["id"] for x in p["placements"]}: fail("Сохранённые размещения нельзя удалять; история сохраняется")
    if old and not {x["id"] for x in old["channels"]}<=set(cmap):fail("Сохранённые каналы нельзя удалять")
    if old and any(cmap[x["id"]]["type"]!=x["type"] for x in old["channels"]):fail("Тип сохранённого канала неизменяем")
    p["warnings"]=[f'Размещение {cmap[x["channelId"]]["name"]}: дата {x["date"]} вне периода набора' for x in p["placements"] if not p["start"]<=x["date"]<=p["end"]]
    return p

def short_base(request):
    configured=os.getenv("BASE_URL")
    if configured:return configured.rstrip("/")
    # Only loopback in local development. Do not trust an arbitrary Host header.
    return "http://127.0.0.1:"+str(request.url.port or 8000)

def get_stats(c,p,start=None,end=None,channel=""):
    cmap={x["id"]:x for x in p["channels"]}; out=[]
    if start:parse_date(start)
    if end:parse_date(end)
    if start and end and start>end:fail("Проверьте период")
    signup_days={}
    for x in p["placements"]:
        if channel and x["channelId"]!=channel:continue
        links=c.execute("SELECT l.code,l.target FROM atlas_placement_links m JOIN atlas_links l ON l.code=m.code WHERE m.campaign=? AND m.placement=? ORDER BY m.revision",(p["campaignId"],x["id"])).fetchall()
        clicks={}; signs={}; known=bool(links) and all(t=="demo" for _,t in links)
        for code,target in links:
            for d,n in c.execute("SELECT day,COUNT(*) FROM atlas_clicks WHERE code=? GROUP BY day",(code,)).fetchall():
                if (not start or d>=start) and (not end or d<=end):clicks[d]=clicks.get(d,0)+n
            if known:
                for d,n in c.execute("SELECT day,COUNT(*) FROM atlas_registrations WHERE code=? GROUP BY day",(code,)).fetchall():
                    if (not start or d>=start) and (not end or d<=end):signs[d]=signs.get(d,0)+n
        for d,v in signs.items():signup_days[d]=signup_days.get(d,0)+v
        # A clearly marked teaching dataset is separate from recorded clicks.
        baseline=p.get("demoBaseline",{}).get(x["id"],[]) if p.get("demo") else []
        for d,click_count,signup_count in baseline:
            if (not start or d>=start) and (not end or d<=end):
                clicks[d]=clicks.get(d,0)+click_count
                if known:
                    signs[d]=signs.get(d,0)+signup_count
                    signup_days[d]=signup_days.get(d,0)+signup_count
        n=sum(clicks.values()); signups=sum(signs.values()) if known else None
        out.append({"placementId":x["id"],"channelId":x["channelId"],"channel":cmap[x["channelId"]]["name"],"type":cmap[x["channelId"]]["type"],"date":x["date"],"status":x["status"],"confirmed":x["status"]=="published" and bool(x["proof"]),"clicks":n,"signups":signups,"conversion":round(signups/n*100,1) if signups is not None and n else None,"days":[{"date":d,"clicks":v} for d,v in sorted(clicks.items())],"registrationSource":("Учебные данные + тестовая форма Atlas" if p.get("demoBaseline") else "Тестовая форма Atlas") if known else "Нет данных о регистрациях","linkVersions":len(links)})
    total=sum(x["clicks"] for x in out); days={}
    for x in out:
        x["share"]=round(x["clicks"]/total*100,1) if total else None
        for d in x["days"]:days[d["date"]]=days.get(d["date"],0)+d["clicks"]
    full=bool(out) and all(x["signups"] is not None for x in out)
    return {"rows":out,"signupDays":[{"date":d,"clicks":v} for d,v in sorted(signup_days.items())] if full else None,"clicks":total,"signups":sum(x["signups"] for x in out) if full else None,"knownPlacements":sum(x["signups"] is not None for x in out),"placements":len(out),"confirmed":sum(x["confirmed"] for x in out),"days":[{"date":d,"clicks":v} for d,v in sorted(days.items())],"timezone":"Europe/Moscow"}

def register_routes(app,db,session,campaign,utc,reserve_ai):
    def owned(c,owner,cid):
        p=campaign(c,owner,cid)
        if p.get("workflow")!="campaign":fail("Кампания не найдена",404)
        return p

    @app.post("/api/demo/ready")
    def ready_demo(request:Request,response:Response):
        owner,kind=session(request,response)
        if kind!="demo":fail("Учебный пример доступен только в деморежиме",403)
        cid="ready-"+hashlib.sha256(owner.encode()).hexdigest()[:32]
        today=parse_date(moscow_day())
        d=lambda offset:(today+timedelta(days=offset)).isoformat()
        with db() as c:
            existing=c.execute("SELECT payload FROM atlas_campaigns WHERE owner=? AND id=?",(owner,cid)).fetchone()
            if existing:
                p=owned(c,owner,cid)
                c.execute("DELETE FROM atlas_archives WHERE campaign=? AND owner=?",(cid,owner))
                return dict(p,summary=get_stats(c,p))
            chs=[{"id":"club","type":"telegram","name":"Telegram студенческого клуба","contact":"","evidence":"Учебный канал"},
                 {"id":"partner","type":"telegram","name":"Telegram партнёра","contact":"","evidence":"Учебный канал"}]
            p={"workflow":"campaign","campaignId":cid,"title":"ИИ-интенсив для студентов · учебный пример","audience":"Студенты и начинающие предприниматели","description":"Двухчасовой практикум: проверка бизнес-гипотез и создание первого прототипа с ИИ. Вымышленное мероприятие для проверки Atlas.","start":d(-6),"end":d(3),"eventDate":d(5),"venue":"Учебная аудитория","goal":100,"budget":0,"registrationUrl":"","demoPreviewUrl":"https://example.org/reg","demo":True,"channels":chs,"placements":[],"warnings":[],"tasks":[{"title":"Подготовить анонс и две ссылки","due":d(-6),"done":True},{"title":"Проверить результаты продвижения","due":d(0),"done":False},{"title":"Подготовить повторный анонс","due":d(1),"done":False}],"demoBaseline":{}}
            sample=[([12,22,18,31,24,44,35],[3,6,6,10,7,13,11]),([7,9,13,16,10,19,20],[1,1,2,2,2,3,3])]
            for ch,(clicks,signs) in zip(chs,sample):
                pid="post-"+ch["id"];code=secrets.token_urlsafe(18)
                x={"id":pid,"channelId":ch["id"],"date":d(-6),"text":template(p,ch),"status":"published","proof":"","reason":"Условная публикация в учебном примере","history":[],"code":code,"link":short_base(request)+"/r/"+code,"target":"demo","revision":1,"illustrativeTarget":utm_target(p["demoPreviewUrl"],cid,ch,pid,1)[0]}
                p["placements"].append(x)
                p["demoBaseline"][pid]=[[d(i-6),n,k] for i,(n,k) in enumerate(zip(clicks,signs))]
            modified=utc()
            # Idempotent under simultaneous requests; fixture has no access to other owners.
            claimed=c.execute("INSERT INTO atlas_campaigns VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING",(cid,owner,json.dumps(p,ensure_ascii=False),1,modified))
            if claimed.rowcount!=1:
                existing=owned(c,owner,cid)
                return dict(existing,summary=get_stats(c,existing))
            for x in p["placements"]:
                c.execute("INSERT INTO atlas_links VALUES (?,?,?,?)",(x["code"],cid,f"placement:{x['id']}:1","demo"))
                c.execute("INSERT INTO atlas_placement_links VALUES (?,?,?,?,?)",(cid,x["id"],1,x["code"],"demo"))
            return dict(p,version=1,modifiedAt=modified,summary=get_stats(c,p))

    @app.get("/api/campaigns")
    def list_campaigns(request:Request,response:Response):
        owner,_=session(request,response)
        with db() as c:
            out=[]
            for row in c.execute("SELECT payload,version,modified FROM atlas_campaigns WHERE owner=? AND id NOT IN (SELECT campaign FROM atlas_archives WHERE owner=?) ORDER BY modified DESC",(owner,owner)).fetchall():
                p=dict(json.loads(row[0]),version=row[1],modifiedAt=row[2])
                if p.get("workflow")=="campaign":
                    p["summary"]=get_stats(c,p);out.append(p)
            return out

    def migrate_draft(c,owner):
        old=c.execute("SELECT payload FROM atlas_workflow_drafts WHERE owner=?",(owner,)).fetchone()
        if old:
            cid=json.loads(old[0]).get("campaignId")
            if isinstance(cid,str):
                c.execute("INSERT INTO atlas_event_drafts VALUES (?,?,?,?) ON CONFLICT(owner,campaign) DO NOTHING",(owner,cid,old[0],""))
                c.execute("DELETE FROM atlas_workflow_drafts WHERE owner=?",(owner,))

    @app.post("/api/campaigns/{cid}/convert")
    def convert_legacy(cid:str,request:Request,response:Response,body:dict):
        owner,kind=session(request,response);ident(cid)
        if body.get("confirmed") is not True:fail("Подтвердите перенос старого плана")
        with db() as c:
            raw=c.execute("SELECT payload,version FROM atlas_campaigns WHERE owner=? AND id=?",(owner,cid)).fetchone()
            if not raw:fail("Мероприятие не найдено",404)
            if c.execute("SELECT 1 FROM atlas_archives WHERE owner=? AND campaign=?",(owner,cid)).fetchone():fail("Сначала восстановите мероприятие из архива",409)
            old=json.loads(raw[0]);version=raw[1]
            if old.get("workflow")=="campaign":return dict(old,version=version,summary=get_stats(c,old))
            params=old.get("params",{}); rec=old.get("recommendations",{}); date=parse_date(old["selectedDate"]).isoformat()
            links=c.execute("SELECT channel,code,target FROM atlas_links WHERE campaign=?",(cid,)).fetchall()
            existing={ch:(code,target) for ch,code,target in links}
            if kind=="demo" and any(t!="demo" for _,_,t in links):fail("Старый план содержит внешние ссылки; перенос требует отдельной проверки",409)
            source="demo" if kind=="demo" else valid_https(params.get("registrationUrl",""))
            if kind!="demo" and any(t!=source for _,_,t in links):fail("Старые адреса отличаются. Откройте прежний редактор для проверки",409)
            picked=list(dict.fromkeys(old.get("selectedChannelIds",[])+list(existing)))
            by_id={x.get("id"):x for x in rec.get("channels",[])}
            if len(picked)>50 or any(k not in by_id for k in picked):fail("Не удалось однозначно связать старые каналы; данные сохранены",409)
            goal=params.get("goal");goal=int(goal) if str(goal).isdigit() and 0<int(goal)<=10000000 else None
            venue=next((x.get("name","") for x in params.get("venues",[]) if x.get("id")==next((d.get("venueId") for d in rec.get("recommendedDates",[]) if d.get("date")==date),None)),"")
            tasks=[{"title":str(a.get("title",""))[:200],"due":parse_date(a["date"]).isoformat(),"done":a.get("done") is True} for a in old.get("actions",[]) if a.get("title") and a.get("date")]
            start=parse_date(params.get("start",date)).isoformat();end=max(start,date,parse_date(params.get("end",date)).isoformat())
            p={"workflow":"campaign","campaignId":cid,"title":str(params.get("title") or params.get("eventType") or "Мероприятие")[:180],"audience":str(params.get("audience") or "Уточнить аудиторию")[:240],"description":str(params.get("topic") or "")[:1500],"start":start,"end":end,"eventDate":date,"venue":venue[:180],"goal":goal,"budget":params.get("budget"),"registrationUrl":"" if kind=="demo" else source,"demoPreviewUrl":"https://example.org/reg" if kind=="demo" else "","demo":kind=="demo","tasks":tasks,"channels":[],"placements":[],"warnings":["Перенесено из старого плана. Исторические дни до переноса могли учитываться в UTC."]}
            for k in picked:
                info=by_id[k];channel_id=ident(k);url=str(info.get("url") or "");type_="telegram" if "t.me/" in url else "vk" if "vk.com/" in url else "email" if info.get("type")=="email" else "site" if url else "other"
                ch={"id":channel_id,"type":type_,"name":str(info.get("name") or channel_id)[:150],"contact":url[:500],"evidence":str(info.get("evidence") or info.get("reason") or "")[:500]}
                p["channels"].append(ch)
                pid="legacy_"+__import__("hashlib").sha256(channel_id.encode()).hexdigest()[:20]
                mat=old.get("materials",{}).get(k,{})
                x={"id":pid,"channelId":channel_id,"date":next((a["date"] for a in old.get("actions",[]) if a.get("channelId")==k),max(start,moscow_day())),"text":str(mat.get("letter") if type_=="email" else mat.get("post") or "")[:4000],"status":"sent" if mat.get("sent") else "draft","proof":"","reason":"Перенос сохранённого плана","history":[],"revision":1}
                if not x["text"] or x["text"]=="None":x["text"]=template(p,ch)
                if k in existing:code,target=existing[k]
                else:
                    code=secrets.token_urlsafe(18);target=source if kind=="demo" else utm_target(source,cid,ch,pid,1)[0]
                    c.execute("INSERT INTO atlas_links VALUES (?,?,?,?)",(code,cid,f"placement:{pid}:1",target))
                c.execute("INSERT INTO atlas_placement_links VALUES (?,?,?,?,?)",(cid,pid,1,code,source))
                x.update(code=code,link=short_base(request)+"/r/"+code,target=target)
                if kind=="demo":x["illustrativeTarget"]=utm_target(p["demoPreviewUrl"],cid,ch,pid,1)[0]
                p["placements"].append(x)
            c.execute("INSERT INTO atlas_legacy_backups VALUES (?,?,?,?) ON CONFLICT(owner,campaign) DO NOTHING",(owner,cid,raw[0],version))
            modified=utc();changed=c.execute("UPDATE atlas_campaigns SET payload=?,version=?,modified=? WHERE owner=? AND id=? AND version=?",(json.dumps(p,ensure_ascii=False),version+1,modified,owner,cid,version))
            if changed.rowcount!=1:fail("Конфликт версии",409)
            return dict(p,version=version+1,modifiedAt=modified,summary=get_stats(c,p))

    @app.get("/api/campaigns/drafts")
    def drafts(request:Request,response:Response):
        owner,_=session(request,response)
        with db() as c:
            migrate_draft(c,owner)
            rows=c.execute("SELECT payload FROM atlas_event_drafts WHERE owner=? AND campaign NOT IN (SELECT campaign FROM atlas_archives WHERE owner=?) ORDER BY modified DESC",(owner,owner)).fetchall()
            return [json.loads(row[0]) for row in rows]

    @app.get("/api/campaigns/draft")
    def read_draft(request:Request,response:Response):
        return next(iter(drafts(request,response)),None)

    @app.post("/api/campaigns/draft")
    def save_draft(request:Request,response:Response,body:dict):
        owner,_=session(request,response)
        cid=ident(body.get("campaignId"))
        data=json.dumps(body,ensure_ascii=False,allow_nan=False)
        if len(data)>200000:fail("Черновик слишком большой")
        with db() as c:
            migrate_draft(c,owner)
            row=c.execute("SELECT owner,version FROM atlas_campaigns WHERE id=?",(cid,)).fetchone()
            if row and row[0]!=owner:fail("Нет мероприятия",404)
            if row and row[1]!=body.get("version"):fail("Версия изменилась",409)
            c.execute("INSERT INTO atlas_event_drafts VALUES (?,?,?,?) ON CONFLICT(owner,campaign) DO UPDATE SET payload=excluded.payload,modified=excluded.modified",(owner,cid,data,utc()))
        return {"ok":True}

    @app.get("/api/campaigns/{cid}/thread")
    def thread(cid:str,request:Request,response:Response):
        owner,_=session(request,response)
        with db() as c:
            owned(c,owner,cid)
            row=c.execute("SELECT payload FROM atlas_event_threads WHERE owner=? AND campaign=?",(owner,cid)).fetchone()
            return json.loads(row[0]) if row else []

    @app.post("/api/campaigns/{cid}/thread")
    def append_thread(cid:str,request:Request,response:Response,body:dict):
        owner,_=session(request,response)
        with db() as c:
            owned(c,owner,cid)
            entry={k:clean(body.get(k),limit,True) for k,limit in (("q",1000),("a",12000),("period",400),("mode",16))}
            if entry["mode"] not in ("ai","rules"):fail("Неизвестный режим")
            c.execute("INSERT INTO atlas_event_threads VALUES (?,?,?) ON CONFLICT(owner,campaign) DO UPDATE SET campaign=excluded.campaign",(owner,cid,"[]"))
            row=c.execute("SELECT payload FROM atlas_event_threads WHERE owner=? AND campaign=?",(owner,cid)).fetchone()
            history=(json.loads(row[0])+[entry])[-30:]
            c.execute("UPDATE atlas_event_threads SET payload=? WHERE owner=? AND campaign=?",(json.dumps(history,ensure_ascii=False),owner,cid))
            return history

    @app.post("/api/campaigns/schedule")
    def schedule(request:Request,response:Response,body:dict):
        session(request,response)
        return {"dates":[{"date":d,"reason":r} for d,r in suggested_dates(body.get("start"),body.get("end"))]}

    @app.post("/api/campaigns/preview")
    def preview(request:Request,response:Response,body:dict):
        owner,kind=session(request,response)
        # Preview only: no links created and no click recorded.
        cid=ident(body.get("campaignId"))
        with db() as c:
            row=c.execute("SELECT owner,payload FROM atlas_campaigns WHERE id=?",(cid,)).fetchone()
            if row and row[0]!=owner:fail("Кампания не найдена",404)
            old=json.loads(row[1]) if row else None
            if old and old.get("workflow")!="campaign":fail("Кампания не найдена",404)
            p=normalize(body,old)
            if kind=="demo" and old and old.get("demoBaseline"):p["demoBaseline"]=old["demoBaseline"]
            if kind=="demo":return {"warnings":[],"targets":[]}
            value=valid_https(p["registrationUrl"]); targets=[]; warnings=set()
            cmap={x["id"]:x for x in p["channels"]}
            for x in p["placements"]:
                last=c.execute("SELECT revision,source_target FROM atlas_placement_links WHERE campaign=? AND placement=? ORDER BY revision DESC LIMIT 1",(cid,x["id"])).fetchone()
                rev=last[0] if last and last[1]==value else (last[0]+1 if last else 1)
                target,conflicts,params=utm_target(value,cid,cmap[x["channelId"]],x["id"],rev)
                if not last or last[1]!=value:warnings.update(conflicts)
                targets.append({"id":x["id"],"target":target,"utm":params})
            return {"warnings":sorted(warnings),"targets":targets}

    @app.post("/api/campaigns")
    def save(request:Request,response:Response,body:dict):
        owner,kind=session(request,response);cid=ident(body.get("campaignId"))
        with db() as c:
            row=c.execute("SELECT owner,payload,version FROM atlas_campaigns WHERE id=?",(cid,)).fetchone()
            if row and row[0]!=owner:fail("Кампания не найдена",404)
            old=json.loads(row[1]) if row else None
            if old and old.get("workflow")!="campaign":fail("Кампания не найдена",404)
            if row and row[2]!=body.get("version"):fail("Конфликт версии. Обновите кампанию.",409)
            p=normalize(body,old)
            if kind=="demo" and old and old.get("demoBaseline"):p["demoBaseline"]=old["demoBaseline"]
            target_source="demo" if kind=="demo" else valid_https(p["registrationUrl"])
            p["demo"]=kind=="demo";p["registrationUrl"]="" if kind=="demo" else target_source
            p["demoPreviewUrl"]=(valid_https(p["demoPreviewUrl"]) if p["demoPreviewUrl"] else "https://example.org/reg") if kind=="demo" else ""
            cmap={x["id"]:x for x in p["channels"]}
            omap={x["id"]:x for x in (old or {}).get("placements",[])}
            for x in p["placements"]:
                last=c.execute("SELECT m.revision,m.source_target,m.code,l.target FROM atlas_placement_links m JOIN atlas_links l ON l.code=m.code WHERE m.campaign=? AND m.placement=? ORDER BY m.revision DESC LIMIT 1",(cid,x["id"])).fetchone()
                rev=last[0] if last and last[1]==target_source else (last[0]+1 if last else 1)
                ch=cmap[x["channelId"]]
                if last and last[1]==target_source:code,target=last[2],last[3]
                else:
                    code=secrets.token_urlsafe(18);target=target_source
                    if target_source!="demo":
                        target,conflicts,_=utm_target(target_source,cid,ch,x["id"],rev)
                        if conflicts and body.get("confirmUtm") is not True:fail("Обнаружены существующие UTM. Проверьте итоговый адрес и подтвердите замену.")
                    if last and x["id"] in omap:
                        prev=omap[x["id"]]
                        x["history"].append({k:prev.get(k) for k in ("text","date","status","proof","link","target","revision")})
                        x["status"]="draft";x["proof"]=""
                    c.execute("INSERT INTO atlas_links VALUES (?,?,?,?)",(code,cid,f"placement:{x['id']}:{rev}",target))
                    c.execute("INSERT INTO atlas_placement_links VALUES (?,?,?,?,?)",(cid,x["id"],rev,code,target_source))
                # Store canonical immutable code; absolute URL is generated on each response.
                x["code"]=code;x["link"]=short_base(request)+"/r/"+code;x["target"]=target;x["revision"]=rev
                if kind=="demo":x["illustrativeTarget"]=utm_target(p["demoPreviewUrl"],cid,ch,x["id"],rev)[0]
                x["text"]=x["text"].replace(x["link"],"").strip()
            version=row[2]+1 if row else 1;modified=utc()
            raw=json.dumps(p,ensure_ascii=False,allow_nan=False)
            if row:
                changed=c.execute("UPDATE atlas_campaigns SET payload=?,version=?,modified=? WHERE owner=? AND id=? AND version=?",(raw,version,modified,owner,cid,row[2]))
                if changed.rowcount!=1:fail("Конфликт версии",409)
            else:c.execute("INSERT INTO atlas_campaigns VALUES (?,?,?,?,?)",(cid,owner,raw,version,modified))
            migrate_draft(c,owner)
            c.execute("DELETE FROM atlas_event_drafts WHERE owner=? AND campaign=?",(owner,cid))
            return dict(p,version=version,modifiedAt=modified,summary=get_stats(c,p))

    @app.get("/api/campaigns/{cid}")
    def detail(cid:str,request:Request,response:Response):
        owner,_=session(request,response)
        with db() as c:
            p=owned(c,owner,cid)
            for x in p["placements"]:
                x["link"]=short_base(request)+"/r/"+x["code"]
                if p.get("demo"):
                    ch=next(c for c in p["channels"] if c["id"]==x["channelId"])
                    x["illustrativeTarget"]=utm_target(p.get("demoPreviewUrl") or "https://example.org/reg",cid,ch,x["id"],x["revision"])[0]
            return p

    @app.get("/api/campaigns/{cid}/results")
    def results(cid:str,request:Request,response:Response,start:str="",end:str="",channel:str=""):
        owner,_=session(request,response)
        with db() as c:return get_stats(c,owned(c,owner,cid),start,end,channel)

    @app.get("/api/campaigns/{cid}/results.csv")
    def results_csv(cid:str,request:Request,response:Response,start:str="",end:str="",sort:str="clicks",channel:str=""):
        owner,_=session(request,response)
        with db() as c:out=get_stats(c,owned(c,owner,cid),start,end,channel)
        stream=io.StringIO();w=csv.writer(stream)
        w.writerow(["Канал","Размещение","Дата","Статус","Переходы","Доля %","Регистрации","Конверсия %","Источник"])
        def cell(x):
            if x is None:return ""
            if isinstance(x,str) and x.startswith(("=","+","-","@","\t","\r")):return "'"+x
            return x
        metric="signups" if sort=="signups" else "clicks"
        ordering = (lambda x: x["channel"].casefold()) if sort=="name" else (lambda x:x["date"]) if sort=="date" else (lambda x:-(x[metric] or 0))
        ordered=sorted(out["rows"],key=ordering)
        groups=list(dict.fromkeys(x["channelId"] for x in ordered))
        if sort in ("clicks","signups"):
            groups.sort(key=lambda cid:-sum((x[metric] or 0) for x in ordered if x["channelId"]==cid))
        for x in (r for cid in groups for r in sorted((v for v in ordered if v["channelId"]==cid),key=(lambda v:v["date"]) if sort=="date" else (lambda v:-(v[metric] or 0)))):w.writerow([cell(x[k]) for k in ("channel","placementId","date","status","clicks","share","signups","conversion","registrationSource")])
        return Response("\ufeff"+stream.getvalue(),media_type="text/csv",headers={"Content-Disposition":"attachment; filename=campaign-results.csv"})

def material_review(p,body,owner,reserve):
    x=next((x for x in p["placements"] if x["id"]==body.get("placementId")),None)
    if not x:fail("Размещение не найдено",404)
    ch=next(c for c in p["channels"] if c["id"]==x["channelId"])
    text=clean(body.get("text",x["text"]),4000)
    suggestions={"audience":"Уточните, кому адресован анонс.","benefit":"Конкретизируйте пользу, не добавляя неподтверждённых обещаний.","deadline":"Проверьте, указан ли дедлайн набора.","action":"Добавьте явное действие: зарегистрироваться или согласовать распространение."}
    mode="rules";action="benefit"
    if p["audience"].casefold() not in text.casefold():action="audience"
    elif p["end"] not in text:action="deadline"
    elif not any(w in text.casefold() for w in ("регистрац","размест","распростран","присоедин")):action="action"
    if body.get("public") is True and safe_public(p["title"],p["description"],p["audience"],text):
        try:
            from ai_provider import query
            ans=query("announcementReview",{"allowedActions":list(suggestions),"title":p["title"],"audience":p["audience"],"description":p["description"],"deadline":p["end"],"channelType":ch["type"],"text":text},owner,reserve=reserve)
            if ans.get("action") not in suggestions:raise ValueError("invalid action")
            action=ans["action"];mode="ai"
        except Exception:pass
    evidence=ch["evidence"]
    fit=("Указанное основание: "+evidence+". Соответствие аудитории нужно подтвердить.") if evidence else "Нет подтверждённых сведений об аудитории этого канала; не оцениваем охват."
    return {"mode":mode,"message":suggestions[action],"suggestion":template(p,ch),"suggestionMode":"template","fit":fit,"link":x["link"]}

def campaign_summary_advice(p,stats,body,owner,reserve):
    rows=stats["rows"];top=max(rows,key=lambda x:x["clicks"],default=None)
    if not rows:return {"mode":"rules","action":"promote","message":"Нет размещений. Создайте первую ссылку в разделе «Продвижение».","placementId":None}
    grouped={}
    for row in rows:
        grouped.setdefault(row["channelId"],[]).append(row)
    metric="signups" if body.get("metric")=="signups" and stats["signups"] is not None else "clicks"
    totals={key:sum(r[metric] for r in group) for key,group in grouped.items()}
    ranked=sorted(totals,key=totals.get,reverse=True)
    options=["review"] if stats["clicks"] else []
    if any(x["status"] in ("sent","published") and not x["confirmed"] and x["type"]!="email" for x in rows):options.insert(0,"verify")
    if stats["clicks"]==0:options.insert(0,"promote")
    if stats["signups"] is None:options.insert(0,"tracking")
    if any(not x["clicks"] and x["status"] in ("draft","ready") for x in rows):
        options.append("check")
    mode="rules";action=options[0]
    if body.get("useAI") is True:
        try:
            from ai_provider import query
            # IDs and metrics only; no channel names, contacts or URLs.
            metrics=[{"index":i,"clicks":sum(r["clicks"] for r in grouped[key]),"selectedValue":totals[key],"posts":len(grouped[key]),
                      "published":sum(r["status"]=="published" for r in grouped[key]), "pending":sum(not r["clicks"] and r["status"] in ("draft","ready") for r in grouped[key])}
                     for i,key in enumerate(ranked)]
            ans=query("campaignAdvice",{"allowedActions":options,"placements":metrics,"metric":metric,"previous":stats.get("previous"),
                      "clicks":stats["clicks"],"registrations":stats["signups"]},owner,reserve=reserve)
            if ans.get("action") not in options:raise ValueError("invalid action")
            mode="ai";action=ans["action"]
        except Exception:pass
    total=stats[metric]
    unit="регистраций" if metric=="signups" else "переходов"
    msg="Регистраций пока нет. " if metric=="signups" else "Переходов пока нет. "
    if total:
        best=ranked[0]
        if list(totals.values()).count(totals[best])>1:
            msg=f'Несколько каналов набрали по {totals[best]} из {total} {unit}. '
        else:
            msg=f'{grouped[best][0]["channel"]} — {totals[best]} из {total} {unit}. '
        msg+=("Мало данных для выбора лучшего канала. " if total<30 else "Доля переходов не показывает отдачу от продвижения. ")
    if stats.get("previous") is not None:
        prev=stats["previous"][metric]
        msg+=f"За предыдущий период — {prev}, изменение {total-prev:+d}. Причину по счётчикам определить нельзя. "
    if len(set(map(len,grouped.values())))>1:
        msg+="Число размещений различается. "
    if stats["signups"] is None:
        msg+="Регистрации на внешнем сайте неизвестны. "
    pending=next((x for x in rows if not x["clicks"] and x["status"] in ("draft","ready")),None)
    target=top
    if action=="tracking":
        target=next(x for x in rows if x["signups"] is None)
        msg+="Проверьте передачу меток в отчёте внешней формы."
    elif action=="verify":
        target=next(x for x in rows if x["status"] in ("sent","published") and not x["confirmed"] and x["type"]!="email")
        msg+=f'Уточните факт публикации в канале «{target["channel"]}».'
    elif pending and (action=="check" or mode=="rules"):
        target=pending
        msg+=f'Проверьте, вышло ли размещение «{target["channel"]}» от {target["date"]}.'
    elif metric=="signups" and not total and stats["clicks"]:
        msg+="Проверьте путь от анонса до подтверждения регистрации."
    elif not stats["clicks"]:
        msg+="Проверьте, что в публикации стоит ссылка Atlas."
    else:
        msg+="Протестируйте напоминание с отдельной ссылкой и сравните первые сутки обоих постов."
    return {"mode":mode,"action":action,"message":msg,"placementId":target["placementId"] if target else None}
