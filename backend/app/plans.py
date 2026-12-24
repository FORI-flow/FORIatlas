import json
from urllib.parse import urlsplit

from importer import iso, valid_url
from venues import array, candidates, label


def actions(items):
    for action in array(items):
        iso(action["date"])
        label(action["title"])
        if type(action["editable"]) is not bool:
            raise ValueError("invalid editable flag")


def save(db, body):
    campaign = label(body["campaignId"])
    if campaign != body["campaignId"] or "/" in campaign or len(campaign) > 200:
        raise ValueError("invalid campaignId")
    params = body["params"]
    allowed = candidates(params)
    for name in array(params.get("ownChannels", [])):
        label(name)
    result = body["recommendations"]
    if result["mode"] not in ("rules", "ai"):
        raise ValueError("unknown mode")
    for warning in array(result["warnings"]):
        label(warning)
    if not all(valid_url(x) for x in array(result["sources"])):
        raise ValueError("invalid sources")
    days = set()
    for day in array(result["recommendedDates"]):
        d = day["date"]
        if d in days or allowed.get(d) != (day["venueId"], day["time"]):
            raise ValueError("unavailable date, time or venue")
        days.add(d)
        label(day["reason"])
        for clash in array(day["conflicts"]):
            label(clash)
    if body["selectedDate"] not in days:
        raise ValueError("select a recommended date")
    ids = set()
    for channel in array(result["channels"]):
        key = label(channel["id"])
        if key in ids:
            raise ValueError("duplicate position")
        ids.add(key)
        label(channel["name"])
        label(channel["reason"])
        if (
            channel.get("eventId")
            and channel.get("placement_permission", "not_verified") != "not_verified"
        ):
            raise ValueError("placement not verified")
        if channel["date"] is not None:
            iso(channel["date"])
        if channel["url"] is not None and not valid_url(channel["url"]):
            raise ValueError("invalid channel URL")
    selected = array(body["selectedChannelIds"])
    if len(set(selected)) != len(selected) or not set(selected) <= ids:
        raise ValueError("unknown or duplicate channel")
    actions(result["actions"])
    actions(body["actions"])
    for key, url in body["links"].items():
        row = db.execute(
            "SELECT code FROM links WHERE campaign=? AND position=?", (campaign, key)
        ).fetchone()
        if key not in ids or not row or urlsplit(url).path != "/r/" + row[0]:
            raise ValueError("invalid link for campaign")
        body["links"][key] = "/r/" + row[0]
    db.execute(
        "INSERT OR REPLACE INTO plans(campaign,payload) VALUES (?,?)",
        (campaign, json.dumps(body, ensure_ascii=False, allow_nan=False)),
    )


def load(db, campaign=None):
    if campaign is None:
        return [
            json.loads(row[0])
            for row in db.execute("SELECT payload FROM plans ORDER BY rowid DESC")
        ]
    row = db.execute(
        "SELECT payload FROM plans WHERE campaign=?", (campaign,)
    ).fetchone()
    return json.loads(row[0]) if row else None
