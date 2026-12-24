import json
import os
import unittest
from unittest.mock import patch

from importer import date_notes, parse_channels
from planner import plan


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.channel = dict(
            name="Test",
            type="official_social",
            evidence="test",
            url="https://example.org/news",
            placement_permission="not_verified",
        )
        self.request = dict(
            eventType="TEST",
            audience="Students",
            start="2027-01-15",
            end="2027-01-16",
            budget=0,
            venues=[
                dict(id="room", cost=0, availableDates=["2027-01-15", "2027-01-16"])
            ],
        )
        self.card = dict(
            id="item",
            audience="Students",
            start="2027-01-16",
            end="2027-01-16",
            deadline="2027-01-15",
            source="https://example.org",
            review="False",
            channels=[self.channel],
            contact="not a channel",
        )

    def test_strict_json(self):
        for invalid in ("[", "{}", "[null]", '[{"name":"only"}]'):
            with self.assertRaises(ValueError):
                parse_channels(invalid)
        for change in (
            dict(type="contact"),
            dict(placement_permission="verified"),
            dict(url="mailto:contact@example.org"),
        ):
            with self.assertRaises(ValueError):
                parse_channels(json.dumps([dict(self.channel, **change)]))
        self.assertEqual(parse_channels(json.dumps([self.channel])), [self.channel])
        self.assertEqual(parse_channels("old|other"), ["old", "other"])

    def test_timeline(self):
        self.assertEqual(
            date_notes("Заявки до 05.06.2031; финал 20.07.2031."),
            [
                {"date": "2031-06-05", "context": "Заявки до 05.06.2031"},
                {"date": "2031-07-20", "context": "финал 20.07.2031."},
            ],
        )
        self.assertEqual(date_notes("в январе 2027, до 30.02.2027"), [])
        result = plan(self.request, [self.card])
        self.assertEqual(
            [x["conflicts"] for x in result["recommendedDates"]], [[], ["item"]]
        )
        self.assertEqual(result["eventReferences"][0]["deadline"], "2027-01-15")
        self.assertNotIn("contact", result["eventReferences"][0])
        self.assertEqual(len(result["channels"]), 1)
        self.assertEqual(result["channels"][0]["placement_permission"], "not_verified")
        self.assertIsNone(result["channels"][0]["date"])

    def test_exclude_review(self):
        for status in ("True", "", "unknown"):
            result = plan(self.request, [dict(self.card, review=status)])
            for key in ("channels", "sources", "eventReferences"):
                self.assertEqual(result[key], [])
            self.assertFalse(any(x["conflicts"] for x in result["recommendedDates"]))

    @patch.dict(os.environ, ATLAS_MODEL="")
    def test_distinct_channel_urls(self):
        self.card["channels"].append(
            dict(self.channel, url="https://example.org/other")
        )
        result = plan(self.request, [self.card])
        self.assertEqual(len({c["id"] for c in result["channels"]}), 2)
        self.assertEqual(
            result["channels"], plan(self.request, [self.card])["channels"]
        )
