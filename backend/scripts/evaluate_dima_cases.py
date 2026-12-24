"""Reproducible regression comparison; expected labels are never sent to AI."""
import argparse,json,pathlib,sys,time
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"app"))
from event_analysis import rules
parser=argparse.ArgumentParser()
parser.add_argument("--base",help="Optional authorized live app URL for AI comparison")
opts=parser.parse_args()
cases=json.loads((ROOT/"tests"/"dima_cases.json").read_text())
cards={x["id"]:x for x in json.loads((ROOT/"data"/"events.json").read_text())}
client=None
if opts.base:
    import httpx
    client=httpx.Client(base_url=opts.base,timeout=45)
    client.get("/api/session").raise_for_status()
def score(actual,expected):return sum(actual.get(k)==v for k,v in expected.items())
summary=[]
for case in cases:
    expect=case["expected"];baseline=rules(case["input"])
    row={"case":case["case_id"],"fields":len(expect),"rules":score(baseline,expect)}
    actual_links={x["url"].rstrip("/") for x in cards[case["event_id"]]["channels"]}
    expected_links={x.rstrip("/") for x in case["expected_channels"]}
    row.update(channel_links_found=len(actual_links&expected_links),channel_links_expected=len(expected_links),missing_channel_links=sorted(expected_links-actual_links))
    if client:
        start=time.monotonic();response=client.post("/api/catalog/analyze",json={"text":case["input"],"useAI":True,"public":True})
        response.raise_for_status();out=response.json()
        row["live_mode"]=out["mode"];row["live_seconds"]=round(time.monotonic()-start,2)
        row["ai"]=score(out["analysis"],expect) if out["mode"]=="ai" else None
        row["ai_errors"]=[k for k,v in expect.items() if out["analysis"].get(k)!=v] if out["mode"]=="ai" else ["fallback; not scored as AI"]
    summary.append(row)
if client:client.close()
print(json.dumps({"note":"Known-case regression, not independent generalization. Link coverage is separate; review=true events are excluded from planning.","cases":summary,"rules_total":sum(x["rules"] for x in summary),"fields_total":sum(x["fields"] for x in summary)},ensure_ascii=False,indent=2))
