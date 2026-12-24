"""CSV importer; syntax validation is not source-content verification."""

import csv
import json
import pathlib
import re
import sys
from datetime import date, datetime
from urllib.parse import urlparse

ROOT = pathlib.Path(__file__).resolve().parents[1]
REQUIRED = ("id", "title", "city", "start", "end", "audience", "source")


def valid_url(value):
    try:
        p = urlparse(value)
        _ = p.port
        if p.hostname:
            p.hostname.encode("idna").decode("idna")
        if not p.hostname or not re.fullmatch(
            r"(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+(?:[a-zA-Z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])",
            p.hostname.encode("idna").decode(),
        ):
            return False
    except (ValueError, UnicodeError):
        return False
    if any(c.isspace() or ord(c) < 32 or c == chr(92) for c in value):
        return False
    return (
        p.scheme in ("http", "https")
        and bool(p.hostname)
        and p.username is None
        and p.password is None
    )


def iso(value):
    d = date.fromisoformat(value)
    if d.isoformat() != value:
        raise ValueError("YYYY-MM-DD required")
    return d


CHANNEL_TYPES = {
    "official_event_site",
    "official_social",
    "official_organizer_news",
    "official_registration_platform",
    "press_media_section",
}


def parse_channels(raw):
    if not raw.startswith(("[", "{")):
        return list(dict.fromkeys(x.strip() for x in raw.split("|") if x.strip()))
    items = json.loads(raw)
    if not isinstance(items, list):
        raise ValueError("channels must be a JSON array")
    result, seen = [], set()
    for c in items:
        fields = ("name", "url", "type", "evidence", "placement_permission")
        if not isinstance(c, dict) or not all(
            isinstance(c.get(k), str) and c[k].strip() for k in fields
        ):
            raise ValueError("incomplete channel")
        if not valid_url(c["url"]) or c["type"] not in CHANNEL_TYPES:
            raise ValueError("invalid channel URL or type")
        if c["placement_permission"] != "not_verified":
            raise ValueError("unsupported permission status")
        key = c["name"].strip().casefold(), c["url"]
        if key in seen or len(c["name"]) > 500:
            raise ValueError("duplicate or oversized channel")
        seen.add(key)
        result.append({k: c[k] for k in fields})
    return result


def date_notes(description):
    """Keep local context and precision. No inference of unstated years or roles."""
    notes = []
    for clause in re.split(r";\s*|(?<=\.)\s+(?=[А-ЯЁ])", description):
        for match in re.finditer(r"(?<!\d)(\d{2}\.\d{2}\.\d{4})(?!\d)", clause):
            try:
                day = datetime.strptime(match[1], "%d.%m.%Y").date()
            except ValueError:
                continue
            notes.append({"date": day.isoformat(), "context": clause})
    return notes


def load_csv(path):
    accepted, report, seen = [], [], set()
    with open(path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f, delimiter=";", strict=True)
        fields = reader.fieldnames or []
        if len(set(fields)) != len(fields) or "" in fields:
            raise ValueError("duplicate or empty header")
        identities = set()
        missing = [k for k in REQUIRED if k not in (reader.fieldnames or [])]
        if missing:
            raise ValueError("Missing columns: " + ", ".join(missing))
        for row in reader:
            errors = []
            if None in row:
                errors.append("extra columns")
            card = {k: (v or "").strip() for k, v in row.items() if k is not None}
            for field in ("start", "end", "deadline", "checked"):
                value = card.get(field, "")
                if re.fullmatch(r"[0-9]{2}[.][0-9]{2}[.][0-9]{4}", value):
                    try:
                        card[field] = (
                            datetime.strptime(value, "%d.%m.%Y").date().isoformat()
                        )
                    except ValueError:
                        pass  # Report the invalid date below.
            if card.get("checked"):
                try:
                    iso(card["checked"])
                except ValueError:
                    errors.append("invalid checked")
            for k in REQUIRED:
                if not card.get(k):
                    errors.append("missing " + k)
            try:
                if iso(card["start"]) > iso(card["end"]):
                    errors.append("start after end")
            except (ValueError, KeyError):
                errors.append("invalid date")
            for k in ("source", "secondSource"):
                if card.get(k) and not valid_url(card[k]):
                    errors.append("invalid " + k)
            if card.get("deadline"):
                try:
                    iso(card["deadline"])
                except ValueError:
                    errors.append("invalid deadline")
            identity = tuple(
                " ".join(card[k].casefold().split()) for k in ("title", "city", "start")
            )
            if identity in identities and card["id"] not in seen:
                errors.append("duplicate event")
            if card.get("id") in seen:
                errors.append("duplicate ID")
            try:
                card["channels"] = parse_channels(card.get("channels", ""))
            except ValueError as exc:
                errors.append("invalid channels: " + str(exc))
            if not errors:
                seen.add(card["id"])
                identities.add(identity)
                card["deadline"] = card.get("deadline") or None
                card["dateNotes"] = date_notes(card.get("description", ""))
                accepted.append(
                    {
                        k: card[k]
                        for k in REQUIRED
                        + (
                            "channels",
                            "description",
                            "secondSource",
                            "review",
                            "deadline",
                            "topic",
                            "checked",
                            "dateNotes",
                        )
                        if k in card
                    }
                )
            report.append(
                {
                    "row": reader.line_num,
                    "id": card.get("id"),
                    "review": card.get("review"),
                    "channelCount": len(card["channels"])
                    if isinstance(card["channels"], list)
                    else None,
                    "empty": [
                        k
                        for k in (
                            "description",
                            "channels",
                            "review",
                            "deadline",
                            "secondSource",
                        )
                        if not card.get(k)
                    ],
                    "accepted": not errors,
                    "errors": errors,
                }
            )
    return accepted, report


if __name__ == "__main__":
    cards, report = load_csv(sys.argv[1])
    target = ROOT / "data"
    target.mkdir(exist_ok=True)
    if cards and all(r["accepted"] for r in report):
        pending = target / "events.json.tmp"
        pending.write_text(
            json.dumps(cards, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        pending.replace(target / "events.json")
    (target / "import-report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        json.dumps(
            {
                "accepted": len(cards),
                "rejected": sum(not r["accepted"] for r in report),
                "rows": report,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    if not cards or any(r["errors"] for r in report):
        sys.exit("Import skipped: empty or invalid batch")
