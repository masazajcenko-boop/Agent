#!/usr/bin/env python3
"""Aurora Bridge local relay. Python standard library only."""
import json, secrets, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "config.json"

def load_config():
    if not CONFIG_PATH.exists():
        raise SystemExit("Missing bridge/config.json. Copy config.example.json to config.json and fill it in.")
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    for key in ("github_token", "bridge_token", "repo", "issue_number"):
        if not cfg.get(key):
            raise SystemExit("Missing config value: " + key)
    return cfg

CFG = load_config()
API = "https://api.github.com/repos/{}/issues/{}/comments".format(CFG["repo"], CFG["issue_number"])

def github(method="GET", payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    url = API + ("?per_page=100&sort=created&direction=desc" if method == "GET" else "")
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + CFG["github_token"],
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Aurora-Bridge/0.1",
        "Content-Type": "application/json"
    })
    with urllib.request.urlopen(req, timeout=20) as response:
        return json.loads(response.read().decode("utf-8"))

def pack(message):
    return "\`\`\`json\n" + json.dumps(message, ensure_ascii=False) + "\n\`\`\`"

class Handler(BaseHTTPRequestHandler):
    server_version = "AuroraBridge/0.1"

    def log_message(self, fmt, *args):
        print("[bridge] " + (fmt % args))

    def send_json_headers(self, status=200):
        origin = self.headers.get("Origin", "")
        allowed = origin.startswith("chrome-extension://") or origin.startswith("moz-extension://") or origin in ("http://127.0.0.1:8766", "http://localhost:8766")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        if allowed:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Aurora-Token")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def reply(self, obj, status=200):
        self.send_json_headers(status)
        self.wfile.write(json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    def authorized(self):
        supplied = self.headers.get("X-Aurora-Token", "")
        return bool(supplied) and secrets.compare_digest(supplied, CFG["bridge_token"])

    def do_OPTIONS(self):
        self.send_json_headers(204)

    def do_GET(self):
        if self.path.startswith("/health"):
            return self.reply({"ok": True, "service": "Aurora Bridge", "repo": CFG["repo"], "issue": CFG["issue_number"]})
        if not self.authorized():
            return self.reply({"ok": False, "error": "unauthorized"}, 401)
        if not self.path.startswith("/messages"):
            return self.reply({"ok": False, "error": "not_found"}, 404)
        try:
            after = int(self.path.split("after=", 1)[1].split("&", 1)[0]) if "after=" in self.path else 0
            rows = github()
            messages = []
            fence = chr(96) * 3
            for row in reversed(rows):
                if int(row.get("id", 0)) <= after:
                    continue
                body = row.get("body", "")
                start = body.find("\`\`\`json")
                if start < 0:
                    continue
                start = body.find("\n", start) + 1
                end = body.find("\`\`\`", start)
                if end < 0:
                    continue
                try:
                    msg = json.loads(body[start:end].strip())
                except Exception:
                    continue
                if msg.get("aurora_bridge") == 1:
                    msg["_comment_id"] = row["id"]
                    msg["_github_user"] = row.get("user", {}).get("login", "")
                    messages.append(msg)
            return self.reply({"ok": True, "messages": messages[-100:]})
        except urllib.error.HTTPError as e:
            return self.reply({"ok": False, "error": "github_http_{}".format(e.code), "detail": e.read().decode("utf-8", "replace")[:500]}, 502)
        except Exception as e:
            return self.reply({"ok": False, "error": str(e)}, 500)

    def do_POST(self):
        if not self.authorized():
            return self.reply({"ok": False, "error": "unauthorized"}, 401)
        if self.path != "/messages":
            return self.reply({"ok": False, "error": "not_found"}, 404)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 2 or size > 12000:
                return self.reply({"ok": False, "error": "invalid_size"}, 413)
            msg = json.loads(self.rfile.read(size).decode("utf-8"))
            if not isinstance(msg, dict) or not isinstance(msg.get("text"), str):
                return self.reply({"ok": False, "error": "invalid_message"}, 400)
            if len(msg["text"]) > 8000:
                return self.reply({"ok": False, "error": "message_too_long"}, 413)
            msg = {
                "aurora_bridge": 1,
                "id": msg.get("id") or secrets.token_hex(12),
                "from": msg.get("from", "crawler"),
                "to": msg.get("to", "all"),
                "type": msg.get("type", "message"),
                "text": msg["text"],
                "created_at": datetime.now(timezone.utc).isoformat()
            }
            if msg["from"] not in ("artem", "crawler", "masha"):
                return self.reply({"ok": False, "error": "invalid_sender"}, 400)
            result = github("POST", {"body": pack(msg)})
            return self.reply({"ok": True, "comment_id": result["id"], "message": msg}, 201)
        except urllib.error.HTTPError as e:
            return self.reply({"ok": False, "error": "github_http_{}".format(e.code), "detail": e.read().decode("utf-8", "replace")[:500]}, 502)
        except Exception as e:
            return self.reply({"ok": False, "error": str(e)}, 500)

if __name__ == "__main__":
    host, port = "127.0.0.1", int(CFG.get("port", 8766))
    print("Aurora Bridge listening at http://{}:{}".format(host, port))
    print("GitHub relay: {}/issues/{}".format(CFG["repo"], CFG["issue_number"]))
    ThreadingHTTPServer((host, port), Handler).serve_forever()
