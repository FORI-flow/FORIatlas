"""Production entry point for the isolated FORIatlas MVP (FastAPI)."""
import hashlib
import hmac
import json
import os
import pathlib
import secrets
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
from typing import Optional
from urllib.parse import urlsplit
from fastapi import FastAPI, Request, HTTPException, Response
from fastapi.responses import FileResponse, RedirectResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from planner import plan
from catalog_import import preview as preview_post, card as import_card
from venues import candidates, label, money
import campaign_workflow as workflow

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIST = ROOT.parent / "frontend" / "dist"
DB = os.getenv("DATABASE_URL")
SQLITE = pathlib.Path(os.getenv("ATLAS_DB", str(ROOT / "data" / "mvp.sqlite3")))
DEMO = os.getenv("DEMO_MODE", "true").lower() == "true"
SECRET = os.getenv("SESSION_SECRET") or secrets.token_hex(32)
COOKIE = "atlas_session"
SECURE = os.getenv("BASE_URL", "").startswith("https://")
SCHEMA = """
CREATE TABLE IF NOT EXISTS atlas_sessions (token TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, expires BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS atlas_campaigns (id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, modified TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS atlas_links (code TEXT PRIMARY KEY, campaign TEXT NOT NULL, channel TEXT NOT NULL, target TEXT NOT NULL, UNIQUE(campaign,channel));
CREATE TABLE IF NOT EXISTS atlas_clicks (id TEXT PRIMARY KEY, code TEXT NOT NULL, day TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS atlas_registrations (campaign TEXT NOT NULL, submission TEXT NOT NULL, code TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(campaign,submission));
CREATE TABLE IF NOT EXISTS atlas_drafts (owner TEXT PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS atlas_archives (campaign TEXT PRIMARY KEY, owner TEXT NOT NULL, archived TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS atlas_catalog (owner TEXT NOT NULL, source TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(owner,source));
CREATE TABLE IF NOT EXISTS atlas_ai_usage (day TEXT NOT NULL, owner TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(day,owner));
""" + workflow.SCHEMA
def utc():
    return datetime.now(timezone.utc).isoformat()
def day():
    return utc()[:10]
class Connection:
    def __init__(self, raw):
        self.raw = raw
    def execute(self, query, args=()):
        return self.raw.execute(query.replace("?", "%s") if DB else query, args)
@contextmanager
def db():
    if DB:
        import psycopg
        raw = psycopg.connect(DB, sslmode="require", connect_timeout=8)
    else:
        SQLITE.parent.mkdir(parents=True, exist_ok=True)
        raw = sqlite3.connect(SQLITE, timeout=8)
        raw.execute("PRAGMA journal_mode=WAL")
    try:
        conn = Connection(raw)
        for sql in SCHEMA.split(";"):
            if sql.strip():
                conn.execute(sql)
        yield conn
        raw.commit()
    except Exception:
        raw.rollback()
        raise
    finally:
        raw.close()
app = FastAPI(title="FORIatlas", docs_url=None, redoc_url=None, openapi_url=None)
from threading import Lock
from collections import defaultdict, deque
limit_lock = Lock()
rate = defaultdict(deque)
@app.middleware("http")
async def protection(request: Request, call_next):
    if request.url.path.startswith(("/api/", "/r/")):
        if request.method in ("POST", "PATCH", "DELETE"):
            origin = request.headers.get("origin")
            base = os.getenv("BASE_URL", str(request.base_url).rstrip("/"))
            if origin and origin.rstrip("/") != base.rstrip("/"):
                return JSONResponse({"error":"Cross-origin request rejected"},403)
            try:
                if int(request.headers.get("content-length", "0")) > 1000000:
                    return JSONResponse({"error":"Request too large"},413)
            except ValueError:
                return JSONResponse({"error":"Invalid request"},400)
        key = request.client.host if request.client else "unknown"
        login_path=request.url.path=="/api/login"
        if login_path:key+="/login"
        now=time.monotonic()
        with limit_lock:
            q=rate[key]
            while q and q[0] < now-60: q.popleft()
            if len(q)>=(5 if login_path else 240):
                return JSONResponse({"error":"Too many requests"},429)
            q.append(now)
            if len(rate)>1024:
                for k,v in list(rate.items()):
                    if not v or v[-1]<now-60: rate.pop(k,None)
    res=await call_next(request)
    res.headers["X-Content-Type-Options"]="nosniff"
    res.headers["Referrer-Policy"]="no-referrer"
    res.headers["X-Frame-Options"]="DENY"
    if request.url.path.startswith("/api/"): res.headers["Cache-Control"]="no-store"
    return res
