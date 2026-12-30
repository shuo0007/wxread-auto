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
