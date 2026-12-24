"""Standalone draft API. Local demo only; no personal data."""

import json
import mimetypes
import os
import pathlib
import re
import secrets
import sqlite3
from collections import deque
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock
from time import monotonic
from urllib.parse import parse_qs, unquote, urlsplit

import plans
from importer import valid_url
from planner import plan
from venues import label

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIST = ROOT.parent / "frontend" / "dist"
DB = pathlib.Path(os.getenv("ATLAS_DB", ROOT / "data" / "analytics.sqlite3"))
EVENTS = pathlib.Path(os.getenv("ATLAS_EVENTS", ROOT / "data" / "events.json"))


def connect():
    DB.parent.mkdir(exist_ok=True)
    db = sqlite3.connect(DB)
    db.executescript("""CREATE TABLE IF NOT EXISTS plans(campaign TEXT PRIMARY KEY,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS links(code TEXT PRIMARY KEY, campaign TEXT NOT NULL, position TEXT NOT NULL, clicks INTEGER NOT NULL DEFAULT 0, UNIQUE(campaign,position));
    CREATE TABLE IF NOT EXISTS external(code TEXT PRIMARY KEY, target TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS submissions(code TEXT NOT NULL, submission TEXT NOT NULL, UNIQUE(code,submission));""")
    return db


def permitted(target):
    return (
        isinstance(target, str)
        and target.startswith("https://")
        and target.isascii()
        and valid_url(target)
        and target == os.getenv("ATLAS_REGISTRATION_URL")
    )


def make_link(db, campaign, position, target="demo"):
    if target != "demo" and not permitted(target):
        raise ValueError("registration URL not allowed")
    if not all(isinstance(x, str) and 0 < len(x) <= 200 for x in (campaign, position)):
        raise ValueError("invalid identifiers")
    label(campaign)
    label(position)
    code = secrets.token_urlsafe(12)
    db.execute(
        "INSERT OR IGNORE INTO links(code,campaign,position) VALUES (?,?,?)",
        (code, campaign, position),
    )
    actual, destination = db.execute(
        "SELECT l.code,e.target FROM links l LEFT JOIN external e ON l.code=e.code WHERE campaign=? AND position=?",
        (campaign, position),
    ).fetchone()
    if actual == code and target != "demo":
        db.execute("INSERT INTO external VALUES (?,?)", (code, target))
    elif target != (destination or "demo"):
        raise ValueError("position already bound to another destination")
    return actual


def register(db, code, submission):
    if db.execute("SELECT 1 FROM external WHERE code=?", (code,)).fetchone():
        raise ValueError("external signup unknown")
    label(submission)
    if not isinstance(submission, str) or not 0 < len(submission) <= 200:
        raise ValueError("invalid submissionId")
    if not db.execute("SELECT 1 FROM links WHERE code=?", (code,)).fetchone():
        raise KeyError("unknown code")
    db.execute("INSERT OR IGNORE INTO submissions VALUES (?,?)", (code, submission))


def stats(db, campaign):
    rows = db.execute(
        "SELECT position,clicks,CASE WHEN e.code IS NULL THEN (SELECT COUNT(*) FROM submissions s WHERE s.code=l.code) END FROM links l LEFT JOIN external e ON l.code=e.code WHERE campaign=? ORDER BY position",
        (campaign,),
    )
    return [{"positionId": p, "clicks": c, "signups": s} for p, c, s in rows]


