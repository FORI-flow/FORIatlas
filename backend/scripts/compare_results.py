"""Read-only comparison after the run. No prompt or ranking changes here."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "data" / "evaluation"


def read(name):
    return json.loads((ROOT / (name + ".json")).read_text(encoding="utf-8"))


def compare():
    planner = read("planner")
    diagnostics = read("diagnostics")
    expected = read("expectations")
    assert len(planner) == len(diagnostics) == len(expected) == 5
    for p, d, e in zip(planner, diagnostics, expected):
        assert p["id"] == d["id"] == e["case_id"]
        print(p["id"])
        for key in ("rules", "ollama"):
            item = p[key]
            if "error" in item:
                print(key, item["error"])
                continue
            result = item["result"]
            channels = result["channels"]
            order = [c["url"] for c in channels]
            print(
                key,
                item["ms"],
                result["mode"],
                "URLs",
                len(order),
                "same set as raw expectation",
                set(order) == set(e["expected_channels"].split("; ")),
                "failed checks",
                [k for k, v in item["checks"].items() if not v],
            )
        if "result" in p["rules"] and "result" in p["ollama"]:
            a, b = (p[k]["result"] for k in ("rules", "ollama"))
            for key in ("recommendedDates", "actions", "eventReferences", "sources"):
                assert a[key] == b[key], key
            assert sorted(a["channels"], key=lambda x: x["id"]) == sorted(
                b["channels"], key=lambda x: x["id"]
            )
            print("order changed", a["channels"] != b["channels"])
        q = d["qwen"]
        print(
            "notes",
            d["rules"]["ms"],
            len(d["rules"]["result"]),
            "Qwen",
            q["ms"],
            q.get("error"),
        )
        if "result" in q:
            print(
                "verbatim",
                len(q["result"]["verbatim"]),
                "rejected",
                len(q["result"]["rejected"]),
            )


if __name__ == "__main__":
    compare()