@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return JSONResponse({"error":exc.detail},status_code=exc.status_code)
@app.exception_handler(ValueError)
async def validation_error(request, exc):
    return JSONResponse({"error":"Проверьте параметры запроса"},status_code=400)
def require(cond, message="Проверьте данные", code=400):
    if not cond: raise HTTPException(code,message)
def token_hash(token):
    return hmac.new(SECRET.encode(),token.encode(),hashlib.sha256).hexdigest()
def session(request, response, create=True):
    token=request.cookies.get(COOKIE,"")
    with db() as c:
        row=c.execute("SELECT owner,kind FROM atlas_sessions WHERE token=? AND expires>?",(token_hash(token),int(time.time()))).fetchone() if token else None
        if row: return row
        require(DEMO and create, "Войдите в кабинет",401)
        token=secrets.token_urlsafe(32)
        owner="demo_"+secrets.token_hex(16)
        c.execute("INSERT INTO atlas_sessions VALUES (?,?,?,?)",(token_hash(token),owner,"demo",int(time.time())+86400*7))
    response.set_cookie(COOKIE,token,max_age=86400*7,httponly=True,secure=SECURE,samesite="strict",path="/")
    return owner,"demo"
def campaign(c, owner, ident):
    row=c.execute("SELECT payload,version,modified FROM atlas_campaigns WHERE owner=? AND id=?",(owner,ident)).fetchone()
    require(row,"Кампания не найдена",404)
    result=json.loads(row[0]); result.update(version=row[1],modifiedAt=row[2])
    return result
def validate_plan(body):
    require(isinstance(body,dict))
    params=body.get("params")
    require(isinstance(params,dict))
    allowed=candidates(params)
    require(isinstance(params.get('goal'),str) and params['goal'].isdigit() and 0<int(params['goal'])<=100000,'Укажите положительную цель')
    rec=body.get("recommendations",{})
    require(isinstance(rec,dict) and rec.get("mode") in ("ai","rules"))
    dates=rec.get("recommendedDates",[])
    require(isinstance(dates,list) and all(isinstance(d,dict) and allowed.get(d.get("date"))==(d.get("venueId"),d.get("time")) for d in dates))
    require(body.get("selectedDate") in {d["date"] for d in dates})
    channels=rec.get("channels",[])
    require(isinstance(channels,list) and len(channels)<=100)
    ids={label(ch["id"]) for ch in channels}
    chosen=body.get("selectedChannelIds",[])
    require(isinstance(chosen,list) and len(chosen)==len(set(chosen))<=2 and set(chosen)<=ids,"Выберите не более двух каналов")
    chosen_channels=[ch for ch in channels if ch["id"] in chosen]
    known_costs=[ch.get("cost") for ch in chosen_channels if ch.get("cost") is not None]
    require(all(money(cost) for cost in known_costs) and sum(known_costs)<=params["budget"],"Известная стоимость выбранных каналов превышает бюджет")
    require(isinstance(body.get("actions"),list) and len(body["actions"])<=100)
    from importer import iso
    for a in body["actions"]:
        date=iso(a["date"]); label(a["title"])
        if rec.get('promotionStart'):require(date>=iso(rec['promotionStart']),'Задача раньше начала продвижения')
    require(isinstance(body.get("links"),dict))
    require(isinstance(body.get("materials",{}),dict))
    require(money(body.get("expenses",0)))
    return body
def catalog(kind, owner=None, source_mode="sample"):
    sample=kind=="demo" and source_mode=="sample"
    path=ROOT/"tests"/"demo-events.json" if sample else pathlib.Path(os.getenv("ATLAS_EVENTS", str(ROOT/"data"/"events.json")))
    base=json.loads(path.read_text()) if path.exists() else []
    if owner and not sample:
        with db() as c:
            own=[json.loads(row[0]) for row in c.execute("SELECT payload FROM atlas_catalog WHERE owner=?",(owner,)).fetchall()]
        seen={x["source"] for x in base}
        base.extend(x for x in own if x["source"] not in seen)
    return base

@app.get("/api/events")
def event_directory(request:Request,response:Response):
    owner,_=session(request,response)
    items=catalog("demo",owner,"imported")
    # Only public event facts and whitelisted channel candidates, never contact fields.
    keys=("id","title","city","start","end","deadline","review","audience","description","source","secondSource","milestones","origin","checkedBy","importKind","imported")
    out=[]
    for evt in items:
        item={k:evt[k] for k in keys if k in evt}
        item["channels"]=[{k:ch[k] for k in ("name","url","type","evidence","city") if k in ch} for ch in evt.get("channels",[]) if isinstance(ch,dict)]
        out.append(item)
    return out
