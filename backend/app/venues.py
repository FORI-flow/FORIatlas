"""Venue availability is supplied separately from event cards."""

import re
from math import isfinite

from importer import iso


def label(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 500:
        raise ValueError("invalid text or identifier")
    return value.strip()


def array(value):
    if type(value) is not list or len(value) > 366:
        raise ValueError("invalid list")
    return value


def money(value):
    return type(value) in (float, int) and 0 <= value <= 10**15 and isfinite(value)


def first_time(windows):
    slots = sorted((w["start"], w["end"]) for w in array(windows))
    last = ""
    for start, end in slots:
        if not all(
            re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", x) for x in (start, end)
        ):
            raise ValueError("HH:mm required")
        if start >= end or start < last:
            raise ValueError("invalid or overlapping windows")
        last = end
    if not slots:
        raise ValueError("empty window list")
    return slots[0][0]


def candidates(body):
    start, end = iso(body["start"]), iso(body.get("end", body["start"]))
    if not start <= end or (end - start).days > 365 or not money(body["budget"]):
        raise ValueError("invalid dates or budget")
    label(body["eventType"])
    label(body["audience"])
    for field in ("city", "title", "topic", "format", "goal"):
        if body.get(field) is not None:
            label(body[field])
    constraints = body.get("constraints", {})
    if not isinstance(constraints, dict) or set(constraints) - {"excludedDates"}:
        raise ValueError("unsupported constraints")
    excluded = {iso(x) for x in array(constraints.get("excludedDates", []))}
    seen, choices = set(), {}
    for venue in array(body.get("venues", [])):
        key = label(venue["id"])
        if key in seen:
            raise ValueError("duplicate venue")
        seen.add(key)
        if "name" in venue:
            label(venue["name"])
        days = set(map(iso, array(venue.get("availableDates", []))))
        times = venue.get("availableTimes")
        windows = (
            {} if times is None else {iso(d): first_time(w) for d, w in times.items()}
        )
        if not windows.keys() <= days:
            raise ValueError("window outside availableDates")
        if not money(venue.get("cost")) or venue["cost"] > body["budget"]:
            continue
        for day in days - excluded:
            if start <= day <= end:
                option = (venue["cost"], key, windows.get(day))
                if day not in choices or option < choices[day]:
                    choices[day] = option
    return {d.isoformat(): (k, t) for d, (_, k, t) in sorted(choices.items())}
