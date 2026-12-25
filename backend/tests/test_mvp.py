import os, tempfile, unittest, uuid
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
import mvp

class MVPTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.over=patch.object(mvp,"SQLITE",Path(self.temp.name)/"atlas.sqlite")
        self.over.start();self.addCleanup(self.over.stop)
        data=patch.dict(os.environ,{"ATLAS_EVENTS":str(Path(self.temp.name)/"empty.json")});data.start();self.addCleanup(data.stop)
        self.a=TestClient(mvp.app);self.b=TestClient(mvp.app)
        self.a.get("/api/session");self.b.get("/api/session")
    def test_frontend_entrypoint_not_cached(self):
        with tempfile.TemporaryDirectory() as dist:
            index=Path(dist)/"index.html"
            index.write_text("<html>test entry</html>")
            with patch.object(mvp,"DIST",Path(dist)):
                for path in ("/", "/?v=0.6.6", "/register?code=test"):
                    response=self.a.get(path)
                    self.assertEqual(response.status_code,200)
                    self.assertIn("no-store",response.headers.get("Cache-Control",""))
                    self.assertIn("test entry",response.text)
    def test_scenario(self):
        params={"eventType":"Семинар","title":"Пицца-питч МФТИ","topic":"Технологическое предпринимательство","audience":"Студенты","city":"Долгопрудный","budget":0,"start":"2027-01-15","end":"2027-01-30","venues":[{"id":"room","name":"МФТИ","cost":0,"availableDates":["2027-01-21","2027-01-25","2027-01-28"]}],"constraints":{"excludedDates":[]},"goal":"50"}
        r=self.a.post("/api/plan",json=params);self.assertEqual(r.status_code,200,r.text);rec=r.json()
        self.assertEqual(rec["recommendedDates"][0]["date"],"2027-01-25")
        self.assertEqual({d["date"]:d["promotionDays"] for d in rec["recommendedDates"]},{"2027-01-21":3,"2027-01-25":7,"2027-01-28":10})
        self.assertEqual(len(rec["channels"]),3)
        cid=str(uuid.uuid4()); ids=[x["id"] for x in rec["channels"][:2]]
        body=dict(campaignId=cid,params=params,recommendations=rec,selectedDate="2027-01-25",selectedChannelIds=ids,actions=rec["actions"],links={})
        response=self.a.post("/api/plans",json=body);self.assertEqual(response.status_code,200,response.text)
        body["version"]=response.json()["version"]
        self.assertEqual(self.b.get(f"/api/plans/{cid}").status_code,404)
        self.assertEqual(self.b.get(f"/api/stats?campaignId={cid}").status_code,404)
        self.assertEqual(self.b.post("/api/advice",json={"campaignId":cid}).status_code,404)
        a=self.a.post("/api/advice",json={"campaignId":cid}); self.assertEqual(a.status_code,200,a.text); self.assertEqual(a.json()["action"],"materials"); self.assertEqual(a.json()["mode"],"rules")
        links=[]
        for i in ids:
            req=dict(campaignId=cid,positionId=i,registrationUrl="demo")
            out=self.a.post("/api/links",json=req);self.assertEqual(out.status_code,200,out.text)
            self.assertEqual(out.json(),self.a.post("/api/links",json=req).json())
            links.append(out.json());body["links"][i]=out.json()["url"]
        self.assertNotEqual(links[0]["code"],links[1]["code"])
        self.assertEqual(self.a.post("/api/plans",json=body).status_code,200)
        self.assertEqual(self.a.post("/api/plans",json=body).status_code,409)
        for link,n in zip(links,[3,2]):
            for _ in range(n):
                result=self.b.get(link["url"],headers={"user-agent":"Mozilla/5.0","sec-fetch-mode":"navigate"},follow_redirects=False)
                self.assertEqual(result.status_code,302)
        for _ in range(2):
            self.assertEqual(self.b.post("/api/register",json={"code":links[0]["code"],"submissionId":"same-person"}).status_code,200)
        self.assertEqual(self.b.post("/api/register",json={"code":links[1]["code"],"submissionId":"same-person"}).status_code,200)
        stats=self.a.get(f"/api/stats?campaignId={cid}").json()
        self.assertEqual(sum(r["clicks"] for r in stats),5)
        self.assertEqual(sum(r["signups"] for r in stats),1)
        materials=self.a.post("/api/materials",json=dict(campaignId=cid,channelId=ids[0],tone="formal")).json()
        self.assertEqual(materials["mode"],"rules");self.assertIn("Пицца-питч МФТИ",materials["letter"])
        self.assertEqual(self.a.get(f"/api/plans/{cid}").json()["selectedDate"],"2027-01-25")
        self.a.post("/api/draft",json={"fields":{"title":"draft"},"slots":[]})
        self.assertEqual(self.a.get("/api/draft").json()["fields"]["title"],"draft")
        self.assertIsNone(self.b.get("/api/draft").json())
        self.b.post("/api/reset",json={})
        self.assertEqual(self.a.get(f"/api/plans/{cid}").status_code,200)
        self.a.post("/api/reset",json={})
        self.assertEqual(self.a.get(f"/api/plans/{cid}").status_code,404)
    def test_catalog_import(self):
        src="https://t.me/atlas_test_channel/123"
        raw="Демо · открытая встреча\n25 января 2027, 18:00\nhttps://t.me/atlas_test_channel/123"
        p=self.a.post("/api/catalog/preview",json={"text":raw}).json()
        self.assertEqual(p["date"],"2027-01-25")
        self.assertEqual(p["time"],"18:00")
        self.assertEqual(p["source"],src)
        self.assertEqual(self.a.post("/api/catalog",json={**p,"city":"Москва","audience":"Студенты"}).status_code,400)
        item={**p,"city":"Долгопрудный","audience":"Студенты","confirmed":True}
        r=self.a.post("/api/catalog",json=item).json()
        self.assertFalse(r["duplicate"])
        self.assertTrue(self.a.post("/api/catalog",json=item).json()["duplicate"])
        self.assertEqual(len(self.a.get("/api/catalog").json()),1)
        self.assertEqual(self.b.get("/api/catalog").json(),[])
        params={"eventType":"Семинар","title":"Пицца-питч МФТИ","topic":"Технологическое предпринимательство","audience":"Студенты","city":"Долгопрудный","budget":0,"start":"2027-01-15","end":"2027-01-30","venues":[{"id":"room","name":"МФТИ","cost":0,"availableDates":["2027-01-21","2027-01-25","2027-01-28"]}],"constraints":{"excludedDates":[]},"goal":"50"}
        params["sourceMode"]="imported"
        result=self.a.post("/api/plan",json=params).json()
        self.assertEqual(result["sourceMode"],"imported")
        self.assertEqual({x["id"] for x in result["eventReferences"]},{r["item"]["id"]})
        self.assertIn(r["item"]["id"],next(d for d in result["recommendedDates"] if d["date"]=="2027-01-25")["conflicts"])
        self.assertTrue(any(x["name"]=="@atlas_test_channel" for x in result["channels"]))
        self.a.post("/api/reset",json={})
        self.assertEqual(self.a.get("/api/catalog").json(),[])
        self.assertEqual(self.a.post("/api/catalog/preview",json={"text":"встреча 25 января"}).json()["date"],"")
        self.assertEqual(self.a.post("/api/catalog/preview",json={"text":raw,"source":"https://evil.example/abc"}).status_code,400)
    def test_reviewed_csv_batch(self):
        raw="id;title;city;start;end;audience;source;review;deadline;channels;contact\n"
        raw+="1;Checked;Долгопрудный;2027-01-25;2027-01-25;Студенты;https://example.org/one;false;;Candidate;do-not-import@example.org\n"
        raw+="2;Review;Долгопрудный;2027-01-28;2027-01-28;Студенты;https://example.org/two;true;;Candidate;do-not-import@example.org\n"
        raw+="3;Bad;Долгопрудный;bad;bad;Студенты;https://example.org/three;false;;;\n"
        r=self.a.post("/api/catalog/csv/preview",json={"text":raw})
        self.assertEqual(r.status_code,200,r.text);self.assertEqual((r.json()["valid"],r.json()["rejected"],r.json()["pending"]),(2,1,1))
        self.assertNotIn("do-not-import",r.text)
        self.assertEqual(self.a.post("/api/catalog/csv",json={"text":raw}).status_code,400)
        out=self.a.post("/api/catalog/csv",json={"text":raw,"confirmed":True}).json()
        self.assertEqual(out["imported"],2)
        self.assertEqual(self.a.post("/api/catalog/csv",json={"text":raw,"confirmed":True}).json()["imported"],0)
        self.assertEqual(self.b.get("/api/catalog").json(),[])
        cards=self.a.get("/api/catalog").json()
        self.assertEqual({x["review"] for x in cards},{"false","true"})
        self.assertNotIn("do-not-import",str(cards))
        params={"eventType":"Семинар","title":"Тест","topic":"Технологическое предпринимательство","audience":"Студенты","city":"Долгопрудный","budget":0,"start":"2027-01-15","end":"2027-01-30","venues":[{"id":"room","name":"МФТИ","cost":0,"availableDates":["2027-01-25","2027-01-28"]}],"constraints":{"excludedDates":[]},"goal":"50"}
        params["sourceMode"]="imported"
        rec=self.a.post("/api/plan",json=params).json()
        self.assertTrue(all(not x["title"].startswith("Демо") for x in rec["eventReferences"]))
        self.assertIn("Checked",[x["title"] for x in rec["eventReferences"]])
        self.assertNotIn("Review",[x["title"] for x in rec["eventReferences"]])
    def test_unique_channels_and_total_budget(self):
        params={"eventType":"Семинар","title":"Тест","topic":"Технологическое предпринимательство","audience":"Студенты","city":"Долгопрудный","budget":100,"start":"2027-01-15","end":"2027-01-30","venues":[{"id":"room","name":"МФТИ","cost":0,"availableDates":["2027-01-25"]}],"constraints":{"excludedDates":[]},"goal":"50","promotionStart":"2027-01-18"}
        events=[]
        for i,url in enumerate(["https://example.org/c1","https://example.org/c1/","https://example.org/c2"]):
            events.append({"id":str(i),"title":"Test","city":"Долгопрудный","start":"2027-01-21","end":"2027-01-21","audience":"Студенты","review":"false","source":"https://example.org/event/"+str(i),"channels":[{"name":"candidate "+str(i),"url":url,"cost":80}]})
        rec=mvp.plan(params,events)
        self.assertEqual(len(rec["channels"]),2)
        cid=str(uuid.uuid4());ids=[x["id"] for x in rec["channels"]]
        body=dict(campaignId=cid,params=params,recommendations=rec,selectedDate="2027-01-25",selectedChannelIds=ids,actions=rec["actions"],links={})
        self.assertEqual(self.a.post("/api/plans",json=body).status_code,400)
        body["selectedChannelIds"]=ids[:1]
        self.assertEqual(self.a.post("/api/plans",json=body).status_code,200)
    def test_persistent_ai_limits(self):
        day="2026-12-24"
        with patch.dict(os.environ,{"ATLAS_AI_DAILY_LIMIT":"2","ATLAS_AI_SESSION_LIMIT":"1"}):
            mvp.reserve_ai(day,"a")
            with self.assertRaises(ValueError):mvp.reserve_ai(day,"a")
            mvp.reserve_ai(day,"b")
            with self.assertRaises(ValueError):mvp.reserve_ai(day,"c")
            with mvp.db() as c:
                rows=dict(c.execute("SELECT owner,count FROM atlas_ai_usage WHERE day=?",(day,)).fetchall())
            self.assertEqual(rows,{"__total__":2,"a":1,"b":1})
            mvp.reserve_ai("2026-12-25","a")
    def test_curated_team_catalog_and_review_filter(self):
        path=Path(__file__).resolve().parents[1]/"data"/"events.json"
        with patch.dict(os.environ,{"ATLAS_EVENTS":str(path)}):
            events=self.a.get("/api/events").json()
            self.assertEqual(len(events),15);self.assertEqual(sum(x["review"]=="true" for x in events),4)
            self.assertTrue(all("contact" not in x and "organizer" not in x for x in events))
            params={"eventType":"Семинар","title":"Тест","topic":"Предпринимательство","audience":"Студенты","city":"Москва","budget":0,"start":"2027-01-15","end":"2027-01-30","venues":[{"id":"room","name":"МФТИ","cost":0,"availableDates":["2027-01-21","2027-01-25","2027-01-28"]}],"constraints":{"excludedDates":[]},"goal":"50","sourceMode":"imported"}
            rec=self.a.post("/api/plan",json=params).json()
            self.assertGreater(len(rec["eventReferences"]),0)
            flagged={x["id"] for x in events if x["review"]=="true"}
            self.assertFalse(any(x["id"] in flagged or x["id"].startswith("demo-") for x in rec["eventReferences"]))
            self.assertTrue(any(x["origin"]=="team" for x in rec["eventReferences"]))
    def test_analysis_endpoint(self):
        r=self.a.post("/api/catalog/analyze",json={"text":"Событие 18.02.2027, регистрация обязательна.","useAI":False})
        self.assertEqual(r.status_code,200);self.assertEqual(r.json()["mode"],"rules");self.assertIsNone(r.json()["analysis"]["registration_deadline"]);self.assertEqual(r.json()["analysis"]["event_start"],"2027-02-18")
    def test_invalid_and_health(self):
        self.assertTrue(self.a.get("/api/health").json()["ok"])
        self.assertEqual(self.a.post("/api/plan",json={"budget":-1}).status_code,400)
        self.assertEqual(self.a.post("/api/plans",json={}).status_code,400)
        self.assertEqual(self.a.post("/api/register",json={"code":"bad","submissionId":"x"}).status_code,404)
