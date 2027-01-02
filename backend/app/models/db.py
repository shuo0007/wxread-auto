import asyncio
import os
import sqlite3
import time
from typing import Any, Awaitable, Callable, TypeVar

import aiosqlite

from ..core.config import settings
from ..core.telemetry import telemetry

T = TypeVar("T")

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL DEFAULT '默认账号',
    avatar TEXT NOT NULL DEFAULT '',
    wr_vid TEXT NOT NULL UNIQUE,
    cookies_json TEXT NOT NULL,
    env_profile_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'valid',
    last_renew_at TEXT DEFAULT '',
    today_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS books_cache (
    book_id TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    author TEXT DEFAULT '',
    cover_url TEXT DEFAULT '',
    book_type INTEGER DEFAULT 0,
    format_str TEXT DEFAULT '',
    soldout INTEGER DEFAULT 0,
    archives_json TEXT DEFAULT '[]',
    reading_time INTEGER DEFAULT 0,
    progress INTEGER DEFAULT 0,
    chapters_json TEXT DEFAULT '[]',
    total_words INTEGER NOT NULL DEFAULT 0,
    chapter_count INTEGER NOT NULL DEFAULT 0,
    current_chapter_uid INTEGER NOT NULL DEFAULT 0,
    current_chapter_idx INTEGER NOT NULL DEFAULT 0,
    current_offset INTEGER NOT NULL DEFAULT 0,
    progress_pct REAL NOT NULL DEFAULT 0.0,
    is_finished INTEGER NOT NULL DEFAULT 0,
    synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS read_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    book_id TEXT NOT NULL,
    book_title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'duration',
    target_minutes INTEGER NOT NULL DEFAULT 30,
    schedule_type TEXT NOT NULL DEFAULT 'daily',
    cron_expr TEXT DEFAULT '0 8 * * *',
    run_at TEXT DEFAULT '',
    time_window_end TEXT DEFAULT '',
    jitter_minutes INTEGER NOT NULL DEFAULT 5,
    current_chapter_uid INTEGER DEFAULT 0,
    current_chapter_idx INTEGER DEFAULT 0,
    current_offset INTEGER DEFAULT 0,
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'idle',
    last_run_at TEXT DEFAULT '',
    last_error TEXT DEFAULT '',
    words_per_hour REAL NOT NULL DEFAULT 4.0,
    target_finish_days INTEGER NOT NULL DEFAULT 0,
    progress_sync_mode TEXT NOT NULL DEFAULT 'cloud_latest',
    on_finish_action TEXT NOT NULL DEFAULT 'mark_stop',
    auto_mark_finish INTEGER NOT NULL DEFAULT 1,
    weight INTEGER NOT NULL DEFAULT 10,
    priority INTEGER NOT NULL DEFAULT 100,
    in_smart_plan INTEGER NOT NULL DEFAULT 0,
    words_read_total INTEGER NOT NULL DEFAULT 0,
    progress_pct REAL NOT NULL DEFAULT 0.0,
    yield_remaining_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS run_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    account_id INTEGER NOT NULL,
    book_id TEXT NOT NULL,
    book_title TEXT DEFAULT '',
    started_at TEXT NOT NULL,
    ended_at TEXT DEFAULT '',
    actual_seconds INTEGER NOT NULL DEFAULT 0,
    rounds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'running',
    error_msg TEXT DEFAULT '',
    start_chapter_idx INTEGER NOT NULL DEFAULT 0,
    end_chapter_idx INTEGER NOT NULL DEFAULT 0,
    end_chapter_title TEXT NOT NULL DEFAULT '',
    start_progress_pct REAL NOT NULL DEFAULT 0.0,
    end_progress_pct REAL NOT NULL DEFAULT 0.0,
    words_advanced INTEGER NOT NULL DEFAULT 0,
    words_per_hour REAL NOT NULL DEFAULT 0.0,
    trigger_source TEXT NOT NULL DEFAULT 'manual'
);

