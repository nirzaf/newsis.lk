"""One local persistent journal shared across short-lived stdio sessions."""

import json
import sqlite3
import time
from contextlib import closing, contextmanager
from datetime import datetime, timezone

from .erp import require

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, at_utc TEXT NOT NULL, actor TEXT NOT NULL, tool TEXT NOT NULL,
  outcome TEXT NOT NULL, request_id TEXT
);
CREATE TRIGGER IF NOT EXISTS no_audit_update BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT,'append only'); END;
CREATE TRIGGER IF NOT EXISTS no_audit_delete BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT,'append only'); END;
CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL, operation TEXT NOT NULL, target TEXT NOT NULL,
  snapshot TEXT NOT NULL, reviewer TEXT NOT NULL, expires INTEGER NOT NULL, state TEXT NOT NULL,
  todo TEXT, todo_version TEXT, result TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS single_active ON requests(operation,target)
WHERE state IN ('creating','pending','executing','uncertain');
"""


def utc(ts):
    return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec="seconds")


class Journal:
    def __init__(self, path):
        self.path = path
        with self.db() as db:
            db.executescript(SCHEMA)

    @contextmanager
    def db(self):
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            with conn:
                yield conn

    def audit(self, actor, tool, outcome, ref=None):
        with self.db() as db:
            db.execute(
                "INSERT INTO events(at_utc,actor,tool,outcome,request_id) VALUES(?,?,?,?,?)",
                (utc(time.time()), actor, tool, outcome, ref),
            )

    def recent(self, limit):
        with self.db() as db:
            return [
                dict(row)
                for row in db.execute("SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,))
            ]

    def begin(self, ref, actor, operation, target, snapshot, reviewer, expires):
        with self.db() as db:
            db.execute(
                "UPDATE requests SET state='expired' WHERE state='pending' AND expires<=?",
                (time.time(),),
            )
            # A draft leaves the Bin unchanged. Replaying the original proposal
            # after a lost response must return the first receipt, even on restart.
            encoded = json.dumps(snapshot, sort_keys=True)
            done = db.execute(
                """SELECT id FROM requests WHERE operation=? AND target=? AND actor=?
                   AND reviewer=? AND snapshot=? AND state='applied' LIMIT 1""",
                (operation, target, actor, reviewer, encoded),
            ).fetchone()
            if done:
                return done["id"]
            try:
                db.execute(
                    """INSERT INTO requests(id,actor,operation,target,snapshot,reviewer,expires,state)
                            VALUES(?,?,?,?,?,?,?,'creating')""",
                    (
                        ref,
                        actor,
                        operation,
                        target,
                        encoded,
                        reviewer,
                        expires,
                    ),
                )
            except sqlite3.IntegrityError:
                row = db.execute(
                    """SELECT * FROM requests WHERE operation=? AND target=?
                                 AND state IN ('creating','pending','executing','uncertain')""",
                    (operation, target),
                ).fetchone()
                require(
                    row
                    and row["actor"] == actor
                    and row["reviewer"] == reviewer
                    and row["snapshot"] == encoded,
                    "open_request_for_target",
                )
                return row["id"]
        return ref

    def load(self, ref, actor, reviewer):
        with self.db() as db:
            row = db.execute(
                "SELECT * FROM requests WHERE id=? AND actor=? AND reviewer=?",
                (ref, actor, reviewer),
            ).fetchone()
        require(row is not None, "unknown_request")
        return dict(row) | {"snapshot": json.loads(row["snapshot"])}

    def move(self, ref, before, after, *, todo=None, version=None, result=None):
        # Commit the claim before any external mutation. Never repeat an in-flight call.
        with self.db() as db:
            changed = db.execute(
                """UPDATE requests SET state=?,todo=coalesce(?,todo),
                                todo_version=coalesce(?,todo_version),result=?
                                WHERE id=? AND state=? AND (?!='executing' OR expires>?)""",
                (after, todo, version, result, ref, before, after, time.time()),
            )
            require(changed.rowcount == 1, "request_changed_check_status")
