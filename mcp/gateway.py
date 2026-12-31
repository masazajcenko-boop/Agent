from __future__ import annotations

import hmac
import json
import os
import secrets
import sqlite3
import time
from pathlib import Path
from typing import Any

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = Path(os.environ.get("AURORA_GATEWAY_DB", str(DATA_DIR / "aurora_gateway.sqlite3")))
TOKEN_PATH = Path(os.environ.get("AURORA_BRIDGE_TOKEN_FILE", str(DATA_DIR / "bridge-token.txt")))
MAX_TASK_BYTES = 12_000
LEASE_SECONDS = 90


def _ensure_storage() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not TOKEN_PATH.exists():
        TOKEN_PATH.parent.mkdir(parents=True, exist_ok=True)
        TOKEN_PATH.write_text(secrets.token_urlsafe(32), encoding="utf-8")
    token = TOKEN_PATH.read_text(encoding="utf-8").strip()
    if len(token) < 32:
        raise RuntimeError("Aurora Bridge token is missing or too short.")
    with sqlite3.connect(DB_PATH) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("""
            CREATE TABLE IF NOT EXISTS tasks (
                task_id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'queued',
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL,
                lease_until REAL,
                attempts INTEGER NOT NULL DEFAULT 0,
                result_json TEXT,
                error TEXT
            )
        """)
        db.execute("CREATE INDEX IF NOT EXISTS idx_tasks_status_created ON tasks(status, created_at)")
        db.commit()


def _token() -> str:
    _ensure_storage()
    return TOKEN_PATH.read_text(encoding="utf-8").strip()


def _authorized(request: Request) -> bool:
    header = request.headers.get("authorization", "")
    supplied = header[7:].strip() if header.lower().startswith("bearer ") else ""
    expected = _token()
    return bool(supplied) and hmac.compare_digest(supplied, expected)


def _json_error(message: str, status: int = 400) -> JSONResponse:
    return JSONResponse({"ok": False, "error": message}, status_code=status)


async def health(request: Request) -> JSONResponse:
    if not _authorized(request):
        return _json_error("UNAUTHORIZED", 401)
    with sqlite3.connect(DB_PATH) as db:
        queued = db.execute("SELECT COUNT(*) FROM tasks WHERE status='queued'").fetchone()[0]
        leased = db.execute("SELECT COUNT(*) FROM tasks WHERE status='leased'").fetchone()[0]
    return JSONResponse({"ok": True, "service": "Aurora Gateway", "queued": queued, "leased": leased})


async def submit_task(request: Request) -> JSONResponse:
    if not _authorized(request):
        return _json_error("UNAUTHORIZED", 401)
    raw = await request.body()
    if len(raw) > MAX_TASK_BYTES:
        return _json_error("TASK_TOO_LARGE", 413)
    try:
        task = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError):
        return _json_error("INVALID_JSON")
    if not isinstance(task, dict) or task.get("schema") != "aurora.task.v1":
        return _json_error("INVALID_TASK_ENVELOPE")
    task_id = task.get("task_id")
    action = task.get("action")
    payload = task.get("payload")
    if not isinstance(task_id, str) or not 8 <= len(task_id) <= 128:
        return _json_error("INVALID_TASK_ID")
    if not isinstance(action, str) or not action.strip() or len(action) > 120:
        return _json_error("INVALID_ACTION")
    if not isinstance(payload, dict):
        return _json_error("INVALID_PAYLOAD")
    if not isinstance(task.get("requires_confirmation"), bool):
        return _json_error("CONFIRMATION_FLAG_REQUIRED")
    now = time.time()
    safe_task = {
        "schema": "aurora.task.v1",
        "task_id": task_id,
        "action": action.strip(),
        "payload": payload,
        "requires_confirmation": task["requires_confirmation"],
    }
    encoded = json.dumps(safe_task, ensure_ascii=False, separators=(",", ":"))
    with sqlite3.connect(DB_PATH) as db:
        cur = db.execute(
            "INSERT OR IGNORE INTO tasks(task_id,payload_json,status,created_at,updated_at) VALUES(?,?, 'queued', ?, ?)",
            (task_id, encoded, now, now),
        )
        db.commit()
        inserted = cur.rowcount == 1
    return JSONResponse({"ok": True, "accepted": True, "duplicate": not inserted, "task_id": task_id})


