"""SQLite persistence (standard library only).

Tables: runs (one simulation), task_records (its per-task timeline) and
comparisons (one multi-seed sweep). Set EDGE_SIM_DB to use another file.
"""
import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_DB = Path(__file__).resolve().parent / "edge_sim.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    params TEXT NOT NULL,
    summary TEXT NOT NULL,
    per_server TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS task_records (
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL,
    server INTEGER NOT NULL,
    size_mi REAL NOT NULL,
    arrival REAL NOT NULL,
    start REAL NOT NULL,
    finish REAL NOT NULL,
    PRIMARY KEY (run_id, task_id)
);
CREATE TABLE IF NOT EXISTS comparisons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    params TEXT NOT NULL,
    run_count INTEGER NOT NULL,
    summary TEXT NOT NULL
);
"""


def db_path():
    return Path(os.environ.get("EDGE_SIM_DB", DEFAULT_DB))


@contextmanager
def connect():
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    with connect() as conn:
        conn.executescript(SCHEMA)


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _run_row(row):
    return {"id": row["id"], "created_at": row["created_at"],
            "params": json.loads(row["params"]), "summary": json.loads(row["summary"])}


# ---- simulation runs -------------------------------------------------------
def save_run(params, summary, per_server, records):
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO runs (created_at, params, summary, per_server) VALUES (?,?,?,?)",
            (_now(), json.dumps(params), json.dumps(summary), json.dumps(per_server)))
        run_id = cur.lastrowid
        conn.executemany(
            "INSERT INTO task_records VALUES (?,?,?,?,?,?,?)",
            [(run_id, r.task_id, r.server, r.size_mi, r.arrival, r.start, r.finish)
             for r in records])
    return run_id


def list_runs(limit=500):
    with connect() as conn:
        rows = conn.execute("SELECT id, created_at, params, summary FROM runs "
                            "ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [_run_row(r) for r in rows]


def get_run(run_id):
    with connect() as conn:
        row = conn.execute("SELECT * FROM runs WHERE id = ?", (run_id,)).fetchone()
    if row is None:
        return None
    run = _run_row(row)
    run["per_server"] = json.loads(row["per_server"])
    return run


def get_tasks(run_id, offset=0, limit=None):
    sql = ("SELECT task_id, server, size_mi, arrival, start, finish FROM task_records "
           "WHERE run_id = ? ORDER BY task_id")
    args = [run_id]
    if limit is not None:
        sql += " LIMIT ? OFFSET ?"
        args += [limit, offset]
    with connect() as conn:
        return [tuple(r) for r in conn.execute(sql, args).fetchall()]


def delete_run(run_id):
    with connect() as conn:
        return conn.execute("DELETE FROM runs WHERE id = ?", (run_id,)).rowcount > 0


# ---- comparisons -----------------------------------------------------------
def save_comparison(params, run_count, summary):
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO comparisons (created_at, params, run_count, summary) VALUES (?,?,?,?)",
            (_now(), json.dumps(params), run_count, json.dumps(summary)))
        return cur.lastrowid


def _comparison_row(row):
    return {"id": row["id"], "created_at": row["created_at"], "run_count": row["run_count"],
            "params": json.loads(row["params"]), "summary": json.loads(row["summary"])}


def list_comparisons(limit=100):
    with connect() as conn:
        rows = conn.execute("SELECT * FROM comparisons ORDER BY id DESC LIMIT ?",
                            (limit,)).fetchall()
    return [_comparison_row(r) for r in rows]


def get_comparison(comp_id):
    with connect() as conn:
        row = conn.execute("SELECT * FROM comparisons WHERE id = ?", (comp_id,)).fetchone()
    return _comparison_row(row) if row else None


def delete_comparison(comp_id):
    with connect() as conn:
        return conn.execute("DELETE FROM comparisons WHERE id = ?", (comp_id,)).rowcount > 0


def counts():
    with connect() as conn:
        runs = conn.execute("SELECT COUNT(*) FROM runs").fetchone()[0]
        comps = conn.execute("SELECT COUNT(*) FROM comparisons").fetchone()[0]
    return {"runs": runs, "comparisons": comps}
