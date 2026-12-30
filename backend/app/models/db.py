import aiosqlite

from ..core.config import settings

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
    error_msg TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_status ON read_tasks(status);
CREATE INDEX IF NOT EXISTS idx_logs_started_at ON run_logs(started_at);
CREATE INDEX IF NOT EXISTS idx_books_account ON books_cache(account_id);
"""


async def get_db(db_path: str | None = None) -> aiosqlite.Connection:
    conn = await aiosqlite.connect(db_path or settings.db_path)
    conn.row_factory = aiosqlite.Row
    await conn.execute("PRAGMA journal_mode=WAL;")
    await conn.execute("PRAGMA busy_timeout=5000;")
    await conn.execute("PRAGMA synchronous=NORMAL;")
    return conn


async def init_db(db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.executescript(SCHEMA_SQL)
        cur = await conn.execute("PRAGMA table_info(accounts)")
        cols = {r[1] for r in await cur.fetchall()}
        if "avatar" not in cols:
            await conn.execute("ALTER TABLE accounts ADD COLUMN avatar TEXT NOT NULL DEFAULT ''")
        await conn.commit()
    finally:
        await conn.close()