CREATE TABLE IF NOT EXISTS daily_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_date TEXT NOT NULL,
    task_id INTEGER NOT NULL,
    book_id TEXT NOT NULL,
    book_title TEXT NOT NULL,
    slot_label TEXT DEFAULT '',
    planned_start_at TEXT NOT NULL,
    planned_minutes INTEGER NOT NULL,
    planned_words INTEGER NOT NULL DEFAULT 0,
    actual_seconds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    error_msg TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chapter_text_cache (
    book_id TEXT NOT NULL,
    chapter_uid INTEGER NOT NULL,
    content_text TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    cached_at TEXT NOT NULL,
    PRIMARY KEY (book_id, chapter_uid)
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_status ON read_tasks(status);
CREATE INDEX IF NOT EXISTS idx_logs_started_at ON run_logs(started_at);
CREATE INDEX IF NOT EXISTS idx_logs_book_id ON run_logs(book_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_books_account ON books_cache(account_id);
CREATE INDEX IF NOT EXISTS idx_alloc_date ON daily_allocations(plan_date);
CREATE INDEX IF NOT EXISTS idx_chapter_cache_at ON chapter_text_cache(cached_at);
"""

_MIGRATIONS: dict[str, list[tuple[str, str]]] = {
    "accounts": [
        ("avatar", "TEXT NOT NULL DEFAULT ''"),
    ],
    "books_cache": [
        ("total_words", "INTEGER NOT NULL DEFAULT 0"),
        ("chapter_count", "INTEGER NOT NULL DEFAULT 0"),
        ("current_chapter_uid", "INTEGER NOT NULL DEFAULT 0"),
        ("current_chapter_idx", "INTEGER NOT NULL DEFAULT 0"),
        ("current_offset", "INTEGER NOT NULL DEFAULT 0"),
        ("progress_pct", "REAL NOT NULL DEFAULT 0.0"),
        ("is_finished", "INTEGER NOT NULL DEFAULT 0"),
    ],
    "read_tasks": [
        ("words_per_hour", "REAL NOT NULL DEFAULT 4.0"),
        ("target_finish_days", "INTEGER NOT NULL DEFAULT 0"),
        ("progress_sync_mode", "TEXT NOT NULL DEFAULT 'cloud_latest'"),
        ("on_finish_action", "TEXT NOT NULL DEFAULT 'mark_stop'"),
        ("auto_mark_finish", "INTEGER NOT NULL DEFAULT 1"),
        ("weight", "INTEGER NOT NULL DEFAULT 10"),
        ("priority", "INTEGER NOT NULL DEFAULT 100"),
        ("in_smart_plan", "INTEGER NOT NULL DEFAULT 0"),
        ("words_read_total", "INTEGER NOT NULL DEFAULT 0"),
        ("progress_pct", "REAL NOT NULL DEFAULT 0.0"),
        ("yield_remaining_seconds", "INTEGER NOT NULL DEFAULT 0"),
    ],
    "run_logs": [
        ("start_chapter_idx", "INTEGER NOT NULL DEFAULT 0"),
        ("end_chapter_idx", "INTEGER NOT NULL DEFAULT 0"),
        ("end_chapter_title", "TEXT NOT NULL DEFAULT ''"),
        ("start_progress_pct", "REAL NOT NULL DEFAULT 0.0"),
        ("end_progress_pct", "REAL NOT NULL DEFAULT 0.0"),
        ("words_advanced", "INTEGER NOT NULL DEFAULT 0"),
        ("words_per_hour", "REAL NOT NULL DEFAULT 0.0"),
        ("trigger_source", "TEXT NOT NULL DEFAULT 'manual'"),
    ],
}


async def _configure_conn(conn: aiosqlite.Connection) -> aiosqlite.Connection:
    conn.row_factory = aiosqlite.Row
    await conn.execute("PRAGMA journal_mode=WAL;")
    await conn.execute("PRAGMA busy_timeout=5000;")
    await conn.execute("PRAGMA synchronous=NORMAL;")
    await conn.execute("PRAGMA cache_size=-16000;")
    await conn.execute("PRAGMA temp_store=MEMORY;")
    await conn.execute("PRAGMA mmap_size=67108864;")
    return conn


async def _open_conn(path: str) -> aiosqlite.Connection:
    raw = aiosqlite.connect(path)
    # aiosqlite <=0.21 subclasses Thread directly; >=0.22 stores worker on _thread
    if hasattr(raw, "_thread") and raw._thread is not None:
        raw._thread.daemon = True
    elif hasattr(raw, "daemon"):
        raw.daemon = True
    return await _configure_conn(await raw)


class _DbPool:
    """Persistent WAL writer + reader pair bound to one (db_path, event_loop)."""

    def __init__(self, path: str):
        self.path = path
        self.write_lock = asyncio.Lock()
        self.read_lock = asyncio.Lock()
        self._writer: aiosqlite.Connection | None = None
        self._reader: aiosqlite.Connection | None = None

    async def get_writer(self) -> aiosqlite.Connection:
        if self._writer is None:
            self._writer = await _open_conn(self.path)
        return self._writer

    async def get_reader(self) -> aiosqlite.Connection:
        if self._reader is None:
            self._reader = await _open_conn(self.path)
        return self._reader

    async def close(self) -> None:
        for attr in ("_reader", "_writer"):
            conn = getattr(self, attr)
            if conn is not None:
                setattr(self, attr, None)
                try:
                    await conn.close()
                except Exception:
                    pass


_POOLS: dict[tuple[str, int], _DbPool] = {}


def resolve_db_path(db_path: str | None = None) -> str:
    return os.path.abspath(db_path or settings.db_path)


def _get_pool(db_path: str | None = None) -> _DbPool:
    path = resolve_db_path(db_path)
    loop_id = id(asyncio.get_running_loop())
    key = (path, loop_id)
    pool = _POOLS.get(key)
    if pool is None:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        pool = _DbPool(path)
        _POOLS[key] = pool
    return pool


async def get_db(db_path: str | None = None) -> aiosqlite.Connection:
    """Standalone connection helper preserved for direct callers & tests."""
    path = resolve_db_path(db_path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return await _open_conn(path)


async def with_read(fn: Callable[[aiosqlite.Connection], Awaitable[T]], db_path: str | None = None) -> T:
    t0 = time.perf_counter()
    pool = _get_pool(db_path)
    try:
        async with pool.read_lock:
            conn = await pool.get_reader()
            return await fn(conn)
    finally:
        telemetry.record_db((time.perf_counter() - t0) * 1000.0)


async def with_write(fn: Callable[[aiosqlite.Connection], Awaitable[T]], db_path: str | None = None) -> T:
    t0 = time.perf_counter()
    pool = _get_pool(db_path)
    try:
        async with pool.write_lock:
            conn = await pool.get_writer()
            res = await fn(conn)
            await conn.commit()
            return res
    finally:
        telemetry.record_db((time.perf_counter() - t0) * 1000.0)


async def close_db_pools(db_path: str | None = None) -> None:
    loop_id = id(asyncio.get_running_loop())
    target = resolve_db_path(db_path) if db_path else None
    keys = [
        k for k in list(_POOLS.keys())
        if k[1] == loop_id and (target is None or k[0] == target)
    ]
    for k in keys:
        pool = _POOLS.pop(k, None)
        if pool:
            await pool.close()


async def _ensure_columns(conn: aiosqlite.Connection, table: str, cols_spec: list[tuple[str, str]]) -> None:
    cur = await conn.execute(f"PRAGMA table_info({table})")
    existing = {r[1] for r in await cur.fetchall()}
    for name, ddl in cols_spec:
        if name not in existing:
            await conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")


async def init_db(db_path: str | None = None) -> None:
    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.executescript(SCHEMA_SQL)
        for table, specs in _MIGRATIONS.items():
            await _ensure_columns(conn, table, specs)

    await with_write(_op, db_path=db_path)


async def create_sqlite_backup(target_path: str, db_path: str | None = None) -> str:
    """Create a consistent hot backup using SQLite Online Backup API."""
    src_path = resolve_db_path(db_path)

    def _do_backup() -> str:
        os.makedirs(os.path.dirname(os.path.abspath(target_path)), exist_ok=True)
        src = sqlite3.connect(src_path, timeout=10.0)
        dst = sqlite3.connect(target_path)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        return target_path

    return await asyncio.to_thread(_do_backup)
