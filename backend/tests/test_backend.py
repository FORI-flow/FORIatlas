import pathlib
import tempfile
import unittest
from unittest.mock import patch

import importer
import server


class Tests(unittest.TestCase):
    def test_constraints(self):
        result = server.plan(
            {
                "eventType": "test",
                "start": "2027-01-01",
                "end": "2027-01-03",
                "audience": "test",
                "budget": 0,
                "venues": [
                    {
                        "id": "one",
                        "cost": 0,
                        "availableDates": ["2027-01-01", "2027-01-02"],
                    },
                    {"id": "expensive", "cost": 10, "availableDates": ["2027-01-03"]},
                ],
                "constraints": {"excludedDates": ["2027-01-01"]},
            },
            [],
        )
        self.assertEqual(result["mode"], "rules")
        self.assertEqual(
            [x["date"] for x in result["recommendedDates"]], ["2027-01-02"]
        )
        self.assertEqual(result["channels"], [])

    def test_separate_statistics(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(server, "DB", pathlib.Path(tmp) / "test.sqlite"),
        ):
            with server.connect() as db:
                a = server.make_link(db, "test", "A")
                b = server.make_link(db, "test", "B")
                self.assertNotEqual(a, b)
                self.assertEqual(a, server.make_link(db, "test", "A"))
                db.execute("UPDATE links SET clicks=1")
                server.register(db, a, "test-submission")
                server.register(db, a, "test-submission")
                self.assertEqual(
                    server.stats(db, "test"),
                    [
                        {"positionId": "A", "clicks": 1, "signups": 1},
                        {"positionId": "B", "clicks": 1, "signups": 0},
                    ],
                )

    def test_csv_errors(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = pathlib.Path(tmp) / "test.csv"
            p.write_text(
                "id;title;city;start;end;audience;source;channels\n1;TEST;TEST;2027-01-01;2027-01-02;TEST;https://example.org;TEST\n1;TEST;TEST;2027-01-01;2027-01-02;TEST;https://example.org;TEST\n2;TEST;TEST;2027-01-03;2027-01-02;TEST;not-a-url;\n",
                encoding="utf-8-sig",
            )
            cards, report = importer.load_csv(p)
            self.assertEqual(len(cards), 1)
            self.assertEqual(report[1]["errors"], ["duplicate ID"])
            self.assertEqual(len(report[2]["errors"]), 2)

    def test_local_dates(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "dates.csv"
            path.write_text(
                ";".join(importer.REQUIRED) + ";checked;deadline\n"
                "1;Test;City;02.01.2027;03.01.2027;Test;https://example.org;23.12.2026;01.01.2027\n"
                "2;Bad;City;31.02.2027;03.03.2027;Test;https://example.org;;\n"
            )
            cards, report = importer.load_csv(path)
            self.assertEqual(len(cards), 1)
            self.assertEqual(cards[0]["start"], "2027-01-02")
            self.assertEqual(cards[0]["deadline"], "2027-01-01")
            self.assertEqual(cards[0]["checked"], "2026-12-23")
            self.assertIn("invalid date", report[1]["errors"])
