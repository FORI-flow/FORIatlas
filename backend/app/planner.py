import hashlib
import re
from datetime import timedelta
from math import isfinite
from urllib.parse import urlsplit

from importer import iso, valid_url
from ranking import rerank
from venues import array, candidates, label


def position(name, event_id=None):
    name = label(name)
    key = repr((event_id, " ".join(name.casefold().split())))
    return {
        "id": hashlib.sha256(key.encode()).hexdigest()[:24],
        "name": name,
        "date": None,
        "url": None,
        "reason": "Свой канал организатора",
    }


def audience_overlap(requested,target):
    requested=requested.casefold()
    target=target.casefold()
    if requested==target or requested in re.split(r"[,;]\s*",target):return True
    categories=(("студент","университет","вуз","аспирант"),("школьник","школьн","учащиеся"),("стартап","предпринимател","бизнес"),("инженер","ит-специалист","разработчик","технологическ"),("инвестор","венчур","фонд"),("исследовател","учён","учен","научн"))
    return any(any(st in requested for st in group) and any(st in target for st in group) for group in categories)

def plan(body, events):
    available = candidates(body)
    audience = label(body["audience"]).casefold()
    channels, sources, warnings = {}, set(), []
    start_promo = iso(body['promotionStart']) if body.get('promotionStart') else None
    if start_promo:
        available = {d:v for d,v in available.items() if iso(d) >= start_promo}
    for name in array(body.get("ownChannels", [])):
        item = position(name)
        channels[item["id"]] = item
    references = []
    clashes = {day: [] for day in available}
    for event in events:
        target = event["audience"].strip().casefold()
        if not valid_url(event["source"]):
            continue
        if str(event.get("review", "")).lower() not in ("false", "0", "no"):
            continue
        if not audience_overlap(audience,target):
            continue
        references.append(
            {
                key: event.get(key)
                for key in (
                    "id",
                    "title",
                    "city",
                    "start",
                    "end",
                    "deadline",
                    "description",
                    "dateNotes",
                    "source",
                    "secondSource",
                    "milestones",
                    "origin",
                )
            }
        )
        for entry in event.get("channels", []):
            details = entry if isinstance(entry, dict) else {"name": entry}
            item = position(details["name"], event["id"])
            if details.get("url"):
                if not valid_url(details["url"]):
                    continue
                item["id"] = hashlib.sha256(
                    (item["id"] + details["url"]).encode()
                ).hexdigest()[:24]
            cost = details.get("cost")
            if cost is not None and (type(cost) not in (int,float) or not isfinite(cost) or cost < 0 or cost > body["budget"]):
                continue
            if start_promo and details.get("announcementDeadline") and iso(details["announcementDeadline"]) < start_promo:
                continue
            item.update(
                **{k:details[k] for k in ("city","latitude","longitude","audience","cost","contact","verifiedAt","announcementDeadline") if k in details},
                eventId=event["id"],
                source=event["source"],
                url=details.get("url"),
                type=details.get("type"),
                evidence=details.get("evidence"),
                placement_permission="not_verified",
                reason="Источник связан с мероприятием похожей аудитории. Размещение не подтверждено",
            )
            channels[item["id"]] = item
            sources.add(event["source"])
        city = (body.get("city") or "").strip().casefold()
        if city and event.get("city", "").casefold() not in (city, "онлайн", ""):
            continue
        for day in available:
            if (event["start"] <= day <= event["end"] and (iso(event["end"])-iso(event["start"])).days<=7) or day in (event["start"],event["end"]) or any(m.get("date")==day and m.get("kind")=="event" for m in event.get("milestones",[])):
                clashes[day].append(event["id"])
                sources.add(event["source"])
    # Do not recommend the same promotion destination twice, even if it appeared in multiple events.
    unique_channels={}
    for channel in channels.values():
        u=urlsplit(channel.get("url") or "")
        key=("url",u.netloc.casefold(),u.path.rstrip("/") if u.netloc.casefold()!="t.me" else u.path.rstrip("/").casefold()) if u.netloc else ("name"," ".join(channel["name"].casefold().split()))
        if key not in unique_channels:unique_channels[key]=channel
        else:
            current=unique_channels[key]
            if channel.get("source") and channel.get("source")!=current.get("source"):
                current.setdefault("additionalSources",[]).append(channel["source"])
    channels={x["id"]:x for x in unique_channels.values()}
    dates = [
        {
            "date": d,
            "time": t,
            "venueId": k,
            "reason": "Площадка доступна в рамках бюджета"
            + (", начало первого свободного интервала" if t else ""),
            "conflicts": clashes[d],
        }
        for d, (k, t) in available.items()
    ]
    if start_promo:
        for d in dates:
            days = (iso(d["date"]) - start_promo).days
            d["promotionDays"] = days
            d["reason"] = f"{days} дн. на продвижение; " + (f"известные пересечения: {len(d['conflicts'])}" if d["conflicts"] else "в доступных источниках пересечений не найдено")
            d["risk"] = "Мало времени на продвижение" if days < 7 else ("Конкурирующие события" if d["conflicts"] else "Уточнить актуальность афиши")
        dates.sort(key=lambda d: (len(d["conflicts"]), d["promotionDays"] < 7, d["date"]))
        for channel in channels.values():
            if channel.get("cost") is None:
                channel["costKnown"] = False
                channel["risk"] = "Стоимость неизвестна; согласуйте до публикации"
            else:
                channel["costKnown"] = True
                channel["risk"] = "Размещение требует согласования"
            if dates:
                channel["date"] = max(start_promo, iso(dates[0]["date"])-timedelta(days=7)).isoformat()
    else:
        dates.sort(key=lambda d: (len(d["conflicts"]), d["date"]))
    if not any("eventId" in x for x in channels.values()):
        warnings.append("Нет подходящих каналов из базы мероприятий")
    else:
        warnings.append(
            "Внешние страницы и соцсети — кандидаты. Согласуйте размещение с владельцами."
        )
    if any((iso(ref["end"])-iso(ref["start"])).days>7 for ref in references):
        warnings.append("Длительные программы отмечены по ключевым датам; расписание отдельных встреч неизвестно.")
    if any(clashes.values()):
        warnings.append(
            "Возможное пересечение по дням и аудитории, часы событий неизвестны"
        )
    if not dates:
        warnings.append(
            "Нет доступных дат с подтверждённой стоимостью в рамках бюджета"
        )
    elif any(not x["time"] for x in dates):
        warnings.append("Для части дат время не подтверждено")
    actions = []
    if dates:
        day = iso(dates[0]["date"])
        for delta, title in [
            (7, "Подтвердить площадку и время"),
            (3, "Подготовить анонс"),
            (0, "Провести мероприятие"),
        ]:
            if day.toordinal() > delta and (not start_promo or day - timedelta(days=delta) >= start_promo):
                actions.append(
                    {
                        "date": (day - timedelta(days=delta)).isoformat(),
                        "title": title,
                        "editable": True,
                    }
                )
    result = {
        "mode": "rules",
        "promotionStart": start_promo.isoformat() if start_promo else None,
        "demo": False,
        "recommendedDates": dates,
        "channels": list(channels.values()),
        "eventReferences": references,
        "actions": actions,
        "sources": sorted(sources),
        "warnings": warnings,
    }
    return rerank(body, result)
