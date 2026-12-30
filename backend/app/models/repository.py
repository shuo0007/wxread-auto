from datetime import datetime, timedelta, timezone
import json
from typing import Any

from .db import get_db

_CN_TZ = timezone(timedelta(hours=8))


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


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
    conn = await get_db(db_path)
    try:
        cur = await conn.execute("SELECT id FROM accounts WHERE wr_vid = ?", (str(wr_vid),))
        row = await cur.fetchone()
        if row:
            await conn.execute(
                """UPDATE accounts SET name=?, avatar=?, cookies_json=?, env_profile_json=?,
                   status=?, last_renew_at=?, updated_at=? WHERE id=?""",
                (name, avatar, json.dumps(cookies), json.dumps(env_profile), status, now, now, row["id"]),
            )
            await conn.commit()
            return int(row["id"])
        cur = await conn.execute(
            """INSERT INTO accounts (name, avatar, wr_vid, cookies_json, env_profile_json,
               status, last_renew_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (name, avatar, str(wr_vid), json.dumps(cookies), json.dumps(env_profile), status, now, now, now),
        )
        await conn.commit()
        return int(cur.lastrowid)
    finally:
        await conn.close()


async def update_account_profile(account_id: int, name: str, avatar: str, db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.execute(
            "UPDATE accounts SET name=?, avatar=?, updated_at=? WHERE id=?",
            (name, avatar, utc_now_iso(), account_id),
        )
        await conn.commit()
    finally:
        await conn.close()


async def get_primary_account(db_path: str | None = None) -> dict[str, Any] | None:
    conn = await get_db(db_path)
    try:
        cur = await conn.execute("SELECT * FROM accounts ORDER BY id DESC LIMIT 1")
        row = await cur.fetchone()
        if not row:
            return None
        d = dict(row)
        d["cookies"] = json.loads(d["cookies_json"])
        d["env_profile"] = json.loads(d["env_profile_json"])
        return d
    finally:
        await conn.close()


async def update_account_cookies(
    account_id: int, cookies: dict[str, str], status: str = "valid", db_path: str | None = None
) -> None:
    now = utc_now_iso()
    conn = await get_db(db_path)
    try:
        await conn.execute(
            "UPDATE accounts SET cookies_json=?, status=?, last_renew_at=?, updated_at=? WHERE id=?",
            (json.dumps(cookies), status, now, now, account_id),
        )
        await conn.commit()
    finally:
        await conn.close()


async def update_account_status(account_id: int, status: str, db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.execute("UPDATE accounts SET status=?, updated_at=? WHERE id=?", (status, utc_now_iso(), account_id))
        await conn.commit()
    finally:
        await conn.close()


async def delete_all_accounts(db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.execute("DELETE FROM accounts")
        await conn.commit()
    finally:
        await conn.close()


async def clear_books_cache(db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.execute("DELETE FROM books_cache")
        await conn.commit()
    finally:
        await conn.close()


async def clear_paused_auth_tasks(db_path: str | None = None) -> int:
    now = utc_now_iso()
    conn = await get_db(db_path)
    try:
        cur = await conn.execute(
            "UPDATE read_tasks SET status='idle', last_error='', updated_at=? WHERE status='paused_auth_expired'",
            (now,),
        )
        await conn.commit()
        return int(cur.rowcount or 0)
    finally:
        await conn.close()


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
            int(pinfo.get("progress") or 0),
            now,
        ))
    conn = await get_db(db_path)
    try:
        await conn.executemany(
            """INSERT INTO books_cache (
                   book_id, account_id, title, author, cover_url, book_type,
                   format_str, soldout, archives_json, reading_time, progress, synced_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(book_id) DO UPDATE SET
                   account_id=excluded.account_id, title=excluded.title, author=excluded.author,
                   cover_url=excluded.cover_url, book_type=excluded.book_type,
                   format_str=excluded.format_str, soldout=excluded.soldout,
                   archives_json=excluded.archives_json, reading_time=excluded.reading_time,
                   progress=excluded.progress, synced_at=excluded.synced_at""",
            rows,
        )
        await conn.commit()
        return len(rows)
    finally:
        await conn.close()


async def list_books_cache(account_id: int | None = None, db_path: str | None = None) -> list[dict[str, Any]]:
    conn = await get_db(db_path)
    try:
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
    finally:
        await conn.close()


async def get_book_chapters(book_id: str, db_path: str | None = None) -> list[dict[str, Any]]:
    conn = await get_db(db_path)
    try:
        cur = await conn.execute("SELECT chapters_json FROM books_cache WHERE book_id=?", (str(book_id),))
        row = await cur.fetchone()
        if not row or not row["chapters_json"]:
            return []
        return json.loads(row["chapters_json"])
    finally:
        await conn.close()


async def save_book_chapters(book_id: str, chapters: list[dict[str, Any]], db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.execute(
            "UPDATE books_cache SET chapters_json=? WHERE book_id=?",
            (json.dumps(chapters, ensure_ascii=False), str(book_id)),
        )
        await conn.commit()
    finally:
        await conn.close()


async def create_task(task: dict[str, Any], db_path: str | None = None) -> int:
    now = utc_now_iso()
    conn = await get_db(db_path)
    try:
        cur = await conn.execute(
            """INSERT INTO read_tasks (
                   account_id, book_id, book_title, mode, target_minutes,
                   schedule_type, cron_expr, run_at, time_window_end,
                   jitter_minutes, current_chapter_uid, current_chapter_idx,
                   current_offset, elapsed_seconds, enabled, status, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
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
                now,
                now,
            ),
        )
        await conn.commit()
        return int(cur.lastrowid)
    finally:
        await conn.close()


async def list_tasks(db_path: str | None = None) -> list[dict[str, Any]]:
    conn = await get_db(db_path)
    try:
        cur = await conn.execute("SELECT * FROM read_tasks ORDER BY id DESC")
        return [dict(r) for r in await cur.fetchall()]
    finally:
        await conn.close()


async def get_task(task_id: int, db_path: str | None = None) -> dict[str, Any] | None:
    conn = await get_db(db_path)
    try:
        cur = await conn.execute("SELECT * FROM read_tasks WHERE id=?", (task_id,))
        row = await cur.fetchone()
        return dict(row) if row else None
    finally:
        await conn.close()


async def update_task(task_id: int, fields: dict[str, Any], db_path: str | None = None) -> None:
    if not fields:
        return
    allowed = {
        "book_id", "book_title", "mode", "target_minutes", "schedule_type",
        "cron_expr", "run_at", "time_window_end", "jitter_minutes",
        "current_chapter_uid", "current_chapter_idx", "current_offset",
        "elapsed_seconds", "enabled", "status", "last_run_at", "last_error",
    }
    updates = {k: v for k, v in fields.items() if k in allowed}
    if not updates:
        return
    updates["updated_at"] = utc_now_iso()
    sets = ", ".join(f"{k}=?" for k in updates)
    vals = list(updates.values()) + [task_id]
    conn = await get_db(db_path)
    try:
        await conn.execute(f"UPDATE read_tasks SET {sets} WHERE id=?", vals)
        await conn.commit()
    finally:
        await conn.close()


async def set_all_tasks_enabled(enabled: bool, db_path: str | None = None) -> int:
    conn = await get_db(db_path)
    try:
        cur = await conn.execute("UPDATE read_tasks SET enabled=?, updated_at=?", (1 if enabled else 0, utc_now_iso()))
        await conn.commit()
        return int(cur.rowcount or 0)
    finally:
        await conn.close()


async def delete_task(task_id: int, db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.execute("DELETE FROM read_tasks WHERE id=?", (task_id,))
        await conn.commit()
    finally:
        await conn.close()


async def create_run_log(task_id: int, account_id: int, book_id: str, book_title: str, db_path: str | None = None) -> int:
    conn = await get_db(db_path)
    try:
        cur = await conn.execute(
            """INSERT INTO run_logs (task_id, account_id, book_id, book_title, started_at, status)
               VALUES (?, ?, ?, ?, ?, 'running')""",
            (task_id, account_id, str(book_id), book_title, utc_now_iso()),
        )
        await conn.commit()
        return int(cur.lastrowid)
    finally:
        await conn.close()


async def update_run_log_progress(log_id: int, actual_seconds: int, rounds: int, db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.execute(
            "UPDATE run_logs SET actual_seconds=?, rounds=? WHERE id=?",
            (int(actual_seconds), int(rounds), log_id),
        )
        await conn.commit()
    finally:
        await conn.close()


async def update_run_log(log_id: int, actual_seconds: int, rounds: int, status: str, error_msg: str = "", db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        await conn.execute(
            """UPDATE run_logs SET ended_at=?, actual_seconds=?, rounds=?, status=?, error_msg=? WHERE id=?""",
            (utc_now_iso(), int(actual_seconds), int(rounds), status, error_msg, log_id),
        )
        await conn.commit()
    finally:
        await conn.close()


async def list_run_logs(limit: int = 50, status: str | None = None, db_path: str | None = None) -> list[dict[str, Any]]:
    conn = await get_db(db_path)
    try:
        if status and status != "all":
            cur = await conn.execute("SELECT * FROM run_logs WHERE status=? ORDER BY id DESC LIMIT ?", (status, limit))
        else:
            cur = await conn.execute("SELECT * FROM run_logs ORDER BY id DESC LIMIT ?", (limit,))
        return [dict(r) for r in await cur.fetchall()]
    finally:
        await conn.close()


async def get_local_weekly_daily(db_path: str | None = None) -> list[dict[str, Any]]:
    logs = await list_run_logs(limit=400, db_path=db_path)
    by_day: dict[str, int] = {}
    for item in logs:
        raw_ts = item.get("started_at") or ""
        try:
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
    conn = await get_db(db_path)
    try:
        cur = await conn.execute("DELETE FROM run_logs WHERE status != 'running'")
        await conn.commit()
        return int(cur.rowcount or 0)
    finally:
        await conn.close()


async def mark_orphaned_running_interrupted(db_path: str | None = None) -> None:
    now = utc_now_iso()
    conn = await get_db(db_path)
    try:
        await conn.execute(
            "UPDATE read_tasks SET status='idle', updated_at=? WHERE status IN ('running', 'queued', 'stopping')",
            (now,),
        )
        await conn.execute(
            "UPDATE run_logs SET status='interrupted', ended_at=?, error_msg='服务已重启' WHERE status='running'",
            (now,),
        )
        await conn.commit()
    finally:
        await conn.close()


async def get_settings_map(db_path: str | None = None) -> dict[str, str]:
    conn = await get_db(db_path)
    try:
        cur = await conn.execute("SELECT key, value FROM settings")
        return {r["key"]: r["value"] for r in await cur.fetchall()}
    finally:
        await conn.close()


async def save_settings_map(items: dict[str, str], db_path: str | None = None) -> None:
    conn = await get_db(db_path)
    try:
        for k, v in items.items():
            await conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (str(k), str(v)),
            )
        await conn.commit()
    finally:
        await conn.close()
