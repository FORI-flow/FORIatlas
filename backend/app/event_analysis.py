"""Conservative structured date extraction for public event announcements.

No external fetching. Role and precision are explicit. Ambiguity stays flagged.
"""
import re
from datetime import date
FIELDS=("event_start","event_end","application_deadline","general_competition_deadline","final_date","registration_deadline","listener_deadline_candidate","visitor_registration_open","speaker_deadline")
STATUSES=("unknown","open","closed","not_open","conflict")
MONTHS={"январь":1,"января":1,"январе":1,"февраль":2,"февраля":2,"феврале":2,"март":3,"марта":3,"марте":3,"апрель":4,"апреля":4,"апреле":4,"май":5,"мая":5,"мае":5,"июнь":6,"июня":6,"июне":6,"июль":7,"июля":7,"июле":7,"август":8,"августа":8,"августе":8,"сентябрь":9,"сентября":9,"сентябре":9,"октябрь":10,"октября":10,"октябре":10,"ноябрь":11,"ноября":11,"ноябре":11,"декабрь":12,"декабря":12,"декабре":12}
def iso(y,m,d):
    try:return date(int(y),int(m),int(d)).isoformat()
    except (ValueError,TypeError):return None
def dates_in(text):
    """Expand written ranges without inventing years; preserve explicit time."""
    text=text.lower()
    found=[]
    def add(a,b,start,end):
        if a and b:found.append((start,end,a,b))
    for m in re.finditer(r"(?<!\d)(\d{1,2})(?:\.(\d{1,2}))?\s*[–—-]\s*(\d{1,2})\.(\d{1,2})\.(20\d{2})(?!\d)",text):
        d1,m1,d2,m2,y=m.groups();add(iso(y,m1 or m2,d1),iso(y,m2,d2),*m.span())
    for m in re.finditer(r"(?<!\d)(\d{1,2})\s*[–—-]\s*(\d{1,2})\s+("+"|".join(MONTHS)+r")\s+(20\d{2})",text):
        d1,d2,mo,y=m.groups();add(iso(y,MONTHS[mo],d1),iso(y,MONTHS[mo],d2),*m.span())
    for m in re.finditer(r"(?<!\d)(\d{1,2})\.(\d{1,2})\.(20\d{2})(?!\d)(?:\s*(?:в)?\s*(\d{1,2}:\d{2})\s*(мск)?)?",text):
        if any(a<=m.start()<b for a,b,*_ in found):continue
        d,mo,y,t,tz=m.groups();v=iso(y,mo,d)
        if v and t and re.fullmatch(r"(?:[01]?\d|2[0-3]):[0-5]\d",t):v+="T"+t.zfill(5)+("+03:00" if tz else "")
        add(v,v,*m.span())
    for m in re.finditer(r"(?<!\d)(\d{1,2})\s+("+"|".join(MONTHS)+r")\s+(20\d{2})",text):
        if any(a<=m.start()<b for a,b,*_ in found):continue
        d,mo,y=m.groups();v=iso(y,MONTHS[mo],d);add(v,v,*m.span())
    for m in re.finditer(r"\b(20\d{2})-(\d{2})-(\d{2})\b",text):
        y,mo,d=m.groups();v=iso(y,mo,d)
        if not any(a<=m.start()<b for a,b,*_ in found):add(v,v,*m.span())
    return [(v,w) for _,_,v,w in sorted(found)]
def months_in(text):
    return [f"{m.group(2)}-{MONTHS[m.group(1)]:02}" for m in re.finditer(r"\b("+"|".join(MONTHS)+r")\s+(20\d{2})\b",text.lower())]
def rules(text):
    if not isinstance(text,str) or not text.strip() or len(text)>12000:raise ValueError("Укажите текст анонса до 12000 символов")
    out={k:None for k in FIELDS};out.update(registration_required=None,registration_status="unknown",review=False)
    clauses=re.split(r";\s*|(?<=[.!?])\s+(?=[А-ЯЁ])",text)
    ranges=[]
    for clause in clauses:
        low=clause.lower();ds=dates_in(clause);first=ds[0][0] if ds else None
        if "регистрац" in low and "обязательн" in low:out["registration_required"]=True
        if "регистрац" in low and "откро" in low:
            ms=months_in(clause)
            if ms:out["visitor_registration_open"]=ms[0]
            out["registration_status"]="not_open"
        if not ds:continue
        if ("общий конкурс" in low or "общего конкурса" in low) and "mvp" in low:
            out["general_competition_deadline"]=first;continue
        if "акселератор" in low and ("заявк" in low or "отбор" in low) and "до" in low:
            out["application_deadline"]=first;continue
        if ("докладчик" in low or "call for papers" in low or "подачи доклада" in low) and "до" in low:
            out["speaker_deadline"]=first;continue
        if "полуфинал" in low or re.search(r"\bфинал",low):
            if "программ" not in low:out["final_date"]=first;continue
        if "регистрац" in low and "слушател" in low and "до" in low:
            out["listener_deadline_candidate"]=first;out["registration_deadline"]=first;continue
        if ("регистрационн" in low or "регистрац" in low) and ("заканчивается" in low or "до" in low):
            # Registration page may also include a contradictory event range.
            if len(ds)>1 and ds[0][0]!=ds[0][1] or "строк" in low and len(ds)>1:
                ranges.append(ds[0])
            out["registration_deadline"]=ds[-1][0];continue
        if any(t in low for t in ("проведение","пройд","состоится","назначено","онлайн-программа","указывает событие","мероприятие")):
            ranges.append(ds[0]);continue
    if ranges:
        out["event_start"],out["event_end"]=ranges[0]
        if any(x!=ranges[0] for x in ranges[1:]):out["review"]=True
    low=text.lower()
    if "регистра" in low and "открыта" in low and "закрыта" in low:
        out["registration_status"]="conflict";out["review"]=True;out["registration_deadline"]=None
    elif out["registration_status"]=="unknown" and "регистра" in low and "закрыта" in low:out["registration_status"]="closed"
    elif out["registration_status"]=="unknown" and "регистра" in low and "открыта" in low:out["registration_status"]="open"
    all_dates=dates_in(text)
    if not out["event_start"] and len(all_dates)==1 and not any(out[k] for k in FIELDS if k not in ("event_start","event_end")):
        out["event_start"],out["event_end"]=all_dates[0]
    return out
def schema():
    props={k:{"type":["string","null"]} for k in FIELDS}
    props.update(registration_required={"type":["boolean","null"]},registration_status={"type":"string","enum":list(STATUSES)},review={"type":"boolean"})
    return {"type":"object","properties":props,"required":list(props),"additionalProperties":False}
def validate(result,text):
    if not isinstance(result,dict) or set(result)!=set(FIELDS)|{"registration_required","registration_status","review"}:raise ValueError("event analysis schema")
    allowed={v for pair in dates_in(text) for v in pair}|set(months_in(text))
    # A model may use date-only for a timestamp; the source-aware rule keeps the exact timestamp.
    allowed|={v[:10] for v in allowed if "T" in v}
    if any(v is not None and (not isinstance(v,str) or v not in allowed) for k,v in result.items() if k in FIELDS):raise ValueError("unverified date")
    if (result["registration_required"] is not None and type(result["registration_required"]) is not bool) or type(result["review"]) is not bool or result["registration_status"] not in STATUSES:raise ValueError("event analysis status")
    baseline=rules(text)
    if baseline["review"]:
        result["review"]=True
        if baseline["registration_status"]=="conflict":result["registration_status"]="conflict";result["registration_deadline"]=None
    return result