async def claim_task(request: Request) -> JSONResponse:
    if not _authorized(request):
        return _json_error("UNAUTHORIZED", 401)
    now = time.time()
    with sqlite3.connect(DB_PATH, timeout=5) as db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN IMMEDIATE")
        db.execute(
            "UPDATE tasks SET status='queued', lease_until=NULL, updated_at=? WHERE status='leased' AND lease_until < ?",
            (now, now),
        )
        row = db.execute(
            "SELECT task_id,payload_json,attempts FROM tasks WHERE status='queued' ORDER BY created_at LIMIT 1"
        ).fetchone()
        if row is None:
            db.commit()
            return JSONResponse({"ok": True, "task": None})
        db.execute(
            "UPDATE tasks SET status='leased', lease_until=?, attempts=attempts+1, updated_at=? WHERE task_id=?",
            (now + LEASE_SECONDS, now, row["task_id"]),
        )
        db.commit()
    return JSONResponse({
        "ok": True,
        "lease_seconds": LEASE_SECONDS,
        "task": json.loads(row["payload_json"]),
    })


async def task_result(request: Request) -> JSONResponse:
    if not _authorized(request):
        return _json_error("UNAUTHORIZED", 401)
    task_id = request.path_params["task_id"]
    raw = await request.body()
    if len(raw) > MAX_TASK_BYTES:
        return _json_error("RESULT_TOO_LARGE", 413)
    try:
        body: Any = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError):
        return _json_error("INVALID_JSON")
    if not isinstance(body, dict) or body.get("status") not in {"done", "error", "cancelled"}:
        return _json_error("INVALID_RESULT")
    result_json = json.dumps(body.get("result", {}), ensure_ascii=False)[:MAX_TASK_BYTES]
    now = time.time()
    with sqlite3.connect(DB_PATH) as db:
        cur = db.execute(
            "UPDATE tasks SET status=?, result_json=?, error=?, lease_until=NULL, updated_at=? WHERE task_id=?",
            (body["status"], result_json, str(body.get("error", ""))[:1000], now, task_id),
        )
        db.commit()
    if cur.rowcount == 0:
        return _json_error("TASK_NOT_FOUND", 404)
    return JSONResponse({"ok": True, "task_id": task_id, "status": body["status"]})


async def heartbeat(request: Request) -> JSONResponse:
    if not _authorized(request):
        return _json_error("UNAUTHORIZED", 401)
    task_id = request.path_params["task_id"]
    now = time.time()
    with sqlite3.connect(DB_PATH) as db:
        cur = db.execute(
            "UPDATE tasks SET lease_until=?, updated_at=? WHERE task_id=? AND status='leased'",
            (now + LEASE_SECONDS, now, task_id),
        )
        db.commit()
    if cur.rowcount == 0:
        return _json_error("TASK_NOT_LEASED", 409)
    return JSONResponse({"ok": True, "task_id": task_id, "lease_seconds": LEASE_SECONDS})


async def get_task(request: Request) -> JSONResponse:
    if not _authorized(request):
        return _json_error("UNAUTHORIZED", 401)
    task_id = request.path_params["task_id"]
    with sqlite3.connect(DB_PATH) as db:
        db.row_factory = sqlite3.Row
        row = db.execute(
            "SELECT task_id,status,created_at,updated_at,attempts,result_json,error FROM tasks WHERE task_id=?",
            (task_id,),
        ).fetchone()
    if row is None:
        return _json_error("TASK_NOT_FOUND", 404)
    return JSONResponse({
        "ok": True,
        "task_id": row["task_id"],
        "status": row["status"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "attempts": row["attempts"],
        "result": json.loads(row["result_json"]) if row["result_json"] else None,
        "error": row["error"],
    })


def gateway_routes() -> list[Route]:
    _ensure_storage()
    print(f"[Aurora Gateway] SQLite queue: {DB_PATH}")
    print(f"[Aurora Gateway] Bearer token (store in BOOMERANG extension): {_token()}")
    return [
        Route("/bridge/health", health, methods=["GET"]),
        Route("/bridge/tasks", submit_task, methods=["POST"]),
        Route("/bridge/tasks/claim", claim_task, methods=["GET"]),
        Route("/bridge/tasks/{task_id}/heartbeat", heartbeat, methods=["POST"]),
        Route("/bridge/tasks/{task_id}/result", task_result, methods=["POST"]),
        Route("/bridge/tasks/{task_id}", get_task, methods=["GET"]),
    ]
