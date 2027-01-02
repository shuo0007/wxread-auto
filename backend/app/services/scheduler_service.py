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

from ..core.client_registry import client_registry
from ..core.config import settings
from ..core.crypto import encode_id
from ..core.event_bus import event_bus
from ..core.weread_client import WeReadAuthError, WeReadCaptchaError, WeReadClient
from ..core.wrpa_client import WrpaClient
from ..models import repository as repo
from .activity_guard import ActivityGuardService, SHANGHAI_TZ
from .allocator_service import TimeAllocatorService
from .progress_engine import BookProgressEngine, DEFAULT_WPH
from .push_service import send_push_notification
from .readdata_service import fetch_official_today_seconds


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


class ReadingProgressPlanner(BookProgressEngine):
    """Backwards-compatible wrapper over BookProgressEngine preserving build_step()."""

    def build_step(self, chap_idx_pos: int, char_offset: int) -> tuple[int, int, int, int, str, int]:
        pos = max(0, min(chap_idx_pos, len(self.chapters) - 1))
        ch = self.chapters[pos]
        uid = int(ch.get("chapterUid") or 1)
        idx = int(ch.get("chapterIdx") or (pos + 1))
        words = max(1, int(ch.get("wordCount") or 500))
        prev_words = self.prefix_words[pos]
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
    """Single-account mutual-exclusion scheduler with Phone-First Guard, Speed Engine & Smart Allocator."""

    def __init__(self, wrpa_client: WrpaClient | None = None):
        self.scheduler = AsyncIOScheduler(
            timezone=SHANGHAI_TZ,
            job_defaults={"coalesce": True, "max_instances": 1, "misfire_grace_time": 300},
        )
        self.wrpa = wrpa_client or WrpaClient(settings.wrpa_url)
        self.guard = ActivityGuardService(self)
        self.allocator = TimeAllocatorService()
        self.account_locks: dict[int, asyncio.Lock] = {}
        self.running_tasks: dict[int, asyncio.Task] = {}
        self.stop_flags: dict[int, asyncio.Event] = {}
        self.jitter_events: dict[int, asyncio.Event] = {}
        self._guard_wake_events: set[asyncio.Event] = set()

    def _get_lock(self, account_id: int) -> asyncio.Lock:
        return self.account_locks.setdefault(account_id, asyncio.Lock())

    def _cancel_jitter(self, task_id: int) -> None:
        ev = self.jitter_events.pop(task_id, None)
        if ev:
            ev.set()

    def notify_guard_changed(self, muted: bool = False) -> None:
        for ev in list(self._guard_wake_events):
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
        for ev in list(self._guard_wake_events):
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
        self.scheduler.add_job(
            self._daily_smart_plan_refresh_job,
            trigger=CronTrigger(hour=0, minute=5, timezone=SHANGHAI_TZ),
            id="sys_daily_plan_refresh",
            replace_existing=True,
        )
        await self.sync_allocation_jobs()

    async def sync_allocation_jobs(self) -> None:
        for job in list(self.scheduler.get_jobs()):
            if job.id.startswith("alloc_slice_"):
                job.remove()
        smart_cfg = await self.allocator.get_smart_config()
        if not smart_cfg.get("smart_plan_enabled"):
            return
        now = datetime.now(SHANGHAI_TZ)
        for sl in await repo.list_daily_allocations(repo.cn_today_str()):
            if sl.get("status") != "pending":
                continue
            try:
                dt = parse_run_at_shanghai(sl["planned_start_at"])
            except Exception:
                continue
            if dt <= now - timedelta(minutes=15):
                continue
            run_dt = dt if dt > now else (now + timedelta(seconds=5))
            self.scheduler.add_job(
                self._allocation_entry,
                trigger=DateTrigger(run_date=run_dt, timezone=SHANGHAI_TZ),
                id=f"alloc_slice_{sl['id']}",
                args=[int(sl["id"])],
                replace_existing=True,
            )

    async def _daily_smart_plan_refresh_job(self) -> None:
        try:
            await self.allocator.rebuild_today_plan(scheduler=self)
        except Exception:
            pass

    async def _allocation_entry(self, slice_id: int) -> None:
        sl = await repo.get_daily_allocation(slice_id)
        if not sl or sl.get("status") != "pending":
            return
        smart_cfg = await self.allocator.get_smart_config()
        if not smart_cfg.get("smart_plan_enabled"):
            return
        trigger_src = "idle_random" if smart_cfg.get("smart_strategy") == "idle_random" else "smart_slice"
        await self.start_task_now(
            int(sl["task_id"]),
            override_target_minutes=int(sl["planned_minutes"]),
            allocation_id=int(sl["id"]),
            manual_trigger=False,
            trigger_source=trigger_src,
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
            client = await client_registry.get_client(latest, self.wrpa)
            state = await client.renew_cookie_state("/web/shelf")
            if state == "ok":
                await repo.update_account_cookies(latest["id"], client.cookies, "valid")
            elif state == "expired":
                await repo.update_account_cookies(latest["id"], client.cookies, "expired")
                await self._notify("微信读书登录态提醒", "后台自动续期失败，请尽快重新扫码登录")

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
        await self.start_task_now(
            task_id,
            manual_trigger=False,
            trigger_source=str(task.get("schedule_type") or "daily"),
        )

    async def start_task_now(
        self,
        task_id: int,
        override_target_minutes: int | None = None,
        allocation_id: int | None = None,
        manual_trigger: bool = True,
        trigger_source: str = "manual",
    ) -> bool:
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
            event_bus.publish("task_update", {"task_id": task_id, "status": "queued"})
        stop_ev = asyncio.Event()
        self.stop_flags[task_id] = stop_ev
        bg = asyncio.create_task(
            self._execute_task(
                task_id,
                stop_ev,
                override_target_minutes=override_target_minutes,
                allocation_id=allocation_id,
                manual_trigger=manual_trigger,
                trigger_source=trigger_source,
            )
        )
        self.running_tasks[task_id] = bg
        return True

    async def stop_task(self, task_id: int) -> bool:
        had_jitter = task_id in self.jitter_events
        self._cancel_jitter(task_id)
        ev = self.stop_flags.get(task_id)
        running = self.running_tasks.get(task_id)
        if ev and running and not running.done():
            ev.set()
            for wev in list(self._guard_wake_events):
                wev.set()
            cur = await repo.get_task(task_id)
            if cur and cur.get("status") in ("running", "queued", "yielding"):
                new_st = "stopping" if cur.get("status") == "running" else "idle"
                await repo.update_task(task_id, {"status": new_st, "yield_remaining_seconds": 0})
                event_bus.publish("task_update", {"task_id": task_id, "status": new_st})
            return True
        if had_jitter:
            return True
        cur = await repo.get_task(task_id)
        if cur and cur.get("status") in ("running", "queued", "stopping", "yielding"):
            await repo.update_task(task_id, {"status": "idle", "yield_remaining_seconds": 0})
            event_bus.publish("task_update", {"task_id": task_id, "status": "idle"})
            return True
        return False

    async def _ensure_chapter_text(
        self, client: WeReadClient, planner: BookProgressEngine, book_id: str, uid: int, is_epub: bool, psvts: str, pclts: str
    ) -> None:
        if uid in planner.chapter_texts and planner.chapter_texts[uid]:
            return
        cached = await repo.get_cached_chapter_text(book_id, uid)
        if cached:
            planner.chapter_texts[uid] = cached
            planner.refresh_chapter_word_count(uid, cached)
            return
        try:
            txt = await client.fetch_chapter_text(book_id, uid, is_epub, psvts, pclts)
            if txt:
                planner.chapter_texts[uid] = txt
                planner.refresh_chapter_word_count(uid, txt)
                await repo.save_cached_chapter_text(book_id, uid, txt)
            else:
                planner.chapter_texts[uid] = ""
        except Exception:
            planner.chapter_texts[uid] = ""

    async def _prepare_planner(
        self,
        client: WeReadClient,
        book_id: str,
        psvts: str,
        pclts: str,
        start_uid: int,
        start_offset: int = 0,
        sync_mode: str = "cloud_latest",
    ) -> tuple[BookProgressEngine, int, int, bool]:
        chapters = await client.get_chapter_infos(book_id)
        if not chapters:
            chapters = [{"chapterUid": start_uid or 1, "chapterIdx": 1, "wordCount": 3000, "title": "第1章", "paid": 1}]
        await repo.save_book_chapters(book_id, chapters)
        cached = await repo.get_book_cache(book_id)
        book_total_words = int((cached or {}).get("total_words") or 0)
        if book_total_words <= 0 and hasattr(client, "get_book_info"):
            try:
                binfo = await client.get_book_info(book_id)
                book_total_words = int(binfo.get("totalWords") or 0)
                if book_total_words > 0:
                    await repo.update_book_progress_meta(book_id, total_words=book_total_words, chapter_count=len(chapters))
            except Exception:
                pass
        is_epub = bool(cached and str(cached.get("format_str", "")).lower() == "epub")
        planner = ReadingProgressPlanner(chapters, {}, book_total_words=book_total_words)

        cloud_prog: dict[str, Any] | None = None
        if sync_mode != "local_only" or not start_uid:
            try:
                cloud_prog = await client.get_progress(book_id)
            except Exception:
                cloud_prog = None

        pos, off = planner.resolve_start_position(
            sync_mode if start_uid else "force_cloud",
            cloud_prog,
            start_uid,
            start_offset,
        )
        uid = int(planner.chapters[min(pos, len(planner.chapters) - 1)].get("chapterUid") or 1)
        await self._ensure_chapter_text(client, planner, book_id, uid, is_epub, psvts, pclts)
        return planner, pos, off, is_epub

    async def _notify(self, title: str, msg: str) -> None:
        cfg = await repo.get_settings_map()
        await send_push_notification(cfg.get("push_channel", ""), cfg.get("push_target", ""), title, msg)

    async def _wait_with_interrupt(self, timeout_sec: float, stop_ev: asyncio.Event, wake_ev: asyncio.Event) -> str:
        """Wait up to timeout_sec; returns 'stop' | 'wake' | 'timeout'."""
        if stop_ev.is_set():
            return "stop"
        if wake_ev.is_set():
            wake_ev.clear()
            return "wake"
        t_stop = asyncio.create_task(stop_ev.wait())
        t_wake = asyncio.create_task(wake_ev.wait())
        try:
            done, pending = await asyncio.wait({t_stop, t_wake}, timeout=max(0.1, timeout_sec), return_when=asyncio.FIRST_COMPLETED)
            for p in pending:
                p.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            if stop_ev.is_set():
                return "stop"
            if wake_ev.is_set():
                wake_ev.clear()
                return "wake"
            return "timeout"
        except asyncio.CancelledError:
            t_stop.cancel()
            t_wake.cancel()
            raise

    async def _check_hard_cap_reached(self, session_elapsed: int, smart_cfg: dict[str, Any]) -> tuple[bool, str]:
        hard_cap_min = int(smart_cfg.get("smart_daily_hard_cap_minutes") or 0)
        if hard_cap_min <= 0:
            return False, ""
        raw_cfg = await repo.get_settings_map()
        api_key = raw_cfg.get("weread_api_key") or settings.weread_api_key
        official = await fetch_official_today_seconds(api_key) if api_key else None
        local = await repo.get_today_local_seconds()
        today_sec = max(official or 0, local)
        if today_sec >= hard_cap_min * 60:
            cap_h = hard_cap_min / 60.0
            cap_label = f"{int(cap_h)}h" if abs(cap_h - round(cap_h)) < 0.01 else f"{cap_h:.1f}h"
            return True, f"今日阅读已达每日安全上限 {cap_label}，已自动停止"
        return False, ""

    async def _find_next_queue_task(self, finished_task_id: int) -> int | None:
        tasks = await repo.list_tasks()
        books = {str(b["book_id"]): b for b in await repo.list_books_cache()}
        candidates = [
            t for t in tasks
            if int(t["id"]) != finished_task_id
            and t.get("enabled")
            and int((books.get(str(t["book_id"])) or {}).get("is_finished") or 0) == 0
            and float(t.get("progress_pct") or 0.0) < 100.0
        ]
        if not candidates:
            return None
        # Prefer smart-plan tasks by priority, then any enabled task
        candidates.sort(key=lambda t: (0 if t.get("in_smart_plan") else 1, int(t.get("priority") or 100), int(t["id"])))
        return int(candidates[0]["id"])

    async def _execute_task(
        self,
        task_id: int,
        stop_ev: asyncio.Event,
        override_target_minutes: int | None = None,
        allocation_id: int | None = None,
        manual_trigger: bool = True,
        trigger_source: str = "manual",
    ) -> None:
        cur_task = asyncio.current_task()
        wake_ev = asyncio.Event()
        self._guard_wake_events.add(wake_ev)
        next_to_start: int | None = None
        should_rebuild_plan = False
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
                    await repo.update_task(task_id, {"status": "idle", "yield_remaining_seconds": 0})
                    return
                account = await repo.get_primary_account()
                if not account:
                    await repo.update_task(task_id, {"status": "paused_auth_expired", "last_error": "请先扫码登录微信读书账号"})
                    return

                client = await client_registry.get_client(account, self.wrpa)
                smart_cfg = await self.allocator.get_smart_config()
                check_slots = smart_cfg["smart_slots"] if (allocation_id is not None or (not manual_trigger and task.get("in_smart_plan"))) else None
                target_minutes = int(override_target_minutes or task["target_minutes"])
                target_sec = max(60, target_minutes * 60)
                start_plan_date = repo.cn_today_str()

                # Pre-flight Phone-First Guard loop (0-overlap gate; waits peacefully for long phone sessions)
                while not stop_ev.is_set():
                    if allocation_id is not None and repo.cn_today_str() != start_plan_date:
                        await repo.update_daily_allocation(allocation_id, {"status": "skipped", "error_msg": "跨日已跳过"})
                        await repo.update_task(task_id, {"status": "idle", "yield_remaining_seconds": 0})
                        return
                    cap_hit, cap_reason = await self._check_hard_cap_reached(0, smart_cfg)
                    if cap_hit and not manual_trigger:
                        if allocation_id is not None:
                            await repo.update_daily_allocation(allocation_id, {"status": "skipped", "error_msg": cap_reason})
                            await repo.mark_pending_allocations_skipped(start_plan_date, cap_reason)
                        await repo.update_task(task_id, {"status": "idle", "last_error": cap_reason, "yield_remaining_seconds": 0})
                        return
                    decision = await self.guard.probe(
                        client=client,
                        current_book_id=str(task["book_id"]),
                        check_allowed_slots=check_slots,
                        manual_override=manual_trigger,
                    )
                    if decision.allowed:
                        break
                    await repo.update_task(task_id, {
                        "status": "yielding",
                        "last_error": decision.reason,
                        "yield_remaining_seconds": target_sec,
                    })
                    if allocation_id is not None:
                        await repo.update_daily_allocation(allocation_id, {"status": "yielding", "error_msg": decision.reason})
                    event_bus.publish("task_update", {"task_id": task_id, "status": "yielding", "reason": decision.reason})
                    res_w = await self._wait_with_interrupt(max(15, decision.retry_after_sec), stop_ev, wake_ev)
                    if res_w == "stop":
                        if allocation_id is not None:
                            await repo.update_daily_allocation(allocation_id, {"status": "cancelled", "error_msg": "用户取消"})
                        await repo.update_task(task_id, {"status": "idle", "last_error": "", "yield_remaining_seconds": 0})
                        return

                if stop_ev.is_set():
                    await repo.update_task(task_id, {"status": "idle", "yield_remaining_seconds": 0})
                    return

                wph = float(task.get("words_per_hour") or DEFAULT_WPH)
                sync_mode = str(task.get("progress_sync_mode") or "cloud_latest")
                start_chap_idx = int(task.get("current_chapter_idx") or 0)
                start_prog_pct = float(task.get("progress_pct") or 0.0)
                last_chap_idx = start_chap_idx
                last_chap_title = ""
                last_prog_pct = start_prog_pct

                log_id = await repo.create_run_log(
                    task_id,
                    account["id"],
                    task["book_id"],
                    task["book_title"],
                    start_chapter_idx=start_chap_idx,
                    start_progress_pct=start_prog_pct,
                    words_per_hour=wph,
                    trigger_source=trigger_source,
                )
                if allocation_id is not None:
                    await repo.update_daily_allocation(allocation_id, {"status": "running", "error_msg": ""})
                await repo.update_task(task_id, {
                    "status": "running",
                    "elapsed_seconds": 0,
                    "last_run_at": repo.utc_now_iso(),
                    "last_error": "",
                    "yield_remaining_seconds": 0,
                })
                event_bus.publish("task_update", {"task_id": task_id, "status": "running", "book_title": task["book_title"]})

                elapsed, rounds, fails, final_status, err_msg = 0, 0, 0, "completed", ""
                session_words = 0
                finished_book = False

                raw_cfg = await repo.get_settings_map()
                api_key = raw_cfg.get("weread_api_key") or settings.weread_api_key
                session_base_official = await fetch_official_today_seconds(api_key) if api_key else None

                try:
                    now_sec = int(time.time())
                    psvts, pclts = encode_id(now_sec), encode_id(max(1, now_sec - 1))
                    planner, pos, off, is_epub = await self._prepare_planner(
                        client,
                        task["book_id"],
                        psvts,
                        pclts,
                        int(task.get("current_chapter_uid") or 0),
                        int(task.get("current_offset") or 0),
                        sync_mode=sync_mode,
                    )
                    init_step = planner.advance_step(pos, off, step_sec=5, words_per_hour=wph, jitter_factor=1.0)
                    pos, uid, idx, off = init_step.pos, init_step.chapter_uid, init_step.chapter_idx, init_step.offset
                    start_chap_idx = idx
                    start_prog_pct = init_step.progress_pct
                    last_chap_idx = idx
                    last_chap_title = str(planner.chapters[min(pos, len(planner.chapters) - 1)].get("title") or "")
                    last_prog_pct = init_step.progress_pct
                    await repo.update_run_log_progress(
                        log_id,
                        0,
                        0,
                        start_chapter_idx=start_chap_idx,
                        end_chapter_idx=last_chap_idx,
                        end_chapter_title=last_chap_title,
                        start_progress_pct=start_prog_pct,
                        end_progress_pct=last_prog_pct,
                        words_advanced=0,
                    )
                    self.guard.mark_our_report(task["book_id"])
                    try:
                        await client.report_read(task["book_id"], uid, idx, off, init_step.summary, init_step.pr_int, psvts, pclts, with_heartbeat=False)
                    except httpx.HTTPError:
                        await asyncio.sleep(2)
                        await client.report_read(task["book_id"], uid, idx, off, init_step.summary, init_step.pr_int, psvts, pclts, with_heartbeat=False)

                    while elapsed < target_sec and not stop_ev.is_set():
                        step_sec = random.randint(28, 33)
                        w_res = await self._wait_with_interrupt(step_sec, stop_ev, wake_ev)
                        if w_res == "stop":
                            final_status = "stopped"
                            break

                        # Check hard cap before sending heartbeat
                        if not manual_trigger:
                            cap_hit, cap_reason = await self._check_hard_cap_reached(elapsed, smart_cfg)
                            if cap_hit:
                                final_status = "completed"
                                err_msg = cap_reason
                                await repo.mark_pending_allocations_skipped(start_plan_date, cap_reason)
                                break

                        # Active Phone-First Yield Watchdog (every 2 rounds ~60s, or immediately on wake_ev!)
                        if w_res == "wake" or (rounds > 0 and rounds % 2 == 0):
                            dec = await self.guard.probe(
                                client=client,
                                current_book_id=str(task["book_id"]),
                                our_session_sent_sec=elapsed,
                                session_base_official_sec=session_base_official,
                                check_allowed_slots=check_slots,
                                manual_override=manual_trigger,
                            )
                            if not dec.allowed:
                                rem_sec = max(0, target_sec - elapsed)
                                await repo.update_task(task_id, {
                                    "status": "yielding",
                                    "last_error": dec.reason,
                                    "yield_remaining_seconds": rem_sec,
                                })
                                if allocation_id is not None:
                                    await repo.update_daily_allocation(allocation_id, {"status": "yielding", "actual_seconds": elapsed, "error_msg": dec.reason})
                                event_bus.publish("task_update", {"task_id": task_id, "status": "yielding", "reason": dec.reason, "remaining_seconds": rem_sec})
                                # Wait peacefully until phone stops reading + cooldown expires (no short abort!)
                                yielded_aborted = False
                                while not stop_ev.is_set():
                                    if allocation_id is not None and repo.cn_today_str() != start_plan_date:
                                        yielded_aborted = True
                                        final_status = "stopped"
                                        err_msg = "因跨日停止避让等待"
                                        break
                                    w2 = await self._wait_with_interrupt(max(15, dec.retry_after_sec), stop_ev, wake_ev)
                                    if w2 == "stop":
                                        yielded_aborted = True
                                        final_status = "stopped"
                                        break
                                    dec = await self.guard.probe(
                                        client=client,
                                        current_book_id=str(task["book_id"]),
                                        our_session_sent_sec=elapsed,
                                        session_base_official_sec=session_base_official,
                                        check_allowed_slots=check_slots,
                                        manual_override=manual_trigger,
                                    )
                                    if dec.allowed:
                                        break
                                if yielded_aborted or stop_ev.is_set():
                                    break
                                # Re-sync cloud progress after yielding so phone progress is never rolled back
                                planner, pos, off, is_epub = await self._prepare_planner(
                                    client, task["book_id"], psvts, pclts, uid, off, sync_mode=sync_mode
                                )
                                await repo.update_task(task_id, {"status": "running", "last_error": "", "yield_remaining_seconds": 0})
                                if allocation_id is not None:
                                    await repo.update_daily_allocation(allocation_id, {"status": "running", "error_msg": ""})
                                event_bus.publish("task_update", {"task_id": task_id, "status": "running"})
                                continue

                        # Prefetch current + upcoming chapter text from L1/L2 cache or WeRead
                        cur_uid = int(planner.chapters[pos].get("chapterUid") or uid)
                        await self._ensure_chapter_text(client, planner, task["book_id"], cur_uid, is_epub, psvts, pclts)
                        est_step_words = int((wph * 10000.0 / 3600.0) * step_sec * 1.15)
                        if off + est_step_words >= planner.chapter_words[pos] and pos + 1 < len(planner.chapters):
                            next_uid = int(planner.chapters[pos + 1].get("chapterUid") or (cur_uid + 1))
                            await self._ensure_chapter_text(client, planner, task["book_id"], next_uid, is_epub, psvts, pclts)

                        step = planner.advance_step(pos, off, step_sec=step_sec, words_per_hour=wph)
                        pos, uid, idx, off = step.pos, step.chapter_uid, step.chapter_idx, step.offset
                        if uid not in planner.chapter_texts:
                            await self._ensure_chapter_text(client, planner, task["book_id"], uid, is_epub, psvts, pclts)

                        self.guard.mark_our_report(task["book_id"])
                        try:
                            res = await client.report_read(
                                task["book_id"], uid, idx, off, step.summary, step.pr_int,
                                psvts, pclts, with_heartbeat=True, rt_seconds=step_sec,
                            )
                        except (WeReadAuthError, WeReadCaptchaError):
                            raise
                        except httpx.HTTPError as net_exc:
                            res = {"errMsg": str(net_exc)}

                        if isinstance(res, dict) and res.get("succ") == 1:
                            elapsed += step_sec
                            rounds += 1
                            fails = 0
                            session_words += step.words_advanced
                            last_chap_idx = idx
                            last_chap_title = str(planner.chapters[min(pos, len(planner.chapters) - 1)].get("title") or "")
                            last_prog_pct = step.progress_pct
                            total_words_read = int(task.get("words_read_total") or 0) + session_words
                            tasks_db_ops = [
                                repo.update_task(task_id, {
                                    "elapsed_seconds": elapsed,
                                    "current_chapter_uid": uid,
                                    "current_chapter_idx": idx,
                                    "current_offset": off,
                                    "words_read_total": total_words_read,
                                    "progress_pct": step.progress_pct,
                                }),
                                repo.update_book_progress_meta(
                                    task["book_id"],
                                    total_words=planner.total_words,
                                    chapter_count=len(planner.chapters),
                                    progress=step.pr_int,
                                    progress_pct=step.progress_pct,
                                    current_chapter_uid=uid,
                                    current_chapter_idx=idx,
                                    current_offset=off,
                                    is_finished=1 if step.reached_book_end else None,
                                    add_reading_seconds=step_sec,
                                ),
                                repo.update_run_log_progress(
                                    log_id,
                                    elapsed,
                                    rounds,
                                    end_chapter_idx=last_chap_idx,
                                    end_chapter_title=last_chap_title,
                                    end_progress_pct=last_prog_pct,
                                    words_advanced=session_words,
                                ),
                            ]
                            if allocation_id is not None:
                                tasks_db_ops.append(repo.update_daily_allocation(allocation_id, {"actual_seconds": elapsed}))
                            await asyncio.gather(*tasks_db_ops)
                            event_bus.publish("dashboard_tick", {
                                "task_id": task_id,
                                "book_id": task["book_id"],
                                "elapsed_seconds": elapsed,
                                "session_words": session_words,
                                "progress_pct": step.progress_pct,
                                "current_chapter_idx": idx,
                                "words_per_hour": wph,
                            })

                            if step.reached_book_end:
                                finished_book = True
                                if int(task.get("auto_mark_finish", 1)) == 1:
                                    try:
                                        await client.mark_book_finish(task["book_id"], cancel=False)
                                    except Exception:
                                        pass
                                await self._notify("书籍已读完 100%", f"《{task['book_title']}》已推进至 100% 完结")
                                action = str(task.get("on_finish_action") or "mark_stop")
                                if action == "loop_restart":
                                    pos, off = 0, 0
                                    finished_book = False
                                    continue
                                if action == "next_queue":
                                    next_to_start = await self._find_next_queue_task(task_id)
                                should_rebuild_plan = True
                                break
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
                    await repo.update_run_log(
                        log_id,
                        elapsed,
                        rounds,
                        final_status,
                        err_msg,
                        end_chapter_idx=last_chap_idx,
                        end_chapter_title=last_chap_title,
                        end_progress_pct=last_prog_pct,
                        words_advanced=session_words,
                    )
                    if allocation_id is not None:
                        alloc_st = "completed" if final_status == "completed" else ("cancelled" if final_status == "stopped" else "failed")
                        await repo.update_daily_allocation(allocation_id, {"status": alloc_st, "actual_seconds": elapsed, "error_msg": err_msg})
                    latest_task = await repo.get_task(task_id)
                    if latest_task:
                        upd: dict[str, Any] = {
                            "status": "idle" if final_status in ("completed", "stopped") else final_status,
                            "last_error": err_msg,
                            "yield_remaining_seconds": 0,
                        }
                        if (latest_task.get("schedule_type") == "once" and final_status == "completed") or finished_book:
                            upd["enabled"] = 0
                        await repo.update_task(task_id, upd)
                        if upd.get("enabled") == 0:
                            self.schedule_task({**latest_task, "enabled": 0})
                    event_bus.publish("task_update", {"task_id": task_id, "status": final_status, "elapsed_seconds": elapsed})
        finally:
            self._guard_wake_events.discard(wake_ev)
            if self.running_tasks.get(task_id) is cur_task:
                self.running_tasks.pop(task_id, None)
            if self.stop_flags.get(task_id) is stop_ev:
                self.stop_flags.pop(task_id, None)

        if should_rebuild_plan:
            try:
                await self.allocator.rebuild_today_plan(scheduler=self)
            except Exception:
                pass
        if next_to_start is not None and not stop_ev.is_set():
            await self.start_task_now(next_to_start, manual_trigger=False, trigger_source="queue_next")
