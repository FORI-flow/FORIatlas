"""Local smoke check with each imported audience; no records saved."""

import json
import sys
from http.client import HTTPConnection
from pathlib import Path

events = json.loads(
    (Path(__file__).resolve().parents[1] / "data/events.json").read_text()
)
matches = 0
for event in events:
    body = dict(
        eventType="TEST",
        start=event["start"],
        audience=event["audience"],
        city=event["city"],
        budget=0,
        venues=[dict(id="test", cost=0, availableDates=[event["start"]])],
    )
    conn = HTTPConnection("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 8000)
    conn.request(
        "POST", "/api/plan", json.dumps(body), {"Content-Type": "application/json"}
    )
    response = conn.getresponse()
    result = json.load(response)
    conn.close()
    assert response.status == 200, result
    conflict = event["id"] in result["recommendedDates"][0]["conflicts"]
    assert conflict == (event["review"].lower() in ("false", "0", "no")), event["id"]
    if conflict:
        assert event["source"] in result["sources"]
        matches += 1
    print(
        event["id"], response.status, result["mode"], conflict, len(result["channels"])
    )
print(len(events), "tested,", matches, "self-matches")
