"""Review-first import of a pasted public Telegram announcement; no scraping."""
import re
from datetime import date
from urllib.parse import urlsplit
from importer import iso
from venues import label
MONTHS={"января":1,"февраля":2,"марта":3,"апреля":4,"мая":5,"июня":6,"июля":7,"августа":8,"сентября":9,"октября":10,"ноября":11,"декабря":12}
def source_url(value):
    if not isinstance(value,str): raise ValueError("Укажите ссылку на публичный пост")
    u=urlsplit(value.strip())
    if u.scheme!="https" or u.hostname not in ("t.me","telegram.me") or u.username or u.password or u.port or not re.fullmatch(r"/[A-Za-z][A-Za-z0-9_]{3,63}/[0-9]+/?",u.path):
        raise ValueError("Нужна публичная ссылка вида https://t.me/channel/123")
    return "https://t.me"+u.path.rstrip("/")
def preview(text,source=""):
    if not isinstance(text,str) or not 1<=len(text.strip())<=12000:raise ValueError("Вставьте текст публичного анонса (до 12000 символов)")
    lines=[x.strip() for x in text.splitlines() if x.strip()]
    title=re.sub(r"^[^\wА-Яа-яЁё]+","",lines[0])[:160]
    candidates=set()
    for year,month,day in re.findall(r"\b(20\d{2})-(\d{2})-(\d{2})\b",text):
        try:candidates.add(date(int(year),int(month),int(day)).isoformat())
        except ValueError:pass
    for day,month,year in re.findall(r"\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b",text):
        try:candidates.add(date(int(year),int(month),int(day)).isoformat())
        except ValueError:pass
    for day,month,year in re.findall(r"\b(\d{1,2})\s+("+"|".join(MONTHS)+r")\s+(20\d{2})\b",text.lower()):
        try:candidates.add(date(int(year),MONTHS[month],int(day)).isoformat())
        except ValueError:pass
    times=set(re.findall(r"\b(?:[01]?\d|2[0-3]):[0-5]\d\b",text))
    links=re.findall(r"https://(?:t\.me|telegram\.me)/[A-Za-z][A-Za-z0-9_]{3,63}/\d+",text)
    src=source or (links[0] if len(set(links))==1 else "")
    if src:src=source_url(src)
    warnings=[]
    if len(candidates)!=1:warnings.append("Дата не определена однозначно: подтвердите вручную. Год не угадываем.")
    if not src:warnings.append("Добавьте ссылку на исходный публичный пост.")
    if len(times)!=1:warnings.append("Время не подтверждено; укажите при необходимости.")
    return {"title":title,"date":next(iter(candidates)) if len(candidates)==1 else "","time":next(iter(times)) if len(times)==1 else "","city":"","audience":"","source":src,"warnings":warnings,"mode":"rules"}
def card(body):
    if body.get("confirmed") is not True:raise ValueError("Подтвердите проверку карточки")
    source=source_url(body.get("source",""))
    title=label(body.get("title",""))
    event_date=iso(body.get("date","")).isoformat()
    audience=label(body.get("audience",""))
    city=label(body.get("city") or "")
    time=body.get("time") or ""
    if time and not re.fullmatch(r"(?:[01]?\d|2[0-3]):[0-5]\d",time):raise ValueError("Неверное время")
    channel=source.split("/")[-2]
    import hashlib
    ident="tg-"+hashlib.sha256(source.encode()).hexdigest()[:20]
    return {"id":ident,"title":title,"city":city,"start":event_date,"end":event_date,"deadline":None,"review":"false","audience":audience,
    "description":"Пользователь подтвердил поля из публичного Telegram-анонса. Независимая проверка источника не выполнена.","source":source,"time":time,"imported":True,
    "channels":[{"name":"@"+channel,"type":"telegram","url":"https://t.me/"+channel,"audience":audience,"city":city,"evidence":"Канал из ссылки на анонс; согласие на размещение и цена не подтверждены.","placement_permission":"not_verified"}]}
