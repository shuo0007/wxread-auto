import asyncio
from datetime import datetime, timedelta, timezone
import random
import time
from typing import Any

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.date import DateTrigger
from apscheduler.triggers.interval import IntervalTrigger
import httpx

from ..core.config import settings
from ..core.crypto import encode_id
from ..core.env_factory import BrowserEnvProfile
from ..core.weread_client import WeReadAuthError, WeReadCaptchaError, WeReadClient
from ..core.wrpa_client import WrpaClient
from ..models import repository as repo
from .push_service import send_push_notification

SHANGHAI_TZ = timezone(timedelta(hours=8))


def parse_run_at_shanghai(raw: str) -> datetime:
    text = str(raw or "").strip()
    if not text:
        raise ValueError("请选择单次定时执行时间")
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    dt = datetime.fromisoformat(text)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=SHANGHAI_TZ)
    return dt.astimezone(SHANGHAI_TZ)


def validate_schedule_config(
    schedule_type: str,
    cron_expr: str = "",
    run_at: str = "",
    enabled: bool = True,
    require_future_once: bool = True,
) -> None:
    stype = str(schedule_type or "daily")
    if stype not in ("manual", "daily", "once"):
        raise ValueError(f"不支持的调度类型: {stype}")
    if stype == "daily":
        try:
            CronTrigger.from_crontab(str(cron_expr or "").strip(), timezone=SHANGHAI_TZ)
        except Exception as exc:
            raise ValueError(f"定时表达式格式无效: {exc}") from exc
    elif stype == "once":
        try:
            dt = parse_run_at_shanghai(run_at)
        except ValueError as exc:
            raise ValueError("单次执行时间格式无效") from exc
        if enabled and require_future_once and dt <= datetime.now(SHANGHAI_TZ):
            raise ValueError("单次执行时间必须晚于当前时间")


class ReadingProgressPlanner:
    """Computes authentic chapter/offset/summary/progress progression per round."""

    def __init__(self, chapters: list[dict[str, Any]], chapter_texts: dict[int, str]):
        self.chapters = [c for c in chapters if int(c.get("paid", 0)) == 1 or int(c.get("price", 0)) == 0] or chapters
        self.chapter_texts = chapter_texts
        self.total_words = sum(max(1, int(c.get("wordCount") or 500)) for c in self.chapters) or 1

    def build_step(self, chap_idx_pos: int, char_offset: int) -> tuple[int, int, int, int, str, int]:
        pos = max(0, min(chap_idx_pos, len(self.chapters) - 1))
        ch = self.chapters[pos]
        uid = int(ch.get("chapterUid") or 1)
        idx = int(ch.get("chapterIdx") or (pos + 1))
        words = max(1, int(ch.get("wordCount") or 500))
        prev_words = sum(max(1, int(c.get("wordCount") or 500)) for c in self.chapters[:pos])
        text = self.chapter_texts.get(uid, "")
        next_off = char_offset + random.randint(240, 420)
        if next_off >= max(words, len(text), 600):
            if pos + 1 < len(self.chapters):
                pos += 1
            else:
                pos = 0
            ch = self.chapters[pos]
            uid = int(ch.get("chapterUid") or uid + 1)
            idx = int(ch.get("chapterIdx") or (pos + 1))
            next_off = 0
            text = self.chapter_texts.get(uid, "")
        snippet = text[next_off : next_off + 20] if text and next_off < len(text) else f"{ch.get('title', '')[:16]}({next_off})"
        pr = min(99, max(0, int(100 * (prev_words + min(next_off, words)) / self.total_words)))
        return pos, uid, idx, next_off, snippet[:20], pr