class Handler(BaseHTTPRequestHandler):
    requests = deque()
    lock = Lock()

    def limited(self):
        with self.lock:
            now = monotonic()
            while self.requests and now - self.requests[0] >= 60:
                self.requests.popleft()
            if len(self.requests) >= 300:
                self.respond(429, {"error": "request limit exceeded"})
                return True
            self.requests.append(now)
            return False

    def log_message(self, *args):
        pass

    def do_HEAD(self):
        self.send_response(405)
        self.end_headers()

    def respond(self, status, payload):
        data = json.dumps(payload, ensure_ascii=True, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.limited():
            return
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if not 0 < n <= 1000000:
                raise ValueError("invalid content length")
            if (
                not self.headers.get("Content-Type", "").lower().split(";")[0].strip()
                == "application/json"
            ):
                raise ValueError("JSON required")
            body = json.loads(self.rfile.read(n))
            json.dumps(body, ensure_ascii=False, allow_nan=False).encode()
            path = urlsplit(self.path).path
            if not isinstance(body, dict):
                raise ValueError("object required")
            if path == "/api/plan":
                events = json.loads(EVENTS.read_text()) if EVENTS.exists() else []
                self.respond(200, plan(body, events))
            elif path == "/api/plans":
                with closing(connect()) as db, db:
                    plans.save(db, body)
                self.respond(200, {"ok": True})
            elif path == "/api/links":
                with closing(connect()) as db, db:
                    code = make_link(
                        db,
                        body["campaignId"],
                        body["positionId"],
                        body["registrationUrl"],
                    )
                self.respond(
                    200,
                    {
                        "code": code,
                        "url": os.getenv(
                            "BASE_URL", f"http://127.0.0.1:{self.server.server_port}"
                        ).rstrip("/")
                        + "/r/"
                        + code,
                    },
                )
            elif path == "/api/register":
                with closing(connect()) as db, db:
                    register(db, body["code"], body["submissionId"])
                self.respond(200, {"ok": True})
            else:
                self.respond(404, {"error": "unknown endpoint"})
        except (sqlite3.Error, OSError):
            self.respond(500, {"error": "local storage unavailable"})
        except (
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            RecursionError,
            OverflowError,
        ) as e:
            self.respond(400, {"error": str(e)})

    def serve_file(self, filename):
        if not filename.is_file():
            return self.respond(404, {"error": "Build frontend first"})
        data = filename.read_bytes()
        self.send_response(200)
        self.send_header(
            "Content-Type",
            mimetypes.guess_type(str(filename))[0] or "application/octet-stream",
        )
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.limited():
            return
        try:
            self.route()
        except (sqlite3.Error, OSError, ValueError):
            self.respond(500, {"error": "local storage unavailable"})

    def route(self):
        path = urlsplit(self.path)
        if path.path == "/api/health":
            with closing(connect()) as db:
                db.execute("SELECT 1 FROM plans LIMIT 1")
            self.respond(
                200,
                {
                    "ok": True,
                    "version": "0.2",
                    "modelConfigured": bool(os.getenv("ATLAS_MODEL")),
                },
            )
        elif path.path == "/api/plans" or path.path.startswith("/api/plans/"):
            key = (
                None
                if path.path == "/api/plans"
                else unquote(path.path[len("/api/plans/") :])
            )
            with closing(connect()) as db:
                result = plans.load(db, key)
            if result is None:
                return self.respond(404, {"error": "unknown campaign"})
            self.respond(200, result)
        elif path.path in ("/", "/register", "/index.html"):
            self.serve_file(DIST / "index.html")
        elif re.fullmatch(r"/assets/[A-Za-z0-9_-][A-Za-z0-9_.-]*", path.path):
            self.serve_file(DIST / path.path[1:])
        elif path.path == "/api/stats":
            with closing(connect()) as db, db:
                result = stats(db, parse_qs(path.query).get("campaignId", [""])[0])
            self.respond(200, result)
        elif path.path.startswith("/r/"):
            code = path.path[3:]
            if not re.fullmatch(r"[A-Za-z0-9_-]+", code):
                self.respond(404, {"error": "unknown code"})
                return
            with closing(connect()) as db, db:
                if not db.execute(
                    "SELECT 1 FROM links WHERE code=?", (code,)
                ).fetchone():
                    self.respond(404, {"error": "unknown code"})
                    return
                external = db.execute(
                    "SELECT target FROM external WHERE code=?", (code,)
                ).fetchone()
                if external and not permitted(external[0]):
                    return self.respond(
                        410, {"error": "external registration disabled"}
                    )
                target = external[0] if external else "/register?code=" + code
                user_agent = self.headers.get("User-Agent", "").lower()
                purpose = (
                    self.headers.get("Purpose", "")
                    + " "
                    + self.headers.get("Sec-Purpose", "")
                ).lower()
                purpose += self.headers.get("X-Purpose", "").lower()
                if (
                    user_agent
                    and self.headers.get("Sec-Fetch-Mode", "navigate") == "navigate"
                    and not any(
                        x in user_agent
                        for x in (
                            "bot",
                            "preview",
                            "crawler",
                            "spider",
                            "slack",
                            "telegram",
                            "whatsapp",
                            "facebookexternalhit",
                            "curl",
                            "wget",
                            "python",
                            "headless",
                            "httpclient",
                            "monitor",
                        )
                    )
                    and not purpose.strip()
                ):
                    db.execute("UPDATE links SET clicks=clicks+1 WHERE code=?", (code,))
            self.send_response(302)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Location", target)
            self.end_headers()
        elif path.path.startswith("/register/"):
            # No personal data; draft endpoint, frontend must render a registration form.
            code = path.path[len("/register/") :]
            with closing(connect()) as db, db:
                found = db.execute(
                    "SELECT 1 FROM links WHERE code=?", (code,)
                ).fetchone()
            self.respond(
                200 if found else 404,
                {"code": code, "testOnly": True}
                if found
                else {"error": "unknown code"},
            )
        else:
            self.respond(404, {"error": "unknown endpoint"})


if __name__ == "__main__":
    ThreadingHTTPServer(
        ("127.0.0.1", int(os.getenv("ATLAS_PORT", "8000"))), Handler
    ).serve_forever()
