import json
import os
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

import importer
import server

REQUEST = dict(
    eventType="Семинар",
    start="2027-01-15",
    end="2027-01-17",
    audience="Студенты",
    budget=0,
    constraints={"excludedDates": []},
    venues=[
        dict(
            id="test-room",
            name="Тестовая площадка",
            availableDates=["2027-01-16"],
            cost=0,
        )
    ],
)


class Acceptance(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for override in (
            patch.object(server, "DB", Path(tmp.name) / "test.sqlite"),
            patch.object(server, "EVENTS", Path(tmp.name) / "events.json"),
            patch.dict(os.environ, ATLAS_MODEL="qwen3:1.7b"),
        ):
            override.start()
            self.addCleanup(override.stop)
        os.environ.pop("BASE_URL", None)
        self.api = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        self.addCleanup(self.api.server_close)
        threading.Thread(target=self.api.serve_forever, daemon=True).start()
        self.addCleanup(self.api.shutdown)

    def call(self, path, body=None, status=200, method=None, **headers):
        conn = HTTPConnection(*self.api.server_address, timeout=5)
        try:
            headers.setdefault("User-Agent", "Mozilla/5.0")
            headers["Content-Type"] = "application/json"
            conn.request(
                method or ("GET" if body is None else "POST"),
                path,
                None if body is None else json.dumps(body),
                headers,
            )
            response = conn.getresponse()
            raw = response.read()
            self.assertEqual(response.status, status, raw)
            return json.loads(raw) if raw else response.getheader("Location")
        finally:
            conn.close()

    def test_links(self):
        campaign = dict(campaignId="test-campaign", registrationUrl="demo")
        self.call(
            "/api/links",
            dict(campaign, positionId="test-A", registrationUrl="https://example.org"),
            400,
        )
        links = []
        for pos in ("test-A", "test-B"):
            payload = dict(campaign, positionId=pos)
            link = self.call("/api/links", payload)
            self.assertEqual(link, self.call("/api/links", payload))
            links.append(link)
            path = urlsplit(link["url"]).path
            self.call(path, status=405, method="HEAD")
            for h in (
                {"User-Agent": "TelegramBot"},
                {"Sec-Purpose": "prefetch"},
                {"User-Agent": "curl"},
                {"Sec-Fetch-Mode": "cors"},
            ):
                self.call(path, status=302, **h)
            destination = self.call(path + "?next=https://example.org", status=302)
            self.assertEqual(destination, "/register?code=" + link["code"])
            self.assertEqual(
                self.call("/register/" + link["code"]),
                dict(code=link["code"], testOnly=True),
            )
        self.assertNotEqual(*links)
        for _ in range(2):
            self.assertEqual(
                self.call(
                    "/api/register", dict(code=links[0]["code"], submissionId="test-1")
                ),
                {"ok": True},
            )
        stats = self.call("/api/stats?campaignId=test-campaign")
        self.assertEqual(
            stats,
            [
                dict(positionId="test-A", clicks=1, signups=1),
                dict(positionId="test-B", clicks=1, signups=0),
            ],
        )
        print(json.dumps({"temporaryLinks": links, "stats": stats}))

    def test_plan(self):
        result = self.call("/api/plan", REQUEST)
        self.assertEqual(result["mode"], "rules")
        self.assertIsNone(result["recommendedDates"][0]["time"])
        print(json.dumps(result, ensure_ascii=False))
        for bad in (
            dict(budget=True),
            dict(constraints={"unknown": True}),
            dict(budget=float("nan")),
            dict(start="bad"),
        ):
            self.call("/api/plan", dict(REQUEST, **bad), 400)
        server.EVENTS.write_text(
            json.dumps(
                [
                    dict(
                        id="test",
                        source="https://example.org",
                        audience="Студенты",
                        channels=["A", "B"],
                        review="false",
                        start="2027-01-16",
                        end="2027-01-16",
                    )
                ]
            )
        )
        with patch(
            "ranking.request_order",
            side_effect=[
                TimeoutError(),
                {"order": [0, 0]},
                {"order": [0, 1], "url": "fake"},
                {"order": [1, 0]},
            ],
        ):
            for _ in range(3):
                result = self.call("/api/plan", REQUEST)
                self.assertEqual(result["mode"], "rules")
                self.assertEqual(result["recommendedDates"][0]["conflicts"], ["test"])
            ranked = self.call("/api/plan", REQUEST)
            self.assertEqual(ranked["mode"], "ai")
            self.assertEqual(ranked["channels"], result["channels"][::-1])
            self.assertEqual(ranked["sources"], ["https://example.org"])

    def test_import(self):
        path = server.EVENTS.with_suffix(".csv")
        row = ";TEST;TEST;2027-01-01;2027-01-01;TEST;"
        path.write_text(
            ";".join(importer.REQUIRED)
            + ";channels\n"
            + "1"
            + row
            + "https://example.org;A|A\n"
            + "2"
            + row
            + "https://example.org;B\n"
            + "3"
            + row
            + "https://[bad;C\n"
        )
        cards, report = importer.load_csv(path)
        self.assertEqual(cards[0]["channels"], ["A"])
        self.assertEqual([r["accepted"] for r in report], [True, False, False])
        self.assertIn("description", report[0]["empty"])

    def test_persistence(self):
        self.assertTrue(self.call("/api/health")["ok"])
        self.assertEqual(self.call("/api/plans"), [])
        self.call("/api/plans/missing", status=404)
        req = dict(REQUEST, ownChannels=[" A ", "a", "B"], city=None)
        with patch.dict(os.environ, ATLAS_MODEL=""):
            result = self.call("/api/plan", req)
        ids = [x["id"] for x in result["channels"]]
        self.assertEqual(len(set(ids)), 2)
        self.assertIsNone(result["channels"][0]["url"])
        item = dict(
            campaignId="test",
            params=req,
            recommendations=result,
            selectedChannelIds=ids,
            selectedDate="2027-01-16",
            actions=result["actions"],
            links={},
        )
        self.call("/api/plans", item)
        changed = dict(
            item, actions=[dict(title="edited", date="2027-01-15", editable=True)]
        )
        self.call("/api/plans", changed)
        self.call("/api/plans", dict(item, selectedDate="2027-01-17"), 400)
        self.call("/api/plans", dict(item, selectedChannelIds=["fake"]), 400)
        self.call("/api/plans", dict(item, links={ids[0]: "/r/fake"}), 400)
        self.assertEqual(self.call("/api/plans"), [changed])
        self.assertEqual(self.call("/api/plans/test"), changed)

    def test_windows(self):
        day = "2027-01-16"
        slots = [{"start": "12:00", "end": "13:00"}]
        venue = dict(REQUEST["venues"][0], availableTimes={day: slots})
        result = self.call("/api/plan", dict(REQUEST, venues=[venue]))
        self.assertEqual(result["recommendedDates"][0]["time"], "12:00")
        slots.append({"start": "12:30", "end": "14:00"})
        self.call("/api/plan", dict(REQUEST, venues=[venue]), 400)
        slots.pop()
        slots[0]["end"] = "24:70"
        self.call("/api/plan", dict(REQUEST, venues=[venue]), 400)
        result = self.call(
            "/api/plan", dict(REQUEST, constraints={"excludedDates": [day]})
        )
        self.assertEqual(result["recommendedDates"], [])

    def test_idn(self):
        self.assertTrue(importer.valid_url("https://пример.рф/test"))
        self.assertFalse(importer.valid_url("https://example.xn--/"))

    def test_external_is_unknown(self):
        target = "https://example.org/test"
        payload = dict(campaignId="ext", positionId="test", registrationUrl=target)
        with patch.dict(os.environ, ATLAS_REGISTRATION_URL=target):
            code = self.call("/api/links", payload)["code"]
            self.assertEqual(self.call("/r/" + code, status=302), target)
            self.call("/api/links", dict(payload, registrationUrl="demo"), 400)
            self.call("/api/register", dict(code=code, submissionId="test"), 400)
            self.assertEqual(
                self.call("/api/stats?campaignId=ext"),
                [dict(positionId="test", clicks=1, signups=None)],
            )
        self.call("/r/" + code, status=410)
