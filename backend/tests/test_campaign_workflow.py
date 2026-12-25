import os,sqlite3,tempfile,unittest,uuid,io,json
from pathlib import Path
from datetime import date,timedelta
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qsl
from fastapi.testclient import TestClient
import mvp, campaign_workflow as w, ai_provider

def sample():
    start=date.fromisoformat(w.moscow_day()); end=start+timedelta(days=7)
    channels=[dict(id=f"ch{i}",type=t,name=n,contact="",evidence="") for i,(t,n) in enumerate([("telegram","Office"),("telegram","Partner"),("email","University")])]
    return dict(campaignId=uuid.uuid4().hex,title="Workshop",audience="Students",description="Test registration",start=str(start),end=str(end),budget=None,registrationUrl="",channels=channels,placements=[dict(id=f"post{i}",channelId=c["id"],date=str(start),reason="Manual",text="",status="draft",proof="") for i,c in enumerate(channels)])

class CampaignTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.db=Path(self.temp.name)/"test.sqlite"
        for p in (patch.object(mvp,"SQLITE",self.db),patch.object(mvp,"DB",None),patch.dict(os.environ,{"ATLAS_AI_PROVIDER":"rules","ATLAS_OWNER_PASSWORD":"test-only"},clear=True)):
            p.start();self.addCleanup(p.stop)
        self.a=TestClient(mvp.app);self.b=TestClient(mvp.app)
        self.a.get("/api/session");self.b.get("/api/session")
    def save(self,p,client=None):
        out=(client or self.a).post("/api/campaigns",json=p)
        self.assertEqual(out.status_code,200,out.text)
        return out.json()
    def test_three_placements_repeat_stats_draft_isolation(self):
        p=sample();self.a.post("/api/campaigns/draft",json=p)
        self.assertEqual(self.a.get("/api/campaigns/draft").json()["title"],p["title"])
        self.assertIsNone(self.b.get("/api/campaigns/draft").json())
        p=self.save(p); c=p["campaignId"]; codes=[x["code"] for x in p["placements"]]
        self.assertEqual(len(set(codes)),3);self.assertEqual(self.b.get("/api/campaigns").json(),[])
        self.assertEqual(p["placements"][0]["target"],"demo"); self.assertTrue(p["placements"][0]["illustrativeTarget"].startswith("https://example.org/reg?"))
        self.assertEqual(self.b.get("/r/"+codes[0],follow_redirects=False,headers={"user-agent":"TestBot"}).headers["location"],"/register?code="+codes[0])
        p["demoPreviewUrl"]="https://example.net/reg?a=1";p=self.save(p);self.assertEqual([x["code"] for x in p["placements"]],codes);self.assertTrue(p["placements"][0]["illustrativeTarget"].startswith("https://example.net/reg?a=1&"));self.assertEqual(p["placements"][0]["target"],"demo")
        self.assertEqual(self.b.get(f"/api/campaigns/{c}").status_code,404)
        self.assertEqual(self.b.get(f"/api/campaigns/{c}/results").status_code,404)
        self.assertEqual(self.b.post("/api/materials",json={"campaignId":c,"placementId":"post0"}).status_code,404)
        p["placements"][0]["date"]=str(date.fromisoformat(p["start"])+timedelta(days=1));p["placements"][0]["text"]="Edited!"
        p=self.save(p);self.assertEqual([x["code"] for x in p["placements"]],codes)
        self.assertEqual(self.a.get(f"/api/campaigns/{c}").json()["placements"][0]["text"],"Edited!")
        p["placements"].append(dict(id="repeat",channelId="ch0",date=p["start"],text="",reason="Repeat",status="draft",proof=""))
        p=self.save(p);codes=[x["code"] for x in p["placements"]];self.assertEqual(len(set(codes)),4)
        nav={"user-agent":"Mozilla/5.0","sec-fetch-mode":"navigate"}
        for n,code in zip([3,1,0,0],codes):
            for _ in range(n):self.assertEqual(self.b.get("/r/"+code,headers=nav,follow_redirects=False).status_code,302)
        for headers in ({"user-agent":"TelegramBot"},{"user-agent":"Mozilla/5.0","sec-purpose":"prefetch"},{"user-agent":"Mozilla/5.0","sec-fetch-mode":"cors"}):
            self.b.get("/r/"+codes[0],headers=headers,follow_redirects=False)
        self.b.head("/r/"+codes[0],headers=nav,follow_redirects=False)
        for _ in range(2):self.b.post("/api/register",json={"code":codes[0],"submissionId":"test-same"})
        stats=self.a.get(f"/api/campaigns/{c}/results").json()
        self.assertEqual(stats["clicks"],4);self.assertEqual([r["share"] for r in stats["rows"]],[75.0,25.0,0.0,0.0]);self.assertEqual(stats["signups"],1)
        self.assertEqual(sum(r["clicks"] for r in stats["days"]),4)
        self.assertEqual(self.a.get(f"/api/campaigns/{c}/results?start=2099-01-01").json()["clicks"],0)
        csv=self.a.get(f"/api/campaigns/{c}/results.csv");self.assertEqual(csv.status_code,200);self.assertIn("75.0",csv.text)
        self.assertEqual(self.a.get("/api/plans").json(),[])
        self.assertEqual(self.b.post("/api/campaigns",json=p).status_code,404)
        old=p.copy();p=self.save(p);self.assertEqual(self.a.post("/api/campaigns",json=old).status_code,409)
        self.b.post("/api/reset",json={});self.assertEqual(self.a.get(f"/api/campaigns/{c}").status_code,200)
        self.a.post("/api/reset",json={});self.assertEqual(self.b.get("/r/"+codes[0]).status_code,404)
    def test_ready_demo_isolated_baseline_and_real_test_increment(self):
        mvp.rate.clear();self.addCleanup(mvp.rate.clear)
        path="/api/demo/ready"
        a=self.a.post(path,json={});self.assertEqual(a.status_code,200,a.text)
        p=a.json();cid=p["campaignId"];code=p["placements"][0]["code"]
        b=self.b.post(path,json={}).json()
        self.assertNotEqual(b["campaignId"],cid)
        self.assertNotEqual(b["placements"][0]["code"],code)
        self.assertEqual(self.b.get(f"/api/campaigns/{cid}").status_code,404)
        self.assertEqual(p["summary"]["clicks"],280);self.assertEqual(p["summary"]["signups"],70)
        self.assertEqual([x["clicks"] for x in p["summary"]["rows"]],[186,94])
        self.assertEqual([x["signups"] for x in p["summary"]["rows"]],[56,14])
        self.assertEqual(sum(x["clicks"] for x in p["summary"]["days"]),280)
        self.assertEqual(sum(x["clicks"] for x in p["summary"]["signupDays"]),70)
        with sqlite3.connect(self.db) as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM atlas_clicks").fetchone()[0],0)
            self.assertEqual(c.execute("SELECT COUNT(*) FROM atlas_registrations").fetchone()[0],0)
        self.assertEqual(self.a.post(path,json={}).json()["campaignId"],cid)
        self.assertEqual(self.a.get(f"/api/campaigns/{cid}/results?start={w.moscow_day()}").json()["clicks"],55)
        self.b.get("/r/"+code,headers={"user-agent":"Mozilla/5.0","sec-fetch-mode":"navigate"},follow_redirects=False)
        self.b.post("/api/register",json={"code":code,"submissionId":"ready-test"})
        stats=self.a.get(f"/api/campaigns/{cid}/results").json()
        self.assertEqual((stats["clicks"],stats["signups"]),(281,71))
        self.assertEqual(self.b.post(path,json={}).json()["summary"]["clicks"],280)
        self.assertIn("Учебные данные",self.a.get(f"/api/campaigns/{cid}/results.csv").text)
        p["demoBaseline"]={"post-club":[[w.moscow_day(),9999,9999]]}
        saved=self.save(p);self.assertEqual(saved["summary"]["clicks"],281)
        self.assertEqual(self.save(dict(sample(),demoBaseline=p["demoBaseline"]))["summary"]["clicks"],0)
        real=TestClient(mvp.app);real.post("/api/login",json={"password":"test-only"})
        self.assertEqual(real.post(path,json={}).status_code,403)
        self.a.post("/api/reset",json={})
        self.assertEqual(self.b.post(path,json={}).json()["summary"]["clicks"],280)
        self.assertEqual(self.a.post(path,json={}).json()["summary"]["clicks"],280)
    def test_event_drafts_thread_access_and_migration(self):
        a=sample();b=sample();b["title"]="Second event"
        self.assertEqual(self.a.post("/api/campaigns/draft",json=a).status_code,200)
        self.assertEqual(self.a.post("/api/campaigns/draft",json=b).status_code,200)
        self.assertEqual({x["campaignId"] for x in self.a.get("/api/campaigns/drafts").json()},{a["campaignId"],b["campaignId"]})
        self.assertEqual(self.b.get("/api/campaigns/drafts").json(),[])
        a=self.save(a);b=self.save(b);aid=a["campaignId"];bid=b["campaignId"]
        path=lambda cid:f"/api/campaigns/{cid}/thread"
        msg={"q":"First","a":"Only event A","period":"All","mode":"rules"}
        self.assertEqual(self.a.post(path(aid),json=msg).status_code,200)
        self.assertEqual(self.a.get(path(bid)).json(),[])
        self.assertEqual(self.a.get(path(aid)).json(),[msg])
        self.assertEqual(self.b.get(path(aid)).status_code,404)
        self.assertEqual(self.b.post(path(aid),json=msg).status_code,404)
        self.assertEqual(self.b.post("/api/campaigns/draft",json=a).status_code,404)
        self.assertEqual(self.b.post("/api/reset",json={}).status_code,200)
        self.assertEqual(self.a.get(path(aid)).json(),[msg])
        self.assertEqual(self.a.post("/api/reset",json={}).status_code,200)
        self.assertEqual(self.a.get(path(aid)).status_code,404)
    def test_convert_legacy_preserves_tracking_and_tasks(self):
        params={"eventType":"Семинар","title":"МИРЭА ПИТЧ","topic":"Предпринимательство","audience":"Студенты","city":"Долгопрудный","budget":0,"start":"2027-01-15","end":"2027-01-30","venues":[{"id":"room","name":"МФТИ","availableDates":["2027-01-25"],"cost":0}],"constraints":{"excludedDates":[]},"goal":"50"}
        rec=self.a.post("/api/plan",json=params).json();cid=uuid.uuid4().hex;ch=rec["channels"][0]["id"]
        old=dict(campaignId=cid,params=params,recommendations=rec,selectedDate=rec["recommendedDates"][0]["date"],selectedChannelIds=[ch],actions=rec["actions"],links={})
        self.assertEqual(self.a.post("/api/plans",json=old).status_code,200)
        link=self.a.post("/api/links",json={"campaignId":cid,"positionId":ch,"registrationUrl":"demo"}).json();code=link["code"]
        self.b.get("/r/"+code,headers={"user-agent":"Mozilla/5.0","sec-fetch-mode":"navigate"},follow_redirects=False)
        self.b.post("/api/register",json={"code":code,"submissionId":"old-registration"})
        path=f"/api/campaigns/{cid}/convert"
        self.assertEqual(self.b.post(path,json={"confirmed":True}).status_code,404)
        self.assertEqual(self.a.post(path,json={}).status_code,400)
        response=self.a.post(path,json={"confirmed":True});self.assertEqual(response.status_code,200,response.text)
        data=response.json();self.assertEqual(data["campaignId"],cid);self.assertEqual(data["goal"],50);self.assertEqual(len(data["tasks"]),len(old["actions"]));self.assertEqual(data["placements"][0]["code"],code)
        self.assertEqual(data["summary"]["clicks"],1);self.assertEqual(data["summary"]["signups"],1)
        self.assertEqual(self.a.get("/api/plans").json(),[])
        self.assertEqual(self.b.get("/r/"+code,headers={"user-agent":"Mozilla/5.0","sec-fetch-mode":"navigate"},follow_redirects=False).headers["location"],"/register?code="+code)
        self.assertEqual(self.a.post(path,json={"confirmed":True}).json()["version"],data["version"])
        self.assertEqual(self.save(data)["placements"][0]["code"],code)
        with sqlite3.connect(self.db) as c:self.assertEqual(c.execute("SELECT COUNT(*) FROM atlas_legacy_backups WHERE campaign=?",(cid,)).fetchone()[0],1)
    def test_real_utm_migration_versions(self):
        real=TestClient(mvp.app);real.post("/api/login",json={"password":"test-only"})
        p=sample();p["registrationUrl"]="https://example.org/app?a=1&a=2&name=%D0%90&utm_source=old#end"
        preview=real.post("/api/campaigns/preview",json=p).json()
        self.assertEqual(preview["warnings"],["utm_source"])
        self.assertEqual(real.post("/api/campaigns",json=p).status_code,400)
        p["confirmUtm"]=True;p=self.save(p,real);cid=p["campaignId"];first=p["placements"][0]
        dest=self.b.get("/r/"+first["code"],follow_redirects=False).headers["location"]
        u=urlsplit(dest);q=parse_qsl(u.query)
        self.assertEqual([v for k,v in q if k=="a"],["1","2"]);self.assertEqual([v for k,v in q if k=="utm_source"],["telegram"]);self.assertEqual(u.fragment,"end");self.assertEqual(dict(q)["name"],"А")
        self.assertNotEqual(dict(parse_qsl(urlsplit(p["placements"][1]["target"]).query))["utm_content"],dict(q)["utm_content"])
        self.assertIsNone(real.get(f"/api/campaigns/{cid}/results").json()["signups"])
        self.assertEqual(self.b.post("/api/register",json={"code":first["code"],"submissionId":"x"}).status_code,404)
        self.assertEqual(real.post("/api/links",json={"campaignId":cid,"placementId":"post0","registrationUrl":"https://other.invalid"}).status_code,400)
        p["placements"][0]["status"]="sent";p=self.save(p,real)
        p["registrationUrl"]="https://example.org/new?x=3";p=self.save(p,real)
        self.assertNotEqual(p["placements"][0]["code"],first["code"])
        self.assertEqual(p["placements"][0]["status"],"draft")
        self.assertTrue(p["placements"][0]["history"])
        self.assertEqual(self.b.get("/r/"+first["code"],follow_redirects=False).headers["location"],dest)
        self.assertEqual(real.get(f"/api/campaigns/{cid}/results").json()["rows"][0]["linkVersions"],2)
        p["registrationUrl"]="https://example.org/signed?signature=abc";self.assertEqual(real.post("/api/campaigns",json=p).status_code,400)
        p["registrationUrl"]="https://localhost/a";self.assertEqual(real.post("/api/campaigns",json=p).status_code,400)
    def test_migration_previous_database(self):
        # Drop only the new empty tables on this disposable DB, simulating prior schema.
        with sqlite3.connect(self.db) as c:
            c.execute("DROP TABLE atlas_placement_links");c.execute("DROP TABLE atlas_workflow_drafts")
            c.execute("INSERT INTO atlas_links VALUES ('legacy','old','channel','demo')")
            c.execute("INSERT INTO atlas_clicks VALUES ('click1','legacy','2026-12-24')")
            c.execute("INSERT INTO atlas_registrations VALUES ('old','signup','legacy','2026-12-24')")
        for _ in range(2):self.assertEqual(self.a.get("/api/health").status_code,200)
        self.assertEqual(self.b.get("/r/legacy",follow_redirects=False).status_code,302)
        with sqlite3.connect(self.db) as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM atlas_links WHERE code='legacy'").fetchone()[0],1)
            self.assertEqual(c.execute("SELECT COUNT(*) FROM atlas_registrations WHERE campaign='old'").fetchone()[0],1)
    def test_archive_individual_campaign_and_legacy_event(self):
        p=self.save(sample());cid=p["campaignId"];code=p["placements"][0]["code"]
        q=self.save(sample());other=q["campaignId"]
        out=self.a.post("/api/archive",json={"campaignId":cid,"archived":True})
        self.assertEqual(out.status_code,200,out.text)
        self.assertEqual([x["campaignId"] for x in self.a.get("/api/campaigns").json()],[other])
        self.assertEqual(self.a.get("/api/archives").json()[0]["campaignId"],cid)
        self.assertEqual(self.b.get("/api/archives").json(),[])
        self.assertEqual(self.b.post("/api/archive",json={"campaignId":cid,"archived":False}).status_code,404)
        self.assertEqual(self.b.get("/r/"+code,follow_redirects=False).status_code,302)
        self.assertEqual(self.a.get("/api/campaigns/"+cid).status_code,200)
        self.assertEqual(self.a.post("/api/archive",json={"campaignId":cid,"archived":False}).status_code,200)
        self.assertEqual(len(self.a.get("/api/campaigns").json()),2)
        params={"eventType":"Семинар","title":"МИРЭА ПИТЧ","topic":"Предпринимательство","audience":"Студенты","city":"Долгопрудный","budget":0,"start":"2027-01-15","end":"2027-01-30","venues":[{"id":"room","name":"МФТИ","cost":0,"availableDates":["2027-01-25"]}],"constraints":{"excludedDates":[]},"goal":"50"}
        rec=self.a.post("/api/plan",json=params).json();legacy=uuid.uuid4().hex
        body=dict(campaignId=legacy,params=params,recommendations=rec,selectedDate=rec["recommendedDates"][0]["date"],selectedChannelIds=[],actions=rec["actions"],links={})
        self.assertEqual(self.a.post("/api/plans",json=body).status_code,200)
        self.assertEqual(self.a.post("/api/archive",json={"campaignId":legacy,"archived":True}).status_code,200)
        self.assertEqual(self.a.get("/api/plans").json(),[])
        self.assertEqual(self.a.get("/api/archives").json()[0]["title"],"МИРЭА ПИТЧ")
        self.assertEqual(self.a.post("/api/archive",json={"campaignId":legacy,"archived":False}).status_code,200)
        self.assertEqual(len(self.a.get("/api/plans").json()),1)
        self.a.post("/api/archive",json={"campaignId":cid,"archived":True})
        self.a.post("/api/reset",json={})
        self.assertEqual(self.a.get("/api/archives").json(),[])
    def test_logout_keeps_owner_campaign(self):
        real=TestClient(mvp.app); real.post("/api/login",json={"password":"test-only"})
        p=self.save({**sample(),"registrationUrl":"https://example.org/reg"},real)
        self.assertEqual(real.post("/api/logout",json={}).status_code,200)
        self.assertEqual(real.get("/api/campaigns").json(),[])
        real.post("/api/login",json={"password":"test-only"})
        self.assertEqual(real.get("/api/campaigns/"+p["campaignId"]).status_code,200)

    def test_date_history_and_ai_modes(self):
        p=self.save(sample());cid=p["campaignId"]
        self.assertEqual(len(w.suggested_dates(p["start"],p["start"])),1)
        self.assertEqual(len(w.suggested_dates(p["start"],p["end"])),2)
        args={"campaignId":cid,"placementId":"post0","public":True}
        for effect in (ValueError("timeout"),{"action":"bogus"},{"action":"deadline"}):
            with patch.object(ai_provider,"query",side_effect=effect if isinstance(effect,Exception) else None,return_value=None if isinstance(effect,Exception) else effect):
                r=self.a.post("/api/materials",json=args)
                self.assertEqual(r.status_code,200,r.text);self.assertEqual(r.json()["mode"],"ai" if effect=={"action":"deadline"} else "rules")
        with patch.object(ai_provider,"query",return_value={"action":"promote"}) as fake:
            out=self.a.post("/api/advice",json={"campaignId":cid,"useAI":True}).json()
            self.assertEqual(out["mode"],"ai");self.assertIn("placements",fake.call_args.args[1])
        with patch.object(ai_provider,"query") as fake:
            self.a.post("/api/materials",json={**args,"text":"contact me: secret@example.org"});fake.assert_not_called()
        p["placements"][0]["status"]="sent";p=self.save(p);p["placements"][0]["text"]="New text";p=self.save(p)
        self.assertTrue(p["placements"][0]["history"]);self.assertEqual(p["placements"][0]["history"][-1]["status"],"sent")
        p["start"]=str(date.fromisoformat(p["start"])+timedelta(days=2));p=self.save(p);self.assertTrue(p["warnings"])
        p["placements"].append(dict(id="past",channelId="ch0",date="2000-01-01",text="",status="draft",proof="",reason=""))
        self.assertEqual(self.a.post("/api/campaigns",json=p).status_code,400)

    def test_channel_sum_and_export(self):
        import csv
        p=sample()
        p.pop("description")
        p["goal"]=100
        p["demoPreviewUrl"]="https://dod.com/reg"
        p["channels"][1]["type"]="vk"
        p["placements"].append(dict(p["placements"][0],id="second"))
        p=self.save(p)
        self.assertEqual(p["goal"],100)
        cid=p["campaignId"]
        base=f"/api/campaigns/{cid}/results"
        for post,n in zip(p["placements"],[2,3,0,2]):
            self.assertTrue(post["illustrativeTarget"].startswith("https://dod.com/reg?"))
            for _ in range(n):
                response=self.b.get("/r/"+post["code"]+"?url=https://example.com",
                    headers={"user-agent":"Mozilla/5.0 Telegram-Android"},follow_redirects=False)
                self.assertEqual(response.headers["location"],"/register?code="+post["code"])
        self.assertEqual(self.a.get(base).json()["clicks"],7)
        advice=self.a.post("/api/advice",json={"campaignId":cid}).json()
        self.assertIn("Office — 4 из 7",advice["message"])
        self.assertIn("различается",advice["message"])
        def export(query):
            data=self.a.get(base+".csv"+query).text
            return list(csv.reader(io.StringIO(data)))[1:]
        self.assertEqual(export("")[0][0],"Office")
        self.assertEqual(sum(int(row[4]) for row in export("?start=2099-01-01")),0)
        self.assertEqual(self.b.get(base+".csv").status_code,404)
        for flag in [True,False]:
            self.a.post("/api/archive",json={"campaignId":cid,"archived":flag})
        self.assertEqual(self.a.get(base).json()["clicks"],7)

    def test_daily_registrations_filtered(self):
        p=self.save(sample())
        code=p["placements"][0]["code"]
        url="/api/campaigns/"+p["campaignId"]+"/results"
        for _ in range(2):
            self.b.post("/api/register",json={"code":code,"submissionId":"same-form"})
        self.assertEqual(self.a.get(url).json()["signupDays"],[{"date":w.moscow_day(),"clicks":1}])
        self.assertEqual(self.a.get(url+"?end=2001-01-01").json()["signupDays"],[])

    def test_shortlist_validated_rank_and_fallback(self):
        events=self.a.get("/api/events").json()
        keys=list(dict.fromkeys(ch.get("url") or ch["name"] for e in events if e["review"]=="false" for ch in e["channels"]))[:2]
        data={"keys":keys,"audience":"Студенты"}
        url="/api/directory/shortlist"
        with patch.object(ai_provider,"rankChannels",side_effect=ValueError("offline")):
            result=self.a.post(url,json=data).json()
            self.assertEqual(result["mode"],"rules")
            self.assertCountEqual(result["keys"],keys)
        with patch.object(ai_provider,"rankChannels",return_value={"order":[1,0]}) as model:
            out=self.a.post(url,json=data).json()
            self.assertEqual(out["mode"],"ai")
            self.assertEqual(out["keys"],list(reversed(result["keys"])))
            self.assertNotIn("https://",str(model.call_args.args[0]))
        self.assertEqual(self.a.post(url,json={**data,"keys":["unknown"]}).status_code,400)
        self.assertEqual(self.a.post(url,json={**data,"audience":"test@example.com"}).status_code,400)
