"""Audit the local 15-card delivery and compare the independent source lists."""

import csv
import json
from collections import Counter
from datetime import datetime
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"


def read(path):
    return json.loads((DATA / path).read_text(encoding="utf-8"))


def inspect():
    cards = read("events.json")
    with (DATA / "originals/FORI_Atlas_15_events_updated_2026-12-23.csv").open(
        encoding="utf-8-sig", newline=""
    ) as src:
        originals = list(csv.DictReader(src, delimiter=";"))
    assert len(cards) == len(originals) == len({r["id"] for r in cards}) == 15
    assert Counter(r["review"] for r in cards) == {"True": 4, "False": 11}
    assert sum(r["deadline"] is None for r in cards) == 5
    assert Counter(c["placement_permission"] for r in cards for c in r["channels"]) == {
        "not_verified": 38
    }
    for r, card in zip(originals, cards):
        for key in ("start", "end", "deadline", "checked"):
            assert card[key] == (
                datetime.strptime(r[key], "%d.%m.%Y").date().isoformat()
                if r[key]
                else None
            )
        for key in (
            "id",
            "description",
            "title",
            "city",
            "audience",
            "review",
            "source",
            "secondSource",
        ):
            assert card[key] == r[key].strip()
        assert card["channels"] == json.loads(r["channels"])
        assert "contact" not in card
    print("15 unique cards, 38 unverified channels, 5 missing deadlines, 4 flagged")
    inputs = read("evaluation/inputs.json")
    answers = read("evaluation/expectations.json")
    with (DATA / "originals/FORI_Atlas_5_independent_test_cases_2026-12-24.csv").open(
        encoding="utf-8-sig", newline=""
    ) as src:
        cases = list(csv.DictReader(src, delimiter=";"))
    assert len(inputs) == len(answers) == len(cases) == 5
    for case, answer, original in zip(inputs, answers, cases):
        assert len(original) == 10 and {**case, **answer} == original
        (card,) = [r for r in cards if r["source"] in case["source_urls"].split(" | ")]
        wanted = set(answer["expected_channels"].split("; "))
        actual = {x["url"] for x in card["channels"]}
        print(
            case["case_id"],
            card["review"],
            card["start"],
            card["end"],
            card["deadline"],
            "missing",
            wanted - actual,
            "extra",
            actual - wanted,
        )


if __name__ == "__main__":
    inspect()