@app.post("/api/directory/shortlist")
def shortlist(request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    audience=workflow.clean(body.get("audience",""),140,True)
    require(workflow.safe_public(audience),"Опишите аудиторию без контактов и ссылок")
    keys=body.get("keys")
    require(isinstance(keys,list) and 1<=len(keys)<=50 and all(isinstance(k,str) for k in keys),"Выберите каналы")
    items={}
    for event in catalog("demo",owner,"imported"):
        if event.get("review")!="false":continue
        for ch in event.get("channels",[]):
            key=ch.get("url") or ch.get("name")
            if key in keys:
                items[key]={"name":str(ch.get("name",""))[:90],"audience":str(event.get("audience",""))[:120],"topic":str(event.get("title",""))[:90]}
    require(bool(items),"Обновите справочник")
    words={w[:5] for w in audience.casefold().split() if len(w)>2}
    ranked=sorted(items,key=lambda k:-sum(w in " ".join(items[k].values()).casefold() for w in words))[:8]
    channels=[items[k] for k in ranked]
    mode="rules"
    if len(ranked)>1 and all(workflow.safe_public(*c.values()) for c in channels):
        try:
            from ai_provider import rankChannels
            answer=rankChannels({"audience":audience,"channels":channels},owner,reserve=reserve_ai)
            ranked=[ranked[i] for i in answer["order"]]
            mode="ai"
        except Exception:
            pass
    return {"keys":ranked[:3],"mode":mode,"considered":len(channels)}

def reserve_ai(day,owner):
    # Atomic reservations across Render restarts; record counts, not prompt content.
    daily=int(os.getenv("ATLAS_AI_DAILY_LIMIT","50"))
    session_limit=int(os.getenv("ATLAS_AI_SESSION_LIMIT","10"))
    if min(daily,session_limit)<=0:raise ValueError("AI budget exhausted")
    with db() as c:
        for key,limit in (("__total__",daily),(owner,session_limit)):
            row=c.execute("INSERT INTO atlas_ai_usage VALUES (?,?,1) ON CONFLICT(day,owner) DO UPDATE SET count=atlas_ai_usage.count+1 WHERE atlas_ai_usage.count<?",(day,key,limit))
            if row.rowcount!=1:raise ValueError("AI budget exhausted")
@app.get("/api/health")
def health():
    with db() as c: c.execute("SELECT 1")
    return {"ok":True,"version":"0.7.2","database":"postgresql" if DB else "sqlite","modelConfigured":bool(os.getenv("ATLAS_MODEL")),"demoEnabled":DEMO}
@app.get("/api/session")
def get_session(request:Request,response:Response):
    owner,kind=session(request,response)
    return {"kind":kind,"demo":kind=="demo","realCabinet":bool(os.getenv("ATLAS_OWNER_PASSWORD"))}
@app.post("/api/login")
def login(request:Request,response:Response,body:dict):
    passwd=os.getenv("ATLAS_OWNER_PASSWORD")
    require(passwd and isinstance(body.get("password"),str) and hmac.compare_digest(passwd,body["password"]),"Вход недоступен или пароль неверен",401)
    token=secrets.token_urlsafe(32)
    with db() as c: c.execute("INSERT INTO atlas_sessions VALUES (?,?,?,?)",(token_hash(token),"owner","real",int(time.time())+86400))
    response.set_cookie(COOKIE,token,max_age=86400,httponly=True,secure=SECURE,samesite="strict",path="/")
    return {"ok":True}
@app.post("/api/logout")
def logout(request:Request,response:Response):
    token=request.cookies.get(COOKIE,"")
    if token:
        with db() as c:c.execute("DELETE FROM atlas_sessions WHERE token=?",(token_hash(token),))
    response.delete_cookie(COOKIE,path="/",secure=SECURE,httponly=True,samesite="strict")
    return {"ok":True}

@app.post("/api/reset")
def reset(request:Request,response:Response):
    owner,kind=session(request,response)
    require(kind=="demo","Сброс доступен только в демо",403)
    with db() as c:
        ids=[r[0] for r in c.execute("SELECT id FROM atlas_campaigns WHERE owner=?",(owner,)).fetchall()]
        for cid in ids:
            c.execute("DELETE FROM atlas_clicks WHERE code IN (SELECT code FROM atlas_links WHERE campaign=?)",(cid,))
            c.execute("DELETE FROM atlas_registrations WHERE campaign=?",(cid,))
            c.execute("DELETE FROM atlas_placement_links WHERE campaign=?",(cid,))
            c.execute("DELETE FROM atlas_links WHERE campaign=?",(cid,))
        c.execute("DELETE FROM atlas_archives WHERE owner=?",(owner,))
        c.execute("DELETE FROM atlas_campaigns WHERE owner=?",(owner,))
        c.execute("DELETE FROM atlas_drafts WHERE owner=?",(owner,))
        c.execute("DELETE FROM atlas_legacy_backups WHERE owner=?",(owner,))
        c.execute("DELETE FROM atlas_event_threads WHERE owner=?",(owner,))
        c.execute("DELETE FROM atlas_event_drafts WHERE owner=?",(owner,))
        c.execute("DELETE FROM atlas_workflow_drafts WHERE owner=?",(owner,))
        c.execute("DELETE FROM atlas_catalog WHERE owner=?",(owner,))
    return {"ok":True}
@app.get("/api/draft")
def get_draft(request:Request,response:Response):
    owner,_=session(request,response)
    with db() as c: r=c.execute("SELECT payload FROM atlas_drafts WHERE owner=?",(owner,)).fetchone()
    return json.loads(r[0]) if r else None
@app.post("/api/draft")
def save_draft(request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    serialized=json.dumps(body,ensure_ascii=False,allow_nan=False)
    require(len(serialized)<30000)
    with db() as c: c.execute("INSERT INTO atlas_drafts VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",(owner,serialized))
    return {"ok":True}
@app.get("/api/catalog")
def get_catalog(request:Request,response:Response):
    owner,_=session(request,response)
    with db() as c:return [json.loads(x[0]) for x in c.execute("SELECT payload FROM atlas_catalog WHERE owner=? ORDER BY source",(owner,)).fetchall()]
@app.post("/api/catalog/analyze")
def analyze_catalog(request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    from event_analysis import rules
    try:
        text=body.get("text")
        if not isinstance(text,str) or len(text)>4000:raise ValueError("Текст публичного анонса до 4000 символов")
        baseline=rules(text)
    except ValueError as exc:raise HTTPException(400,str(exc))
    result=baseline;mode="rules"
    if body.get("useAI") is True and body.get("public") is True and os.getenv("ATLAS_AI_PROVIDER") in ("cloudflare","ollama"):
        try:
            from ai_provider import analyzeAnnouncement
            result=analyzeAnnouncement(text,owner,reserve=reserve_ai);mode="ai"
        except Exception:
            pass
    return {"mode":mode,"analysis":result,"rules":baseline}
@app.post("/api/catalog/preview")
def preview_catalog(request:Request,response:Response,body:dict):
    session(request,response)
    try:return preview_post(body.get("text"),body.get("source") or "")
    except (ValueError,TypeError) as e:raise HTTPException(400,str(e))
@app.post("/api/catalog")
def save_catalog(request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    try:item=import_card(body)
    except (ValueError,TypeError,KeyError) as e:raise HTTPException(400,str(e))
    with db() as c:
        existing=c.execute("SELECT payload FROM atlas_catalog WHERE owner=? AND source=?",(owner,item["source"])).fetchone()
        if existing:return {"ok":True,"duplicate":True,"item":json.loads(existing[0])}
        count=c.execute("SELECT COUNT(*) FROM atlas_catalog WHERE owner=?",(owner,)).fetchone()[0]
        require(count<50,"Лимит демо: 50 карточек")
        c.execute("INSERT INTO atlas_catalog VALUES (?,?,?) ON CONFLICT(owner,source) DO NOTHING",(owner,item["source"],json.dumps(item,ensure_ascii=False)))
    return {"ok":True,"duplicate":False,"item":item}
def csv_batch(body):
    import csv,io
    from importer import parse_csv
    raw=body.get("text")
    require(isinstance(raw,str) and 1<=len(raw.encode("utf-8"))<=200000,"CSV до 200 КБ")
    text=raw.lstrip("\ufeff")
    header=text.splitlines()[0] if text.splitlines() else ""
    delimiter=";" if header.count(";")>=header.count(",") else ","
    try:
        cards,report=parse_csv(io.StringIO(text,newline=""),delimiter=delimiter,max_rows=50)
    except (ValueError,TypeError,KeyError,csv.Error) as e:
        raise HTTPException(400,"Не удалось разобрать CSV. Нужны столбцы id,title,city,start,end,audience,source; проверьте формат дат и каналов.")
    for item in cards:
        item["imported"]=True;item["importKind"]="csv"
        item["review"]="false" if str(item.get("review","")).lower() in ("false","0","no") else "true"
        # Unique ID is isolated from bundled synthetic/Telegram IDs.
        item["id"]="csv-"+hashlib.sha256((item["source"]+"|"+item["id"]).encode()).hexdigest()[:20]
    return cards,report
@app.post("/api/catalog/csv/preview")
def preview_csv(request:Request,response:Response,body:dict):
    session(request,response)
    cards,report=csv_batch(body)
    return {"valid":len(cards),"rejected":sum(not r["accepted"] for r in report),"pending":sum(x["review"]!="false" for x in cards),"rows":report,
        "cards":[{k:x.get(k) for k in ("title","city","audience","start","end","source","review","deadline")} for x in cards]}
@app.post("/api/catalog/csv")
def save_csv(request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    require(body.get("confirmed") is True,"Подтвердите проверку данных")
    cards,report=csv_batch(body)
    require(bool(cards),"Нет корректных строк")
    with db() as c:
        existing={row[0] for row in c.execute("SELECT source FROM atlas_catalog WHERE owner=?",(owner,)).fetchall()}
        unique={}
        for item in cards:unique.setdefault(item["source"],item)
        new=[x for source,x in unique.items() if source not in existing]
        require(len(existing)+len(new)<=50,"Лимит демо: 50 карточек")
        for item in new:
            c.execute("INSERT INTO atlas_catalog VALUES (?,?,?) ON CONFLICT(owner,source) DO NOTHING",(owner,item["source"],json.dumps(item,ensure_ascii=False)))
    return {"ok":True,"imported":len(new),"skipped":len(cards)-len(new),"rejected":sum(not r["accepted"] for r in report)}
@app.post("/api/plan")
def recommend(request:Request,response:Response,body:dict):
    owner,kind=session(request,response)
    source_mode=body.get("sourceMode","sample" if kind=="demo" else "imported")
    require(source_mode in ("sample","imported"),"Выберите источник данных")
    if kind!="demo":source_mode="imported"
    if kind=="demo" and source_mode=="sample": body["promotionStart"]="2027-01-18"
    else:
        from zoneinfo import ZoneInfo
        body["promotionStart"]=datetime.now(ZoneInfo("Europe/Moscow")).date().isoformat()
    try:
        result=plan(body,catalog(kind,owner,source_mode))
        result["demo"]=kind=="demo"
        result["sourceMode"]=source_mode
        if os.getenv("ATLAS_AI_PROVIDER") in ("cloudflare","ollama") and len(result["channels"])>=2:
            try:
                from ai_provider import rankChannels
                entries=result["channels"]; short=entries[:8]
                ctx={"eventType":body["eventType"],"topic":str(body.get("topic",""))[:300],"audience":body["audience"],"budget":body["budget"],"channels":[{"name":x.get("name"),"type":x.get("type"),"audience":x.get("audience"),"evidence":str(x.get("evidence") or "")[:240],"cost":x.get("cost")} for x in short]}
                answer=rankChannels(ctx,owner,reserve=reserve_ai)
                result["channels"]=[short[i] for i in answer["order"]]+entries[len(short):]
                result["mode"]="ai"
            except Exception:
                result["warnings"].append("ИИ недоступен или ответ не прошёл проверку. Использованы правила.")
        if result["mode"]=="rules":result["modeReason"]="Использованы правила; принятый ответ модели отсутствует."
        return result
    except (ValueError,TypeError,KeyError,AttributeError): raise HTTPException(400,"Проверьте поля и доступные даты")
@app.get("/api/plans")
def list_plans(request:Request,response:Response):
    owner,_=session(request,response)
    with db() as c:
        rows=c.execute("SELECT payload,version,modified FROM atlas_campaigns WHERE owner=? AND id NOT IN (SELECT campaign FROM atlas_archives WHERE owner=?) ORDER BY modified DESC",(owner,owner)).fetchall()
    return [dict(p,version=row[1],modifiedAt=row[2]) for row in rows if (p:=json.loads(row[0])).get("workflow")!="campaign"]
@app.get("/api/archives")
def archive_list(request:Request,response:Response):
    owner,_=session(request,response)
    with db() as c:
        rows=c.execute("SELECT a.campaign,a.archived,p.payload FROM atlas_archives a JOIN atlas_campaigns p ON p.id=a.campaign WHERE a.owner=? AND p.owner=? ORDER BY a.archived DESC",(owner,owner)).fetchall()
    result=[]
    for cid,when,raw in rows:
        p=json.loads(raw); manual=p.get("workflow")=="campaign"
        title=p.get("title","") if manual else p.get("params",{}).get("title") or p.get("params",{}).get("eventType","")
        result.append({"campaignId":cid,"title":title or "Без названия","kind":"campaign" if manual else "event","archivedAt":when})
    return result

@app.post("/api/archive")
def archive_item(request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    cid=body.get("campaignId"); flag=body.get("archived")
    require(isinstance(cid,str) and 1<=len(cid)<=200 and type(flag) is bool,"Проверьте параметры архива")
    with db() as c:
        campaign(c,owner,cid)
        if flag:c.execute("INSERT INTO atlas_archives VALUES (?,?,?) ON CONFLICT(campaign) DO NOTHING",(cid,owner,utc()))
        else:c.execute("DELETE FROM atlas_archives WHERE campaign=? AND owner=?",(cid,owner))
    return {"ok":True,"archived":flag}

@app.get("/api/plans/{ident}")
def get_plan(ident:str,request:Request,response:Response):
    owner,_=session(request,response)
    with db() as c: return campaign(c,owner,ident)
@app.post("/api/plans")
def save_plan(request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    try: validate_plan(body); ident=label(body["campaignId"])
    except (TypeError,KeyError,AttributeError): raise HTTPException(400,"Неверная кампания")
    require(len(ident)<=200)
    with db() as c:
        row=c.execute("SELECT owner,version,payload FROM atlas_campaigns WHERE id=?",(ident,)).fetchone()
        if row: require(row[0]==owner and json.loads(row[2]).get("workflow")!="campaign","Кампания не найдена",404)
        for channel,url in body["links"].items():
            link=c.execute("SELECT code FROM atlas_links WHERE campaign=? AND channel=?",(ident,channel)).fetchone()
            require(link and urlsplit(url).path=="/r/"+link[0],"Ссылка не принадлежит кампании")
            body["links"][channel]="/r/"+link[0]
        if row:
            expected=body.get("version")
            require(expected==row[1],"Кампания изменена в другой вкладке. Обновите страницу.",409)
            version=row[1]+1
            r=c.execute("UPDATE atlas_campaigns SET payload=?,version=?,modified=? WHERE owner=? AND id=? AND version=?",(json.dumps(body,ensure_ascii=False),version,utc(),owner,ident,expected))
            require(r.rowcount==1,"Конфликт версии",409)
        else:
            version=1
            c.execute("INSERT INTO atlas_campaigns VALUES (?,?,?,?,?)",(ident,owner,json.dumps(body,ensure_ascii=False),version,utc()))
    return {"ok":True,"version":version}
@app.patch("/api/plans/{ident}")
def patch_plan(ident:str,request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    with db() as c: old=campaign(c,owner,ident)
    require(body.get("version")==old["version"],"Конфликт версии",409)
    require(set(body)<={"version","selectedDate","selectedChannelIds","actions","links","materials","expenses","stage","recommendations","params"})
    return save_plan(request,response,{**old,**body,"campaignId":ident})
@app.post("/api/links")
def link(request:Request,response:Response,body:dict):
    owner,kind=session(request,response)
    cid=body.get("campaignId"); channel=body.get("positionId")
    with db() as c:
        p=campaign(c,owner,cid)
        if p.get("workflow")=="campaign":
            placement=next((x for x in p["placements"] if x["id"]==body.get("placementId")),None)
            require(placement,"Размещение не найдено",404)
            if "registrationUrl" in body:require(body["registrationUrl"]==("demo" if kind=="demo" else p["registrationUrl"]),"Недопустимый адрес регистрации")
            return {"code":placement["code"],"url":workflow.short_base(request)+"/r/"+placement["code"]}
        require(channel in p["selectedChannelIds"],"Сначала выберите канал")
        target=body.get("registrationUrl","demo")
        if kind=="demo": target="demo"
        else:
            allowed=p["params"].get("registrationUrl")
            require(target=="demo" or (allowed and target==allowed and target.startswith("https://") and urlsplit(target).hostname),"Недопустимый адрес регистрации")
        code=secrets.token_urlsafe(18)
        c.execute("INSERT INTO atlas_links VALUES (?,?,?,?) ON CONFLICT(campaign,channel) DO NOTHING",(code,cid,channel,target))
        actual=c.execute("SELECT code,target FROM atlas_links WHERE campaign=? AND channel=?",(cid,channel)).fetchone()
        require(actual[1]==target,"Ссылка уже привязана к другому адресу",409)
    return {"code":actual[0],"url":"/r/"+actual[0]}
@app.api_route("/r/{code}",methods=["GET","HEAD"])
def redirect(code:str,request:Request):
    with db() as c:
        row=c.execute("SELECT target FROM atlas_links WHERE code=?",(code,)).fetchone()
        require(row,"Ссылка не найдена",404)
        if workflow.counted(request):
            manual=c.execute("SELECT 1 FROM atlas_placement_links WHERE code=?",(code,)).fetchone()
            c.execute("INSERT INTO atlas_clicks VALUES (?,?,?)",(secrets.token_hex(16),code,workflow.moscow_day() if manual else day()))
    return RedirectResponse("/register?code="+code if row[0]=="demo" else row[0],302,headers={"Cache-Control":"no-store"})
@app.get('/register/{code}')
def registration_info(code:str):
    with db() as c:row=c.execute('SELECT target FROM atlas_links WHERE code=?',(code,)).fetchone()
    require(row,'Ссылка не найдена',404)
    return {'code':code,'testOnly':row[0]=='demo'}
@app.post("/api/register")
def register(body:dict):
    code=body.get("code"); submission=label(body.get("submissionId"))
    require(len(submission)<=200)
    with db() as c:
        row=c.execute("SELECT campaign,target FROM atlas_links WHERE code=?",(code,)).fetchone()
        require(row and row[1]=="demo","Тестовая ссылка не найдена",404)
        manual=c.execute("SELECT 1 FROM atlas_placement_links WHERE code=?",(code,)).fetchone()
        c.execute("INSERT INTO atlas_registrations VALUES (?,?,?,?) ON CONFLICT(campaign,submission) DO NOTHING",(row[0],submission,code,workflow.moscow_day() if manual else day()))
    return {"ok":True}
@app.get("/api/stats")
def stats(request:Request,response:Response,campaignId:str):
    owner,_=session(request,response)
    with db() as c:
        p=campaign(c,owner,campaignId)
        if p.get("workflow")=="campaign":return workflow.get_stats(c,p)
        result=[]
        for code,channel,target in c.execute("SELECT code,channel,target FROM atlas_links WHERE campaign=? ORDER BY channel",(campaignId,)).fetchall():
            rows=c.execute("SELECT day,COUNT(*) FROM atlas_clicks WHERE code=? GROUP BY day ORDER BY day",(code,)).fetchall()
            signups=c.execute("SELECT COUNT(*) FROM atlas_registrations WHERE code=?",(code,)).fetchone()[0] if target=="demo" else None
            signup_days=c.execute("SELECT day,COUNT(*) FROM atlas_registrations WHERE code=? GROUP BY day ORDER BY day",(code,)).fetchall() if target=="demo" else []
            result.append({"positionId":channel,"clicks":sum(x[1] for x in rows),"signups":signups,"signupDays":[{"date":d,"count":n} for d,n in signup_days],"days":[{"date":d,"clicks":n} for d,n in rows]})
    return result
@app.post("/api/advice")
def campaign_advice(request:Request,response:Response,body:dict):
    owner,_=session(request,response)
    with db() as c:
        p=campaign(c,owner,body.get("campaignId"))
        if p.get("workflow")=="campaign":
            manual_stats=workflow.get_stats(c,p,body.get("start"),body.get("end"),body.get("channel"))
            if body.get("compareFrom") and body.get("compareTo"):
                previous=workflow.get_stats(c,p,body["compareFrom"],body["compareTo"],body.get("channel"))
                manual_stats["previous"]={k:previous[k] for k in ("clicks","signups")}
        else:manual_stats=None
        if manual_stats is None:
            rows=c.execute("SELECT code,channel,target FROM atlas_links WHERE campaign=?", (p["campaignId"],)).fetchall()
            period=body.get("period","all")
            require(period in ("all","week","month"),"Проверьте период")
            length={"week":7,"month":30}.get(period)
            today=datetime.now(timezone.utc).date()
            start=(today-timedelta(days=length-1)).isoformat() if length else "0001-01-01"
            def counts(table,lo,hi):
                return sum(c.execute(f"SELECT COUNT(*) FROM {table} WHERE code=? AND day>=? AND day<=?",(row[0],lo,hi)).fetchone()[0] for row in rows)
            clicks=counts("atlas_clicks",start,today.isoformat())
            known=rows and all(r[2]=="demo" for r in rows)
            signups=counts("atlas_registrations",start,today.isoformat()) if known else None
            lifetime=counts("atlas_registrations","0001-01-01",today.isoformat()) if known and length else signups
            prior=counts("atlas_clicks",(today-timedelta(days=2*length-1)).isoformat(),(today-timedelta(days=length)).isoformat()) if length else None
    if manual_stats is not None:return workflow.campaign_summary_advice(p,manual_stats,body,owner,reserve_ai)
    ids=p.get("selectedChannelIds",[])
    materials=p.get("materials",{})
    goal=int(p["params"].get("goal") or 0)
    options=[]
    if not ids: options.append("channels")
    if ids and not all(materials.get(i,{}).get("post") for i in ids): options.append("materials")
    if ids and len(rows)<len(ids): options.append("tracking")
    if ids and signups is None and rows: options.append("verify")
    if ids and lifetime is not None and lifetime<goal: options.append("promote")
    if ids and lifetime is not None and lifetime>=goal: options.append("review")
    if not options: options.append("review")
    tasks=sorted((x for x in p.get("actions",[]) if not x.get("done") and x.get("date")),key=lambda x:x["date"])
    if length and rows:
        options.insert(0,"compare")
    if tasks and body.get("planning"):
        options.insert(0,"schedule")
    action=options[0];mode="rules"
    if os.getenv("ATLAS_AI_PROVIDER") in ("cloudflare","ollama"):
        try:
            from ai_provider import query
            out=query("campaignAdvice",{"allowedActions":options,"previousClicks":prior,"periodDays":length,"lifetimeSignups":lifetime,"unfinishedTasks":len(tasks),"nextDue":tasks[0]["date"] if tasks else None,"selectedChannels":len(ids),"links":len(rows),"clicks":clicks,"registrations":signups,"goal":goal},owner,reserve=reserve_ai)
            action=out["action"];mode="ai"
        except Exception:pass
    actions={
       "channels":("Выберите каналы, аудитория которых соответствует мероприятию.",3),
       "materials":("Подготовьте анонсы и письма для выбранных каналов.",7),
       "tracking":("Создайте отдельную ссылку для каждого канала, чтобы измерять переходы.",7),
       "verify":("Проверьте источник регистраций: переходы измеряются, но число заявок неизвестно.",4),
       "promote":("Цель по регистрациям ещё не достигнута. Проверьте анонсы и сравните результаты каналов.",7),
       "review":("Проверьте достигнутую цель, фактические расходы и результаты каналов.",4),
    }
    if tasks:
        first=tasks[0]
        prefix="Пропущен срок" if first["date"]<workflow.moscow_day() else "Ближайшая задача"
        actions["schedule"]=(f'{prefix} · {first["date"]}. {first["title"]}',6)
    actions["compare"]=("Проверьте даты публикаций и сравните число размещений в обоих периодах.",7)
    message,page=actions[action]
    if length:
        message=f"За {length} дн. {clicks} перех., ранее {prior}. Сегодняшний день не завершён. "+message
    elif rows and not body.get("planning"):
        message=f"Переходы за всё время · {clicks}. "+message
    return {"mode":mode,"action":action,"message":message,"page":page}

@app.post("/api/materials")
def materials(request:Request,response:Response,body:dict):
    owner,kind=session(request,response)
    with db() as c: p=campaign(c,owner,body.get("campaignId"))
    if p.get("workflow")=="campaign":return workflow.material_review(p,body,owner,reserve_ai)
    channel=next((x for x in p["recommendations"]["channels"] if x["id"]==body.get("channelId") and x["id"] in p["selectedChannelIds"]),None)
    require(channel,"Канал не выбран")
    tone=body.get("tone","neutral"); require(tone in ("neutral","friendly","formal"))
    params=p["params"]; title=params.get("title") or params["eventType"]; eventdate=p["selectedDate"]; venue=params["venues"][0]["name"]
    salutation={"neutral":"Здравствуйте!","friendly":"Привет!","formal":"Добрый день!"}[tone]
    suffix=f"\n{title}\nДата: {eventdate}\nМесто: {venue}"
    short=p["links"].get(channel["id"],"")
    if short:suffix+="\nРегистрация: "+os.getenv("BASE_URL",str(request.base_url).rstrip("/"))+short
    letter=f"{salutation} Организуем встречу для аудитории «{params['audience']}». Хотим согласовать размещение анонса в вашем канале. Подскажите условия и сроки?"
    post=f"Приглашаем на встречу «{title}»! Для аудитории: {params['audience']}. Подробности и регистрация ниже."
    mode="rules"
    if os.getenv("ATLAS_AI_PROVIDER") in ("cloudflare","ollama"):
        try:
            from ai_provider import draftMaterials
            out=draftMaterials({"eventType":params["eventType"],"title":str(title)[:180],"topic":str(params.get("topic",""))[:300],"audience":params["audience"],"channelType":channel.get("type"),"tone":tone},owner,reserve=reserve_ai)
            letter,post=out["letter"],out["post"];mode="ai"
        except Exception:pass
    return {"letter":letter+suffix,"post":post+suffix,"mode":mode,"reason":"Шаблон: ИИ не использован" if mode=="rules" else "Черновик модели; проверьте содержание перед отправкой"}
workflow.register_routes(app,db,session,campaign,utc,reserve_ai)
if (DIST/"assets").is_dir():
    app.mount("/assets",StaticFiles(directory=DIST/"assets"),name="assets")
@app.get("/{path:path}")
def frontend(path:str):
    require(not path.startswith(("api/","r/","assets/")),"Не найдено",404)
    require((DIST/"index.html").is_file(),"Сначала соберите frontend",503)
    return FileResponse(DIST/"index.html",headers={"Cache-Control":"no-store, max-age=0, must-revalidate"})