class SchedulerService:
    """Single-account mutual-exclusion scheduler with APScheduler cron/date jobs."""

    def __init__(self, wrpa_client: WrpaClient | None = None):
        self.scheduler = AsyncIOScheduler(
            timezone=SHANGHAI_TZ,
            job_defaults={"coalesce": True, "max_instances": 1, "misfire_grace_time": 300},
        )
        self.wrpa = wrpa_client or WrpaClient(settings.wrpa_url)
        self.account_locks: dict[int, asyncio.Lock] = {}
        self.running_tasks: dict[int, asyncio.Task] = {}
        self.stop_flags: dict[int, asyncio.Event] = {}
        self.jitter_events: dict[int, asyncio.Event] = {}

    def _get_lock(self, account_id: int) -> asyncio.Lock:
        return self.account_locks.setdefault(account_id, asyncio.Lock())

    def _cancel_jitter(self, task_id: int) -> None:
        ev = self.jitter_events.pop(task_id, None)
        if ev:
            ev.set()

    async def start(self) -> None:
        await repo.mark_orphaned_running_interrupted()
        if not self.scheduler.running:
            self.scheduler.start()
        await self.reload_all_jobs()

    async def shutdown(self) -> None:
        for ev in list(self.jitter_events.values()):
            ev.set()
        self.jitter_events.clear()
        for ev in list(self.stop_flags.values()):
            ev.set()
        if self.scheduler.running:
            self.scheduler.shutdown(wait=False)
        pending = [t for t in self.running_tasks.values() if not t.done()]
        if pending:
            try:
                await asyncio.wait_for(asyncio.gather(*pending, return_exceptions=True), timeout=2.5)
            except asyncio.TimeoutError:
                for t in pending:
                    t.cancel()
                await asyncio.gather(*pending, return_exceptions=True)

    async def reload_all_jobs(self) -> None:
        for tid in list(self.jitter_events):
            self._cancel_jitter(tid)
        self.scheduler.remove_all_jobs()
        for t in await repo.list_tasks():
            if t["enabled"]:
                self.schedule_task(t)
        hours = max(1, int(settings.cookie_renew_hours))
        self.scheduler.add_job(
            self._auto_renew_cookies_job,
            trigger=IntervalTrigger(hours=hours, timezone=SHANGHAI_TZ),
            id="sys_cookie_renewal",
            replace_existing=True,
        )

    def get_next_run_iso(self, task_id: int) -> str | None:
        job = self.scheduler.get_job(f"read_task_{task_id}")
        if not job or not job.next_run_time:
            return None
        return job.next_run_time.isoformat()

    async def _auto_renew_cookies_job(self) -> None:
        acct = await repo.get_primary_account()
        if not acct or acct.get("status") != "valid":
            return
        async with self._get_lock(acct["id"]):
            latest = await repo.get_primary_account()
            if not latest or latest["id"] != acct["id"] or latest.get("status") != "valid":
                return
            client = WeReadClient(
                profile=BrowserEnvProfile.from_dict(latest["env_profile"]),
                cookies=latest["cookies"],
                wrpa_client=self.wrpa,
                on_cookies_updated=lambda c, aid=latest["id"]: repo.update_account_cookies(aid, c),
            )
            try:
                state = await client.renew_cookie_state("/web/shelf")
                if state == "ok":
                    await repo.update_account_cookies(latest["id"], client.cookies, "valid")
                elif state == "expired":
                    await repo.update_account_cookies(latest["id"], client.cookies, "expired")
                    await self._notify("微信读书登录态提醒", "后台自动续期失败，请尽快重新扫码登录")
            finally:
                await client.aclose()

    def schedule_task(self, task: dict[str, Any]) -> None:
        task_id = int(task["id"])
        job_id = f"read_task_{task_id}"
        self._cancel_jitter(task_id)
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)
        if not task.get("enabled"):
            return
        stype = task.get("schedule_type", "daily")
        if stype == "daily" and task.get("cron_expr"):
            try:
                trigger = CronTrigger.from_crontab(task["cron_expr"], timezone=SHANGHAI_TZ)
                self.scheduler.add_job(self._scheduled_entry, trigger=trigger, id=job_id, args=[task_id], replace_existing=True)
            except Exception:
                return
        elif stype == "once" and task.get("run_at"):
            try:
                dt = parse_run_at_shanghai(task["run_at"])
            except Exception:
                return
            if dt <= datetime.now(SHANGHAI_TZ):
                return
            self.scheduler.add_job(
                self._scheduled_entry,
                trigger=DateTrigger(run_date=dt, timezone=SHANGHAI_TZ),
                id=job_id,
                args=[task_id],
                replace_existing=True,
            )

    async def _scheduled_entry(self, task_id: int) -> None:
        task = await repo.get_task(task_id)
        if not task or not task.get("enabled"):
            return
        jitter = max(0, int(task.get("jitter_minutes") or 0))
        if jitter > 0:
            ev = asyncio.Event()
            self.jitter_events[task_id] = ev
            try:
                await asyncio.wait_for(ev.wait(), timeout=random.uniform(0, jitter * 60))
                return
            except asyncio.TimeoutError:
                pass
            finally:
                if self.jitter_events.get(task_id) is ev:
                    self.jitter_events.pop(task_id, None)
            task = await repo.get_task(task_id)
            if not task or not task.get("enabled"):
                return
        await self.start_task_now(task_id)

    async def start_task_now(self, task_id: int) -> bool:
        self._cancel_jitter(task_id)
        existing = self.running_tasks.get(task_id)
        if existing and not existing.done():
            return False
        task = await repo.get_task(task_id)
        if not task:
            return False
        account = await repo.get_primary_account()
        if not account:
            await repo.update_task(task_id, {"status": "paused_auth_expired", "last_error": "请先扫码登录微信读书账号"})
            return False
        if self._get_lock(account["id"]).locked():
            await repo.update_task(task_id, {"status": "queued", "last_error": ""})
        stop_ev = asyncio.Event()
        self.stop_flags[task_id] = stop_ev
        bg = asyncio.create_task(self._execute_task(task_id, stop_ev))
        self.running_tasks[task_id] = bg
        return True

    async def stop_task(self, task_id: int) -> bool:
        had_jitter = task_id in self.jitter_events
        self._cancel_jitter(task_id)
        ev = self.stop_flags.get(task_id)
        running = self.running_tasks.get(task_id)
        if ev and running and not running.done():
            ev.set()
            cur = await repo.get_task(task_id)
            if cur and cur.get("status") in ("running", "queued"):
                await repo.update_task(task_id, {"status": "stopping" if cur.get("status") == "running" else "idle"})
            return True
        if had_jitter:
            return True
        cur = await repo.get_task(task_id)
        if cur and cur.get("status") in ("running", "queued", "stopping"):
            await repo.update_task(task_id, {"status": "idle"})
            return True
        return False

    async def _ensure_chapter_text(
        self, client: WeReadClient, planner: ReadingProgressPlanner, book_id: str, uid: int, is_epub: bool, psvts: str, pclts: str
    ) -> None:
        if uid in planner.chapter_texts:
            return
        try:
            txt = await client.fetch_chapter_text(book_id, uid, is_epub, psvts, pclts)
            if txt:
                planner.chapter_texts[uid] = txt
        except Exception:
            planner.chapter_texts[uid] = ""

    async def _prepare_planner(
        self, client: WeReadClient, book_id: str, psvts: str, pclts: str, start_uid: int, start_offset: int = 0
    ) -> tuple[ReadingProgressPlanner, int, int, bool]:
        chapters = await client.get_chapter_infos(book_id)
        if not chapters:
            chapters = [{"chapterUid": start_uid or 1, "chapterIdx": 1, "wordCount": 3000, "title": "第1章", "paid": 1}]
        await repo.save_book_chapters(book_id, chapters)
        if not start_uid:
            try:
                prog = await client.get_progress(book_id)
                bprog = prog.get("book") if isinstance(prog, dict) else None
                if isinstance(bprog, dict) and int(bprog.get("chapterUid") or 0) > 0:
                    start_uid = int(bprog["chapterUid"])
                    start_offset = max(0, int(bprog.get("chapterOffset") or 0))
            except Exception:
                pass
        pos = 0
        for i, c in enumerate(chapters):
            if int(c.get("chapterUid") or 0) == start_uid:
                pos = i
                break
        cached = [b for b in await repo.list_books_cache() if str(b.get("book_id")) == str(book_id)]
        is_epub = bool(cached and str(cached[0].get("format_str", "")).lower() == "epub")
        planner = ReadingProgressPlanner(chapters, {})
        uid = int(planner.chapters[min(pos, len(planner.chapters) - 1)].get("chapterUid") or 1)
        await self._ensure_chapter_text(client, planner, book_id, uid, is_epub, psvts, pclts)
        return planner, pos, start_offset, is_epub

    async def _notify(self, title: str, msg: str) -> None:
        cfg = await repo.get_settings_map()
        await send_push_notification(cfg.get("push_channel", ""), cfg.get("push_target", ""), title, msg)

    async def _execute_task(self, task_id: int, stop_ev: asyncio.Event) -> None:
        cur_task = asyncio.current_task()
        try:
            task = await repo.get_task(task_id)
            account = await repo.get_primary_account()
            if not task:
                return
            if not account:
                await repo.update_task(task_id, {"status": "paused_auth_expired", "last_error": "请先扫码登录微信读书账号"})
                return
            async with self._get_lock(account["id"]):
                task = await repo.get_task(task_id)
                if not task:
                    return
                if stop_ev.is_set():
                    await repo.update_task(task_id, {"status": "idle"})
                    return
                account = await repo.get_primary_account()
                if not account:
                    await repo.update_task(task_id, {"status": "paused_auth_expired", "last_error": "请先扫码登录微信读书账号"})
                    return
                log_id = await repo.create_run_log(task_id, account["id"], task["book_id"], task["book_title"])
                await repo.update_task(task_id, {"status": "running", "elapsed_seconds": 0, "last_run_at": repo.utc_now_iso(), "last_error": ""})
                elapsed, rounds, fails, final_status, err_msg = 0, 0, 0, "completed", ""
                target_sec = int(task["target_minutes"]) * 60
                profile = BrowserEnvProfile.from_dict(account["env_profile"])
                client = WeReadClient(
                    profile=profile,
                    cookies=account["cookies"],
                    wrpa_client=self.wrpa,
                    on_cookies_updated=lambda c, aid=account["id"]: repo.update_account_cookies(aid, c),
                )
                try:
                    now_sec = int(time.time())
                    psvts, pclts = encode_id(now_sec), encode_id(max(1, now_sec - 1))
                    planner, pos, off, is_epub = await self._prepare_planner(
                        client, task["book_id"], psvts, pclts,
                        int(task.get("current_chapter_uid") or 0),
                        int(task.get("current_offset") or 0),
                    )
                    pos, uid, idx, off, sm, pr = planner.build_step(pos, off)
                    try:
                        await client.report_read(task["book_id"], uid, idx, off, sm, pr, psvts, pclts, with_heartbeat=False)
                    except httpx.HTTPError:
                        await asyncio.sleep(2)
                        await client.report_read(task["book_id"], uid, idx, off, sm, pr, psvts, pclts, with_heartbeat=False)
                    while elapsed < target_sec and not stop_ev.is_set():
                        step_sec = random.randint(28, 33)
                        try:
                            await asyncio.wait_for(stop_ev.wait(), timeout=step_sec)
                            final_status = "stopped"
                            break
                        except asyncio.TimeoutError:
                            pass
                        cur_uid = int(planner.chapters[pos].get("chapterUid") or uid)
                        cur_words = max(int(planner.chapters[pos].get("wordCount") or 500), len(planner.chapter_texts.get(cur_uid, "")), 600)
                        await self._ensure_chapter_text(client, planner, task["book_id"], cur_uid, is_epub, psvts, pclts)
                        if off + 420 >= cur_words and pos + 1 < len(planner.chapters):
                            next_uid = int(planner.chapters[pos + 1].get("chapterUid") or (cur_uid + 1))
                            await self._ensure_chapter_text(client, planner, task["book_id"], next_uid, is_epub, psvts, pclts)
                        pos, uid, idx, off, sm, pr = planner.build_step(pos, off)
                        try:
                            res = await client.report_read(task["book_id"], uid, idx, off, sm, pr, psvts, pclts, with_heartbeat=True, rt_seconds=step_sec)
                        except (WeReadAuthError, WeReadCaptchaError):
                            raise
                        except httpx.HTTPError as net_exc:
                            res = {"errMsg": str(net_exc)}
                        if isinstance(res, dict) and res.get("succ") == 1:
                            elapsed += step_sec
                            rounds += 1
                            fails = 0
                            await asyncio.gather(
                                repo.update_task(task_id, {"elapsed_seconds": elapsed, "current_chapter_uid": uid, "current_chapter_idx": idx, "current_offset": off}),
                                repo.update_run_log_progress(log_id, elapsed, rounds),
                            )
                        else:
                            fails += 1
                            if fails >= 3:
                                raise RuntimeError("阅读上报连续 3 次未确认，请检查网络或重新扫码")
                            await asyncio.sleep(2)
                except (WeReadAuthError, WeReadCaptchaError) as exc:
                    final_status, err_msg = "paused_auth_expired", str(exc)
                    await repo.update_account_status(account["id"], "expired")
                    await self._notify("微信读书需要重新验证", f"任务《{task['book_title']}》已暂停: {exc}")
                except asyncio.CancelledError:
                    final_status, err_msg = "stopped", "任务已取消"
                    raise
                except Exception as exc:
                    final_status, err_msg = "failed", str(exc)
                finally:
                    await client.aclose()
                    await repo.update_run_log(log_id, elapsed, rounds, final_status, err_msg)
                    latest_task = await repo.get_task(task_id)
                    if latest_task:
                        upd: dict[str, Any] = {
                            "status": "idle" if final_status in ("completed", "stopped") else final_status,
                            "last_error": err_msg,
                        }
                        if latest_task.get("schedule_type") == "once" and final_status == "completed":
                            upd["enabled"] = 0
                        await repo.update_task(task_id, upd)
        finally:
            if self.running_tasks.get(task_id) is cur_task:
                self.running_tasks.pop(task_id, None)
            if self.stop_flags.get(task_id) is stop_ev:
                self.stop_flags.pop(task_id, None)
