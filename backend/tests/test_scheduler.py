from app.services.scheduler_service import ReadingProgressPlanner


def test_progress_planner_advances_without_duplicates():
    chapters = [
        {"chapterUid": 1, "chapterIdx": 1, "wordCount": 700, "title": "第一章", "paid": 1},
        {"chapterUid": 2, "chapterIdx": 2, "wordCount": 900, "title": "第二章", "paid": 1},
    ]
    texts = {1: "甲" * 700, 2: "乙" * 900}
    planner = ReadingProgressPlanner(chapters, texts)
    pos, uid, idx, off, sm, pr = planner.build_step(0, 0)
    assert uid == 1 and off > 0 and len(sm) == 20 and pr > 0
    pos2, uid2, idx2, off2, sm2, pr2 = planner.build_step(pos, off)
    assert (uid2, off2) != (uid, off)
    # Force rollover to chapter 2
    pos3, uid3, idx3, off3, sm3, pr3 = planner.build_step(0, 680)
    assert pos3 == 1 and uid3 == 2 and off3 == 0 and sm3.startswith("乙")


def test_prepare_planner_auto_matches_cloud_progress(tmp_path, monkeypatch):
    import asyncio
    from app.core.config import settings
    from app.models.db import init_db
    from app.services.scheduler_service import SchedulerService

    monkeypatch.setattr(settings, "data_dir", str(tmp_path))

    class StubClient:
        async def get_chapter_infos(self, book_id):
            return [
                {"chapterUid": 10, "chapterIdx": 1, "wordCount": 1000, "title": "c1", "paid": 1},
                {"chapterUid": 25, "chapterIdx": 2, "wordCount": 1200, "title": "c2", "paid": 1},
            ]

        async def get_progress(self, book_id):
            return {"book": {"chapterUid": 25, "chapterOffset": 420}}

        async def fetch_chapter_text(self, book_id, uid, is_epub, psvts, pclts):
            return "真实章节文本" * 100

    async def run():
        await init_db()
        svc = SchedulerService()
        await svc.start()
        try:
            assert svc.scheduler.get_job("sys_cookie_renewal") is not None
            planner, pos, off, _ = await svc._prepare_planner(StubClient(), "b1", "ps", "pc", 0, 0)
            assert pos == 1 and off == 420 and 25 in planner.chapter_texts
        finally:
            await svc.shutdown()

    asyncio.run(run())


def test_effective_jwt_secret_persists_randomly(tmp_path, monkeypatch):
    import asyncio
    from app.core.config import settings
    from app.models.db import get_db

    monkeypatch.setattr(settings, "data_dir", str(tmp_path))
    monkeypatch.setattr(settings, "jwt_secret", "")
    s1 = settings.get_effective_jwt_secret()
    s2 = settings.get_effective_jwt_secret()
    assert len(s1) == 64 and s1 == s2

    async def check_wal():
        conn = await get_db()
        try:
            cur = await conn.execute("PRAGMA journal_mode;")
            mode = (await cur.fetchone())[0]
            assert str(mode).lower() == "wal"
        finally:
            await conn.close()

    asyncio.run(check_wal())


