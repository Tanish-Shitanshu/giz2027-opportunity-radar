"""SQLite persistence for review status, status history and operation runs."""

from __future__ import annotations

import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from opportunity_radar.settings import DATA_DIR

DB_PATH = DATA_DIR / "radar.db"
STATUSES = ("new", "reviewed", "discarded")
SCHEMA = """
CREATE TABLE IF NOT EXISTS status (
    record_id TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('new', 'reviewed', 'discarded')),
    updated_at TEXT NOT NULL,
    reviewer TEXT
);
CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id TEXT NOT NULL,
    from_status TEXT NOT NULL,
    to_status TEXT NOT NULL,
    reviewer TEXT,
    note TEXT,
    at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    at TEXT NOT NULL,
    summary TEXT NOT NULL
);
"""


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class Store:
    def __init__(self, path: Path = DB_PATH) -> None:
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript(SCHEMA)

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        try:
            yield db
            db.commit()
        finally:
            db.close()

    def statuses(self) -> dict[str, str]:
        with self.connect() as db:
            return {r["record_id"]: r["status"] for r in db.execute("SELECT record_id, status FROM status")}

    def status_of(self, record_id: str) -> str:
        with self.connect() as db:
            row = db.execute("SELECT status FROM status WHERE record_id = ?", (record_id,)).fetchone()
            return row["status"] if row else "new"

    def history(self, record_id: str | None = None) -> list[dict[str, Any]]:
        sql = "SELECT record_id, from_status, to_status, reviewer, note, at FROM history"
        args: tuple = ()
        if record_id:
            sql += " WHERE record_id = ?"
            args = (record_id,)
        with self.connect() as db:
            return [dict(r) for r in db.execute(sql + " ORDER BY id DESC", args)]

    def set_status(
        self, record_id: str, status: str, reviewer: str | None, note: str | None = None
    ) -> dict[str, Any]:
        if status not in STATUSES:
            raise ValueError(f"invalid status {status!r}; allowed: {', '.join(STATUSES)}")
        previous = self.status_of(record_id)
        at = now_iso()
        with self.connect() as db:
            db.execute(
                "INSERT INTO status (record_id, status, updated_at, reviewer) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(record_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at, "
                "reviewer = excluded.reviewer",
                (record_id, status, at, reviewer),
            )
            db.execute(
                "INSERT INTO history (record_id, from_status, to_status, reviewer, note, at) VALUES (?, ?, ?, ?, ?, ?)",
                (record_id, previous, status, reviewer, note, at),
            )
        return {"record_id": record_id, "from": previous, "status": status, "reviewer": reviewer, "at": at}

    def reset(self) -> int:
        with self.connect() as db:
            n = db.execute("SELECT COUNT(*) FROM status").fetchone()[0]
            db.execute("DELETE FROM status")
            db.execute("DELETE FROM history")
        return n

    def add_run(self, kind: str, summary: dict[str, Any]) -> None:
        with self.connect() as db:
            db.execute(
                "INSERT INTO runs (kind, at, summary) VALUES (?, ?, ?)",
                (kind, now_iso(), json.dumps(summary)),
            )

    def runs(self, limit: int = 20) -> list[dict[str, Any]]:
        with self.connect() as db:
            rows = db.execute("SELECT kind, at, summary FROM runs ORDER BY id DESC LIMIT ?", (limit,))
            return [{"kind": r["kind"], "at": r["at"], "summary": json.loads(r["summary"])} for r in rows]
