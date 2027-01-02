from collections import OrderedDict
from datetime import datetime, timedelta, timezone
import json
import time
from typing import Any

import aiosqlite

from ..core.telemetry import telemetry
from .db import resolve_db_path, with_read, with_write

_CN_TZ = timezone(timedelta(hours=8))
_SETTINGS_CACHE: dict[str, tuple[float, dict[str, str]]] = {}
_SETTINGS_TTL_SEC = 5.0
_CHAPTER_L1_CACHE: OrderedDict[tuple[str, str, int], str] = OrderedDict()
_CHAPTER_L1_MAX = 64


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def cn_today_str() -> str:
    return datetime.now(_CN_TZ).date().isoformat()


def _invalidate_settings_cache(db_path: str | None = None) -> None:
    _SETTINGS_CACHE.pop(resolve_db_path(db_path), None)


async def upsert_account(
    wr_vid: str,
    name: str,
    cookies: dict[str, str],
    env_profile: dict[str, Any],
    status: str = "valid",
    db_path: str | None = None,
    avatar: str = "",
) -> int:
    now = utc_now_iso()

    async def _op(conn: aiosqlite.Connection) -> int:
        cur = await conn.execute("SELECT id FROM accounts WHERE wr_vid = ?", (str(wr_vid),))
        row = await cur.fetchone()
        if row:
            await conn.execute(
                """UPDATE accounts SET name=?, avatar=?, cookies_json=?, env_profile_json=?,
                   status=?, last_renew_at=?, updated_at=? WHERE id=?""",
                (name, avatar, json.dumps(cookies), json.dumps(env_profile), status, now, now, row["id"]),
            )
            return int(row["id"])
        cur = await conn.execute(
            """INSERT INTO accounts (name, avatar, wr_vid, cookies_json, env_profile_json,
               status, last_renew_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (name, avatar, str(wr_vid), json.dumps(cookies), json.dumps(env_profile), status, now, now, now),
        )
        return int(cur.lastrowid)

    return await with_write(_op, db_path=db_path)


async def update_account_profile(account_id: int, name: str, avatar: str, db_path: str | None = None) -> None:
    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(
            "UPDATE accounts SET name=?, avatar=?, updated_at=? WHERE id=?",
            (name, avatar, utc_now_iso(), account_id),
        )

    await with_write(_op, db_path=db_path)


async def get_primary_account(db_path: str | None = None) -> dict[str, Any] | None:
    async def _op(conn: aiosqlite.Connection) -> dict[str, Any] | None:
        cur = await conn.execute("SELECT * FROM accounts ORDER BY id DESC LIMIT 1")
        row = await cur.fetchone()
        if not row:
            return None
        d = dict(row)
        d["cookies"] = json.loads(d["cookies_json"])
        d["env_profile"] = json.loads(d["env_profile_json"])
        return d

    return await with_read(_op, db_path=db_path)


async def update_account_cookies(
    account_id: int, cookies: dict[str, str], status: str = "valid", db_path: str | None = None
) -> None:
    now = utc_now_iso()

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(
            "UPDATE accounts SET cookies_json=?, status=?, last_renew_at=?, updated_at=? WHERE id=?",
            (json.dumps(cookies), status, now, now, account_id),
        )

    await with_write(_op, db_path=db_path)


async def update_account_status(account_id: int, status: str, db_path: str | None = None) -> None:
    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute("UPDATE accounts SET status=?, updated_at=? WHERE id=?", (status, utc_now_iso(), account_id))

    await with_write(_op, db_path=db_path)


async def delete_all_accounts(db_path: str | None = None) -> None:
    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute("DELETE FROM accounts")

    await with_write(_op, db_path=db_path)


async def clear_books_cache(db_path: str | None = None) -> None:
    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute("DELETE FROM books_cache")

    await with_write(_op, db_path=db_path)


async def clear_paused_auth_tasks(db_path: str | None = None) -> int:
    now = utc_now_iso()

    async def _op(conn: aiosqlite.Connection) -> int:
        cur = await conn.execute(
            "UPDATE read_tasks SET status='idle', last_error='', updated_at=? WHERE status='paused_auth_expired'",
            (now,),
        )
        return int(cur.rowcount or 0)

    return await with_write(_op, db_path=db_path)


async def save_books_cache(
    account_id: int, books: list[dict[str, Any]], db_path: str | None = None
) -> int:
    now = utc_now_iso()
    rows = []
    for b in books:
        bid = str(b.get("bookId") or "")
        if not bid:
            continue
        pinfo = b.get("progressInfo") or {}
        prog_int = int(pinfo.get("progress") or 0)
        total_words = int(b.get("totalWords") or b.get("wordCount") or 0)
        chapter_size = int(b.get("chapterSize") or 0)
        cur_uid = int(pinfo.get("chapterUid") or 0)
        cur_idx = int(pinfo.get("chapterIdx") or 0)
        cur_off = int(pinfo.get("chapterOffset") or 0)
        is_fin = 1 if (int(b.get("markedStatus") or 0) == 4 or prog_int >= 100) else 0
        rows.append((
            bid,
            account_id,
            b.get("title") or bid,
            b.get("author") or "",
            b.get("cover") or "",
            int(b.get("type") or 0),
            b.get("format") or "",
            int(b.get("soldout") or 0),
            json.dumps(b.get("archives") or [], ensure_ascii=False),
            int(pinfo.get("readingTime") or b.get("readingTime") or 0),
            prog_int,
            total_words,
            chapter_size,
            cur_uid,
            cur_idx,
            cur_off,
            float(prog_int),
            is_fin,
            now,
        ))

    async def _op(conn: aiosqlite.Connection) -> int:
        await conn.executemany(
            """INSERT INTO books_cache (
                   book_id, account_id, title, author, cover_url, book_type,
                   format_str, soldout, archives_json, reading_time, progress,
                   total_words, chapter_count, current_chapter_uid, current_chapter_idx,
                   current_offset, progress_pct, is_finished, synced_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(book_id) DO UPDATE SET
                   account_id=excluded.account_id, title=excluded.title, author=excluded.author,
                   cover_url=excluded.cover_url, book_type=excluded.book_type,
                   format_str=excluded.format_str, soldout=excluded.soldout,
                   archives_json=excluded.archives_json,
                   reading_time=MAX(books_cache.reading_time, excluded.reading_time),
                   progress=CASE WHEN excluded.progress > 0 THEN excluded.progress ELSE books_cache.progress END,
                   total_words=CASE WHEN excluded.total_words > 0 THEN excluded.total_words ELSE books_cache.total_words END,
                   chapter_count=CASE WHEN excluded.chapter_count > 0 THEN excluded.chapter_count ELSE books_cache.chapter_count END,
                   current_chapter_uid=CASE WHEN excluded.current_chapter_uid > 0 THEN excluded.current_chapter_uid ELSE books_cache.current_chapter_uid END,
                   current_chapter_idx=CASE WHEN excluded.current_chapter_idx > 0 THEN excluded.current_chapter_idx ELSE books_cache.current_chapter_idx END,
                   current_offset=CASE WHEN excluded.current_chapter_uid > 0 THEN excluded.current_offset ELSE books_cache.current_offset END,
                   progress_pct=CASE WHEN excluded.progress_pct > books_cache.progress_pct THEN excluded.progress_pct ELSE books_cache.progress_pct END,
                   is_finished=MAX(books_cache.is_finished, excluded.is_finished),
                   synced_at=excluded.synced_at""",
            rows,
        )
        return len(rows)

    return await with_write(_op, db_path=db_path)


async def list_books_cache(account_id: int | None = None, db_path: str | None = None) -> list[dict[str, Any]]:
    async def _op(conn: aiosqlite.Connection) -> list[dict[str, Any]]:
        if account_id is not None:
            cur = await conn.execute("SELECT * FROM books_cache WHERE account_id=? ORDER BY synced_at DESC", (account_id,))
        else:
            cur = await conn.execute("SELECT * FROM books_cache ORDER BY synced_at DESC")
        rows = await cur.fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["archives"] = json.loads(d.pop("archives_json", "[]") or "[]")
            d["chapters"] = json.loads(d.pop("chapters_json", "[]") or "[]")
            out.append(d)
        return out

    return await with_read(_op, db_path=db_path)


async def get_book_cache(book_id: str, db_path: str | None = None) -> dict[str, Any] | None:
    async def _op(conn: aiosqlite.Connection) -> dict[str, Any] | None:
        cur = await conn.execute("SELECT * FROM books_cache WHERE book_id=?", (str(book_id),))
        row = await cur.fetchone()
        if not row:
            return None
        d = dict(row)
        d["archives"] = json.loads(d.pop("archives_json", "[]") or "[]")
        d["chapters"] = json.loads(d.pop("chapters_json", "[]") or "[]")
        return d

    return await with_read(_op, db_path=db_path)


async def update_book_progress_meta(
    book_id: str,
    total_words: int | None = None,
    chapter_count: int | None = None,
    progress: int | None = None,
    progress_pct: float | None = None,
    current_chapter_uid: int | None = None,
    current_chapter_idx: int | None = None,
    current_offset: int | None = None,
    is_finished: int | None = None,
    add_reading_seconds: int = 0,
    min_reading_seconds: int = 0,
    db_path: str | None = None,
) -> None:
    sets: list[str] = []
    vals: list[Any] = []
    if total_words is not None and total_words > 0:
        sets.append("total_words=?")
        vals.append(int(total_words))
    if chapter_count is not None and chapter_count > 0:
        sets.append("chapter_count=?")
        vals.append(int(chapter_count))
    if progress is not None:
        sets.append("progress=?")
        vals.append(max(0, min(100, int(progress))))
    if progress_pct is not None:
        sets.append("progress_pct=?")
        vals.append(round(max(0.0, min(100.0, float(progress_pct))), 2))
    if current_chapter_uid is not None and current_chapter_uid > 0:
        sets.append("current_chapter_uid=?")
        vals.append(int(current_chapter_uid))
    if current_chapter_idx is not None and current_chapter_idx > 0:
        sets.append("current_chapter_idx=?")
        vals.append(int(current_chapter_idx))
    if current_offset is not None and current_offset >= 0:
        sets.append("current_offset=?")
        vals.append(max(0, int(current_offset)))
    if is_finished is not None:
        sets.append("is_finished=?")
        vals.append(1 if is_finished else 0)
    if add_reading_seconds > 0:
        sets.append("reading_time=reading_time+?")
        vals.append(int(add_reading_seconds))
    elif min_reading_seconds > 0:
        sets.append("reading_time=MAX(reading_time, ?)")
        vals.append(int(min_reading_seconds))
    if not sets:
        return
    vals.append(str(book_id))

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(f"UPDATE books_cache SET {', '.join(sets)} WHERE book_id=?", vals)

    await with_write(_op, db_path=db_path)


async def list_books_missing_words(account_id: int | None = None, db_path: str | None = None) -> list[str]:
    async def _op(conn: aiosqlite.Connection) -> list[str]:
        if account_id is not None:
            cur = await conn.execute(
                "SELECT book_id FROM books_cache WHERE account_id=? AND total_words <= 0 ORDER BY reading_time DESC, synced_at DESC",
                (account_id,),
            )
        else:
            cur = await conn.execute(
                "SELECT book_id FROM books_cache WHERE total_words <= 0 ORDER BY reading_time DESC, synced_at DESC"
            )
        return [str(r["book_id"]) for r in await cur.fetchall()]

    return await with_read(_op, db_path=db_path)


async def mark_book_finished_local(book_id: str, finished: bool, db_path: str | None = None) -> None:
    now = utc_now_iso()
    bid = str(book_id)

    async def _op(conn: aiosqlite.Connection) -> None:
        if finished:
            await conn.execute(
                "UPDATE books_cache SET is_finished=1, progress=100, progress_pct=100.0 WHERE book_id=?",
                (bid,),
            )
            await conn.execute(
                "UPDATE read_tasks SET progress_pct=100.0, enabled=0, updated_at=? WHERE book_id=?",
                (now, bid),
            )
        else:
            await conn.execute(
                """UPDATE books_cache
                   SET is_finished=0,
                       progress=CASE WHEN progress >= 100 THEN 99 ELSE progress END,
                       progress_pct=CASE WHEN progress_pct >= 100.0 THEN 99.0 ELSE progress_pct END
                   WHERE book_id=?""",
                (bid,),
            )
            await conn.execute(
                """UPDATE read_tasks
                   SET progress_pct=CASE WHEN progress_pct >= 100.0 THEN 99.0 ELSE progress_pct END,
                       updated_at=?
                   WHERE book_id=?""",
                (now, bid),
            )

    await with_write(_op, db_path=db_path)


async def get_book_chapters(book_id: str, db_path: str | None = None) -> list[dict[str, Any]]:
    async def _op(conn: aiosqlite.Connection) -> list[dict[str, Any]]:
        cur = await conn.execute("SELECT chapters_json FROM books_cache WHERE book_id=?", (str(book_id),))
        row = await cur.fetchone()
        if not row or not row["chapters_json"]:
            return []
        return json.loads(row["chapters_json"])

    return await with_read(_op, db_path=db_path)


async def save_book_chapters(book_id: str, chapters: list[dict[str, Any]], db_path: str | None = None) -> None:
    playable = [c for c in chapters if int(c.get("paid", 0)) == 1 or int(c.get("price", 0)) == 0] or chapters
    total_words = sum(int(c.get("wordCount") or 0) for c in playable)
    chap_count = len(chapters)

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(
            """UPDATE books_cache
               SET chapters_json=?,
                   chapter_count=CASE WHEN ?>0 THEN ? ELSE chapter_count END,
                   total_words=CASE WHEN ?>0 THEN ? ELSE total_words END
               WHERE book_id=?""",
            (json.dumps(chapters, ensure_ascii=False), chap_count, chap_count, total_words, total_words, str(book_id)),
        )

    await with_write(_op, db_path=db_path)


async def get_cached_chapter_text(book_id: str, chapter_uid: int, db_path: str | None = None) -> str | None:
    key = (resolve_db_path(db_path), str(book_id), int(chapter_uid))
    if key in _CHAPTER_L1_CACHE:
        _CHAPTER_L1_CACHE.move_to_end(key)
        telemetry.record_chapter_cache(True)
        return _CHAPTER_L1_CACHE[key]

    async def _op(conn: aiosqlite.Connection) -> str | None:
        cur = await conn.execute(
            "SELECT content_text FROM chapter_text_cache WHERE book_id=? AND chapter_uid=?",
            (str(book_id), int(chapter_uid)),
        )
        row = await cur.fetchone()
        return str(row["content_text"]) if row and row["content_text"] else None

    val = await with_read(_op, db_path=db_path)
    if val is not None:
        _CHAPTER_L1_CACHE[key] = val
        while len(_CHAPTER_L1_CACHE) > _CHAPTER_L1_MAX:
            _CHAPTER_L1_CACHE.popitem(last=False)
        telemetry.record_chapter_cache(True)
        return val
    telemetry.record_chapter_cache(False)
    return None


async def save_cached_chapter_text(
    book_id: str, chapter_uid: int, content_text: str, db_path: str | None = None
) -> None:
    if not content_text:
        return
    key = (resolve_db_path(db_path), str(book_id), int(chapter_uid))
    _CHAPTER_L1_CACHE[key] = content_text
    _CHAPTER_L1_CACHE.move_to_end(key)
    while len(_CHAPTER_L1_CACHE) > _CHAPTER_L1_MAX:
        _CHAPTER_L1_CACHE.popitem(last=False)
    now = utc_now_iso()

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(
            """INSERT INTO chapter_text_cache (book_id, chapter_uid, content_text, word_count, cached_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(book_id, chapter_uid) DO UPDATE SET
                   content_text=excluded.content_text,
                   word_count=excluded.word_count,
                   cached_at=excluded.cached_at""",
            (str(book_id), int(chapter_uid), content_text, len(content_text), now),
        )
        await conn.execute(
            """DELETE FROM chapter_text_cache
               WHERE rowid NOT IN (
                   SELECT rowid FROM chapter_text_cache ORDER BY cached_at DESC LIMIT 200
               )"""
        )

    await with_write(_op, db_path=db_path)


async def create_task(task: dict[str, Any], db_path: str | None = None) -> int:
    now = utc_now_iso()

    async def _op(conn: aiosqlite.Connection) -> int:
        cur = await conn.execute(
            """INSERT INTO read_tasks (
                   account_id, book_id, book_title, mode, target_minutes,
                   schedule_type, cron_expr, run_at, time_window_end,
                   jitter_minutes, current_chapter_uid, current_chapter_idx,
                   current_offset, elapsed_seconds, enabled, status,
                   words_per_hour, target_finish_days, progress_sync_mode,
                   on_finish_action, auto_mark_finish, weight, priority,
                   in_smart_plan, words_read_total, progress_pct, yield_remaining_seconds,
                   created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                int(task["account_id"]),
                str(task["book_id"]),
                task.get("book_title") or str(task["book_id"]),
                task.get("mode", "duration"),
                int(task.get("target_minutes", 30)),
                task.get("schedule_type", "daily"),
                task.get("cron_expr", "0 8 * * *"),
                task.get("run_at", ""),
                task.get("time_window_end", ""),
                int(task.get("jitter_minutes", 5)),
                int(task.get("current_chapter_uid", 0)),
                int(task.get("current_chapter_idx", 0)),
                int(task.get("current_offset", 0)),
                int(task.get("elapsed_seconds", 0)),
                1 if task.get("enabled", True) else 0,
                "idle",
                float(task.get("words_per_hour", 4.0)),
                int(task.get("target_finish_days", 0)),
                str(task.get("progress_sync_mode", "cloud_latest")),
                str(task.get("on_finish_action", "mark_stop")),
                1 if task.get("auto_mark_finish", True) else 0,
                int(task.get("weight", 10)),
                int(task.get("priority", 100)),
                1 if task.get("in_smart_plan", False) else 0,
                int(task.get("words_read_total", 0)),
                float(task.get("progress_pct", 0.0)),
                int(task.get("yield_remaining_seconds", 0)),
                now,
                now,
            ),
        )
        return int(cur.lastrowid)

    return await with_write(_op, db_path=db_path)


async def list_tasks(db_path: str | None = None) -> list[dict[str, Any]]:
    async def _op(conn: aiosqlite.Connection) -> list[dict[str, Any]]:
        cur = await conn.execute("SELECT * FROM read_tasks ORDER BY priority ASC, id DESC")
        return [dict(r) for r in await cur.fetchall()]

    return await with_read(_op, db_path=db_path)


async def get_task(task_id: int, db_path: str | None = None) -> dict[str, Any] | None:
    async def _op(conn: aiosqlite.Connection) -> dict[str, Any] | None:
        cur = await conn.execute("SELECT * FROM read_tasks WHERE id=?", (task_id,))
        row = await cur.fetchone()
        return dict(row) if row else None

    return await with_read(_op, db_path=db_path)


async def update_task(task_id: int, fields: dict[str, Any], db_path: str | None = None) -> None:
    if not fields:
        return
    allowed = {
        "book_id", "book_title", "mode", "target_minutes", "schedule_type",
        "cron_expr", "run_at", "time_window_end", "jitter_minutes",
        "current_chapter_uid", "current_chapter_idx", "current_offset",
        "elapsed_seconds", "enabled", "status", "last_run_at", "last_error",
        "words_per_hour", "target_finish_days", "progress_sync_mode",
        "on_finish_action", "auto_mark_finish", "weight", "priority",
        "in_smart_plan", "words_read_total", "progress_pct", "yield_remaining_seconds",
    }
    updates = {k: v for k, v in fields.items() if k in allowed}
    if not updates:
        return
    updates["updated_at"] = utc_now_iso()
    sets = ", ".join(f"{k}=?" for k in updates)
    vals = list(updates.values()) + [task_id]

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(f"UPDATE read_tasks SET {sets} WHERE id=?", vals)

    await with_write(_op, db_path=db_path)


async def set_all_tasks_enabled(enabled: bool, db_path: str | None = None) -> int:
    async def _op(conn: aiosqlite.Connection) -> int:
        cur = await conn.execute("UPDATE read_tasks SET enabled=?, updated_at=?", (1 if enabled else 0, utc_now_iso()))
        return int(cur.rowcount or 0)

    return await with_write(_op, db_path=db_path)


async def delete_task(task_id: int, db_path: str | None = None) -> None:
    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute("DELETE FROM read_tasks WHERE id=?", (task_id,))
        await conn.execute("DELETE FROM daily_allocations WHERE task_id=? AND status='pending'", (task_id,))

    await with_write(_op, db_path=db_path)


async def create_run_log(
    task_id: int,
    account_id: int,
    book_id: str,
    book_title: str,
    start_chapter_idx: int = 0,
    start_progress_pct: float = 0.0,
    words_per_hour: float = 0.0,
    trigger_source: str = "manual",
    db_path: str | None = None,
) -> int:
    async def _op(conn: aiosqlite.Connection) -> int:
        cur = await conn.execute(
            """INSERT INTO run_logs (
                   task_id, account_id, book_id, book_title, started_at, status,
                   start_chapter_idx, end_chapter_idx, start_progress_pct, end_progress_pct,
                   words_per_hour, trigger_source
               ) VALUES (?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?)""",
            (
                task_id,
                account_id,
                str(book_id),
                book_title,
                utc_now_iso(),
                int(start_chapter_idx or 0),
                int(start_chapter_idx or 0),
                round(float(start_progress_pct or 0.0), 2),
                round(float(start_progress_pct or 0.0), 2),
                round(float(words_per_hour or 0.0), 2),
                str(trigger_source or "manual"),
            ),
        )
        return int(cur.lastrowid)

    return await with_write(_op, db_path=db_path)


async def update_run_log_progress(
    log_id: int,
    actual_seconds: int,
    rounds: int,
    start_chapter_idx: int | None = None,
    end_chapter_idx: int | None = None,
    end_chapter_title: str | None = None,
    start_progress_pct: float | None = None,
    end_progress_pct: float | None = None,
    words_advanced: int | None = None,
    db_path: str | None = None,
) -> None:
    sets = ["actual_seconds=?", "rounds=?"]
    vals: list[Any] = [int(actual_seconds), int(rounds)]
    if start_chapter_idx is not None:
        sets.append("start_chapter_idx=?")
        vals.append(int(start_chapter_idx))
    if end_chapter_idx is not None:
        sets.append("end_chapter_idx=?")
        vals.append(int(end_chapter_idx))
    if end_chapter_title is not None:
        sets.append("end_chapter_title=?")
        vals.append(str(end_chapter_title)[:120])
    if start_progress_pct is not None:
        sets.append("start_progress_pct=?")
        vals.append(round(float(start_progress_pct), 2))
    if end_progress_pct is not None:
        sets.append("end_progress_pct=?")
        vals.append(round(float(end_progress_pct), 2))
    if words_advanced is not None:
        sets.append("words_advanced=?")
        vals.append(max(0, int(words_advanced)))
    vals.append(log_id)

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(f"UPDATE run_logs SET {', '.join(sets)} WHERE id=?", vals)

    await with_write(_op, db_path=db_path)


async def update_run_log(
    log_id: int,
    actual_seconds: int,
    rounds: int,
    status: str,
    error_msg: str = "",
    end_chapter_idx: int | None = None,
    end_chapter_title: str | None = None,
    end_progress_pct: float | None = None,
    words_advanced: int | None = None,
    db_path: str | None = None,
) -> None:
    sets = ["ended_at=?", "actual_seconds=?", "rounds=?", "status=?", "error_msg=?"]
    vals: list[Any] = [utc_now_iso(), int(actual_seconds), int(rounds), status, error_msg]
    if end_chapter_idx is not None:
        sets.append("end_chapter_idx=?")
        vals.append(int(end_chapter_idx))
    if end_chapter_title is not None:
        sets.append("end_chapter_title=?")
        vals.append(str(end_chapter_title)[:120])
    if end_progress_pct is not None:
        sets.append("end_progress_pct=?")
        vals.append(round(float(end_progress_pct), 2))
    if words_advanced is not None:
        sets.append("words_advanced=?")
        vals.append(max(0, int(words_advanced)))
    vals.append(log_id)

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(f"UPDATE run_logs SET {', '.join(sets)} WHERE id=?", vals)

    await with_write(_op, db_path=db_path)


async def list_run_logs(limit: int = 50, status: str | None = None, db_path: str | None = None) -> list[dict[str, Any]]:
    async def _op(conn: aiosqlite.Connection) -> list[dict[str, Any]]:
        if status and status != "all":
            cur = await conn.execute("SELECT * FROM run_logs WHERE status=? ORDER BY id DESC LIMIT ?", (status, limit))
        else:
            cur = await conn.execute("SELECT * FROM run_logs ORDER BY id DESC LIMIT ?", (limit,))
        return [dict(r) for r in await cur.fetchall()]

    return await with_read(_op, db_path=db_path)


async def list_book_run_logs(book_id: str, limit: int = 100, db_path: str | None = None) -> list[dict[str, Any]]:
    async def _op(conn: aiosqlite.Connection) -> list[dict[str, Any]]:
        cur = await conn.execute(
            "SELECT * FROM run_logs WHERE book_id=? ORDER BY id DESC LIMIT ?",
            (str(book_id), max(1, min(300, int(limit)))),
        )
        return [dict(r) for r in await cur.fetchall()]

    return await with_read(_op, db_path=db_path)


async def get_book_reading_summary(book_id: str, db_path: str | None = None) -> dict[str, Any]:
    async def _op(conn: aiosqlite.Connection) -> dict[str, Any]:
        cur = await conn.execute(
            """SELECT COUNT(*) AS total_sessions,
                      SUM(CASE WHEN status IN ('completed', 'stopped', 'running') THEN 1 ELSE 0 END) AS valid_sessions,
                      COALESCE(SUM(actual_seconds), 0) AS total_seconds,
                      COALESCE(SUM(rounds), 0) AS total_rounds,
                      COALESCE(SUM(words_advanced), 0) AS total_words_advanced,
                      MAX(started_at) AS last_run_at
               FROM run_logs WHERE book_id=?""",
            (str(book_id),),
        )
        row = await cur.fetchone()
        if not row:
            return {
                "total_sessions": 0,
                "valid_sessions": 0,
                "total_seconds": 0,
                "total_rounds": 0,
                "total_words_advanced": 0,
                "last_run_at": "",
            }
        return {
            "total_sessions": int(row["total_sessions"] or 0),
            "valid_sessions": int(row["valid_sessions"] or 0),
            "total_seconds": int(row["total_seconds"] or 0),
            "total_rounds": int(row["total_rounds"] or 0),
            "total_words_advanced": int(row["total_words_advanced"] or 0),
            "last_run_at": str(row["last_run_at"] or ""),
        }

    return await with_read(_op, db_path=db_path)


async def get_today_local_seconds(db_path: str | None = None) -> int:
    logs = await list_run_logs(limit=250, db_path=db_path)
    today = datetime.now(_CN_TZ).date()
    total = 0
    for item in logs:
        raw_ts = item.get("started_at") or ""
        try:
            if raw_ts.endswith("Z"):
                raw_ts = raw_ts[:-1] + "+00:00"
            if datetime.fromisoformat(raw_ts).astimezone(_CN_TZ).date() == today:
                total += int(item.get("actual_seconds") or 0)
        except Exception:
            pass
    return total


async def get_local_weekly_daily(db_path: str | None = None) -> list[dict[str, Any]]:
    logs = await list_run_logs(limit=400, db_path=db_path)
    by_day: dict[str, int] = {}
    for item in logs:
        raw_ts = item.get("started_at") or ""
        try:
            if raw_ts.endswith("Z"):
                raw_ts = raw_ts[:-1] + "+00:00"
            d_str = datetime.fromisoformat(raw_ts).astimezone(_CN_TZ).date().isoformat()
            by_day[d_str] = by_day.get(d_str, 0) + int(item.get("actual_seconds") or 0)
        except Exception:
            pass
    today = datetime.now(_CN_TZ).date()
    return [
        {"date": (today - timedelta(days=o)).isoformat(), "label": (today - timedelta(days=o)).strftime("%m-%d"), "seconds": by_day.get((today - timedelta(days=o)).isoformat(), 0)}
        for o in range(6, -1, -1)
    ]


async def clear_run_logs(db_path: str | None = None) -> int:
    async def _op(conn: aiosqlite.Connection) -> int:
        cur = await conn.execute("DELETE FROM run_logs WHERE status != 'running'")
        return int(cur.rowcount or 0)

    return await with_write(_op, db_path=db_path)


async def mark_orphaned_running_interrupted(db_path: str | None = None) -> None:
    now = utc_now_iso()

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(
            "UPDATE read_tasks SET status='idle', updated_at=? WHERE status IN ('running', 'queued', 'stopping', 'yielding')",
            (now,),
        )
        await conn.execute(
            "UPDATE run_logs SET status='interrupted', ended_at=?, error_msg='服务已重启' WHERE status='running'",
            (now,),
        )
        await conn.execute(
            "UPDATE daily_allocations SET status='interrupted', error_msg='服务已重启', updated_at=? WHERE status='running'",
            (now,),
        )

    await with_write(_op, db_path=db_path)


async def replace_pending_allocations(
    plan_date: str, slices: list[dict[str, Any]], db_path: str | None = None
) -> list[dict[str, Any]]:
    now = utc_now_iso()

    async def _op(conn: aiosqlite.Connection) -> list[dict[str, Any]]:
        await conn.execute(
            "DELETE FROM daily_allocations WHERE plan_date=? AND status='pending'",
            (plan_date,),
        )
        created: list[dict[str, Any]] = []
        for sl in slices:
            cur = await conn.execute(
                """INSERT INTO daily_allocations (
                       plan_date, task_id, book_id, book_title, slot_label,
                       planned_start_at, planned_minutes, planned_words, actual_seconds,
                       status, error_msg, created_at, updated_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending', '', ?, ?)""",
                (
                    plan_date,
                    int(sl["task_id"]),
                    str(sl["book_id"]),
                    str(sl.get("book_title") or sl["book_id"]),
                    str(sl.get("slot_label") or ""),
                    str(sl["planned_start_at"]),
                    int(sl["planned_minutes"]),
                    int(sl.get("planned_words") or 0),
                    now,
                    now,
                ),
            )
            item = dict(sl)
            item["id"] = int(cur.lastrowid)
            item["plan_date"] = plan_date
            item["status"] = "pending"
            item["actual_seconds"] = 0
            created.append(item)
        return created

    return await with_write(_op, db_path=db_path)


async def list_daily_allocations(plan_date: str | None = None, db_path: str | None = None) -> list[dict[str, Any]]:
    target = plan_date or cn_today_str()

    async def _op(conn: aiosqlite.Connection) -> list[dict[str, Any]]:
        cur = await conn.execute(
            "SELECT * FROM daily_allocations WHERE plan_date=? ORDER BY planned_start_at ASC, id ASC",
            (target,),
        )
        return [dict(r) for r in await cur.fetchall()]

    return await with_read(_op, db_path=db_path)


async def get_daily_allocation(slice_id: int, db_path: str | None = None) -> dict[str, Any] | None:
    async def _op(conn: aiosqlite.Connection) -> dict[str, Any] | None:
        cur = await conn.execute("SELECT * FROM daily_allocations WHERE id=?", (slice_id,))
        row = await cur.fetchone()
        return dict(row) if row else None

    return await with_read(_op, db_path=db_path)


async def update_daily_allocation(slice_id: int, fields: dict[str, Any], db_path: str | None = None) -> None:
    allowed = {"status", "actual_seconds", "error_msg", "planned_minutes", "planned_start_at"}
    updates = {k: v for k, v in fields.items() if k in allowed}
    if not updates:
        return
    updates["updated_at"] = utc_now_iso()
    sets = ", ".join(f"{k}=?" for k in updates)
    vals = list(updates.values()) + [slice_id]

    async def _op(conn: aiosqlite.Connection) -> None:
        await conn.execute(f"UPDATE daily_allocations SET {sets} WHERE id=?", vals)

    await with_write(_op, db_path=db_path)


async def mark_pending_allocations_skipped(plan_date: str, reason: str, db_path: str | None = None) -> int:
    now = utc_now_iso()

    async def _op(conn: aiosqlite.Connection) -> int:
        cur = await conn.execute(
            "UPDATE daily_allocations SET status='skipped', error_msg=?, updated_at=? WHERE plan_date=? AND status='pending'",
            (reason, now, plan_date),
        )
        return int(cur.rowcount or 0)

    return await with_write(_op, db_path=db_path)


async def get_settings_map(db_path: str | None = None) -> dict[str, str]:
    key = resolve_db_path(db_path)
    now = time.monotonic()
    cached = _SETTINGS_CACHE.get(key)
    if cached and (now - cached[0]) < _SETTINGS_TTL_SEC:
        return dict(cached[1])

    async def _op(conn: aiosqlite.Connection) -> dict[str, str]:
        cur = await conn.execute("SELECT key, value FROM settings")
        return {r["key"]: r["value"] for r in await cur.fetchall()}

    data = await with_read(_op, db_path=db_path)
    _SETTINGS_CACHE[key] = (now, dict(data))
    return data


async def save_settings_map(items: dict[str, str], db_path: str | None = None) -> None:
    if not items:
        return

    async def _op(conn: aiosqlite.Connection) -> None:
        for k, v in items.items():
            await conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (str(k), str(v)),
            )

    await with_write(_op, db_path=db_path)
    _invalidate_settings_cache(db_path)