def test_scheduler_once_timezone_and_validation(tmp_path, monkeypatch):
    import asyncio
    from datetime import datetime, timedelta
    from app.core.config import settings
    from app.models.db import init_db
    from app.models import repository as repo
    from app.services.scheduler_service import SHANGHAI_TZ, SchedulerService, parse_run_at_shanghai, validate_schedule_config

    monkeypatch.setattr(settings, "data_dir", str(tmp_path))

    dt_naive = parse_run_at_shanghai("2026-12-30T21:00")
    dt_z = parse_run_at_shanghai("2026-12-30T13:00:00Z")
    assert dt_naive == dt_z and dt_naive.utcoffset() == timedelta(hours=8)

    for bad_args in (
        ("daily", "bad cron", "", True),
        ("once", "", "", True),
        ("once", "", "2020-01-01T08:00", True),
        ("unknown", "", "", True),
    ):
        try:
            validate_schedule_config(*bad_args)
            assert False, f"expected ValueError for {bad_args}"
        except ValueError:
            pass

    future_str = (datetime.now(SHANGHAI_TZ) + timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M")

    async def run():
        await init_db()
        svc = SchedulerService()
        await svc.start()
        try:
            assert svc.scheduler._job_defaults["misfire_grace_time"] == 300
            tid_past = await repo.create_task({
                "account_id": 1, "book_id": "b_past", "schedule_type": "once",
                "run_at": "2020-01-01T08:00", "enabled": True,
            })
            svc.schedule_task(await repo.get_task(tid_past))
            assert svc.scheduler.get_job(f"read_task_{tid_past}") is None

            tid_fut = await repo.create_task({
                "account_id": 1, "book_id": "b_fut", "schedule_type": "once",
                "run_at": future_str, "enabled": True,
            })
            svc.schedule_task(await repo.get_task(tid_fut))
            assert svc.get_next_run_iso(tid_fut) is not None
        finally:
            await svc.shutdown()

    asyncio.run(run())


def test_scheduler_queue_cancel_and_jitter_cancel(tmp_path, monkeypatch):
    import asyncio
    from app.core.config import settings
    from app.models.db import init_db
    from app.models import repository as repo
    from app.services.scheduler_service import SchedulerService

    monkeypatch.setattr(settings, "data_dir", str(tmp_path))

    async def run():
        await init_db()
        aid = await repo.upsert_account("1001", "书友", {"wr_vid": "1001", "wr_skey": "sk"}, {})
        tid_b = await repo.create_task({
            "account_id": aid, "book_id": "b2", "book_title": "B2",
            "schedule_type": "once", "run_at": "2027-01-01T08:00", "jitter_minutes": 10, "enabled": True,
        })
        svc = SchedulerService()
        await svc.start()
        try:
            # Hold account lock to simulate Task A actively running
            lock = svc._get_lock(aid)
            await lock.acquire()
            try:
                started = await svc.start_task_now(tid_b)
                assert started is True
                await asyncio.sleep(0.05)
                assert (await repo.get_task(tid_b))["status"] == "queued"
                # Cancel queued Task B before it starts
                stopped = await svc.stop_task(tid_b)
                assert stopped is True
            finally:
                lock.release()
            await asyncio.sleep(0.1)
            t_after = await repo.get_task(tid_b)
            assert t_after["status"] == "idle" and t_after["enabled"] == 1
            assert len(await repo.list_run_logs(10)) == 0

            # Verify disabling task cancels active jitter sleep immediately
            await repo.update_task(tid_b, {"enabled": 0})
            svc.jitter_events[tid_b] = asyncio.Event()
            svc.schedule_task(await repo.get_task(tid_b))
            assert tid_b not in svc.jitter_events
        finally:
            await svc.shutdown()

    asyncio.run(run())


def test_last_chapter_wraps_and_network_error_preserves_valid_account(tmp_path, monkeypatch):
    import asyncio
    import httpx
    from app.core.config import settings
    from app.models.db import init_db
    from app.models import repository as repo
    from app.services.scheduler_service import ReadingProgressPlanner, SchedulerService

    monkeypatch.setattr(settings, "data_dir", str(tmp_path))

    chapters = [{"chapterUid": 1, "chapterIdx": 1, "wordCount": 500, "title": "唯一章", "paid": 1}]
    planner = ReadingProgressPlanner(chapters, {1: "全文内容" * 160})
    pos, uid, idx, off, sm, pr = planner.build_step(0, 620)
    assert pos == 0 and uid == 1 and off == 0 and sm.startswith("全文内容")

    from app.core.weread_client import WeReadClient

    async def fake_timeout(self, method, path, **kwargs):
        raise httpx.ReadTimeout("temporary blip")

    monkeypatch.setattr(WeReadClient, "request_json", fake_timeout)

    async def run():
        await init_db()
        aid = await repo.upsert_account("2002", "书友2", {"wr_vid": "2002", "wr_skey": "sk"}, {}, "valid")
        svc = SchedulerService()
        await svc.start()
        try:
            await svc._auto_renew_cookies_job()
            acct = await repo.get_primary_account()
            assert acct["id"] == aid and acct["status"] == "valid"

            async def fake_expired(self, method, path, **kwargs):
                return {"errCode": -2012}

            monkeypatch.setattr(WeReadClient, "request_json", fake_expired)
            await svc._auto_renew_cookies_job()
            acct2 = await repo.get_primary_account()
            assert acct2["status"] == "expired"
        finally:
            await svc.shutdown()

    asyncio.run(run())
