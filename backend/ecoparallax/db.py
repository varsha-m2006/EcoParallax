"""SQLite persistence (standard library only).

Records are stored as JSON documents keyed by id, plus a monotonically increasing `seq`
on observations so clients can fetch only what is new. Swap for PostgreSQL/PostGIS when
the data grows beyond a single site.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time

SCHEMA = """
CREATE TABLE IF NOT EXISTS observations (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS layouts  (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS traps    (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS species_extra (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS alert_acks (id TEXT PRIMARY KEY, acked_by TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS users    (email TEXT PRIMARY KEY, name TEXT, role TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, email TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS audit    (at INTEGER, email TEXT, action TEXT, target TEXT, detail TEXT);
"""


class Database:
    def __init__(self, path: str = "ecoparallax.db"):
        self.path = path
        self.lock = threading.Lock()
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.executescript(SCHEMA)
        self.conn.commit()

    def _exec(self, sql: str, args=(), many=False):
        with self.lock:
            cur = self.conn.executemany(sql, args) if many else self.conn.execute(sql, args)
            self.conn.commit()
            return cur

    def _all(self, sql: str, args=()):
        with self.lock:
            return self.conn.execute(sql, args).fetchall()

    # ---- observations ----
    def count_obs(self) -> int:
        return self._all("SELECT COUNT(*) FROM observations")[0][0]

    def insert_obs(self, rows: list[dict]) -> list[int]:
        """Insert or replace observations; returns their seq numbers."""
        out = []
        with self.lock:
            for d in rows:
                cur = self.conn.execute("INSERT INTO observations (id, data) VALUES (?, ?) "
                                        "ON CONFLICT(id) DO UPDATE SET data = excluded.data", (d["id"], json.dumps(d)))
                seq = cur.lastrowid or self.conn.execute("SELECT seq FROM observations WHERE id = ?", (d["id"],)).fetchone()[0]
                out.append(seq)
            self.conn.commit()
        return out

    def update_obs(self, d: dict) -> None:
        self._exec("UPDATE observations SET data = ? WHERE id = ?", (json.dumps(d), d["id"]))

    def load_obs(self) -> list[tuple[int, dict]]:
        return [(seq, json.loads(data)) for seq, data in self._all("SELECT seq, data FROM observations ORDER BY seq")]

    # ---- generic documents ----
    def put(self, table: str, key: str, doc: dict) -> None:
        assert table in ("layouts", "traps", "species_extra")
        self._exec(f"INSERT INTO {table} (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data",
                   (key, json.dumps(doc)))

    def delete(self, table: str, key: str) -> None:
        assert table in ("layouts", "traps", "species_extra")
        self._exec(f"DELETE FROM {table} WHERE id = ?", (key,))

    def all_docs(self, table: str) -> list[dict]:
        assert table in ("layouts", "traps", "species_extra")
        return [json.loads(d) for (d,) in self._all(f"SELECT data FROM {table}")]

    # ---- alerts ----
    def ack(self, alert_id: str, email: str) -> None:
        self._exec("INSERT OR REPLACE INTO alert_acks (id, acked_by, at) VALUES (?, ?, ?)", (alert_id, email, int(time.time() * 1000)))

    def acked(self) -> set[str]:
        return {r[0] for r in self._all("SELECT id FROM alert_acks")}

    # ---- users & sessions ----
    def upsert_user(self, email, name, role, salt, hash_) -> None:
        self._exec("INSERT OR REPLACE INTO users (email, name, role, salt, hash) VALUES (?, ?, ?, ?, ?)", (email, name, role, salt, hash_))

    def user(self, email: str):
        r = self._all("SELECT email, name, role, salt, hash FROM users WHERE email = ?", (email.lower(),))
        return dict(zip(("email", "name", "role", "salt", "hash"), r[0])) if r else None

    def add_session(self, token: str, email: str) -> None:
        self._exec("INSERT INTO sessions (token, email, created) VALUES (?, ?, ?)", (token, email, int(time.time())))

    def session_user(self, token: str, max_age_s: int):
        r = self._all("SELECT email, created FROM sessions WHERE token = ?", (token,))
        if not r or time.time() - r[0][1] > max_age_s:
            return None
        return self.user(r[0][0])

    def drop_session(self, token: str) -> None:
        self._exec("DELETE FROM sessions WHERE token = ?", (token,))

    # ---- settings ----
    def get_meta(self, key: str, default=None):
        r = self._all("SELECT value FROM meta WHERE key = ?", (key,))
        return r[0][0] if r else default

    def set_meta(self, key: str, value: str) -> None:
        self._exec("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", (key, value))

    # ---- audit trail ----
    def audit(self, email: str, action: str, target: str = "", detail: str = "") -> None:
        self._exec("INSERT INTO audit (at, email, action, target, detail) VALUES (?, ?, ?, ?, ?)",
                   (int(time.time() * 1000), email, action, target, detail))

    def audit_log(self, limit: int = 200) -> list[dict]:
        rows = self._all("SELECT at, email, action, target, detail FROM audit ORDER BY at DESC LIMIT ?", (limit,))
        return [dict(zip(("at", "email", "action", "target", "detail"), r)) for r in rows]
