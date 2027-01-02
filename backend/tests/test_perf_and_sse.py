import sqlite3
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.event_bus import event_bus
from app.main import app


def test_v2_smart_plan_guard_estimate_telemetry_and_backup(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", str(tmp_path))
    monkeypatch.setattr(settings, "jwt_secret", "")

    with TestClient(app) as client:
        r_login = client.post("/api/panel/login", json={"password": settings.panel_password})
        assert r_login.status_code == 200
        token = r_login.json()["token"]
        hdr = {"Authorization": f"Bearer {token}"}

        # 1. Book bidirectional speed estimator
        est = client.post("/api/books/book700w/estimate", headers=hdr, json={
            "total_words": 7_000_000, "read_words": 0, "words_per_hour": 5.0, "daily_minutes": 120,
        })
        assert est.status_code == 200
        body = est.json()
        assert body["total_hours"] == 140.0
        assert body["remaining_days"] == 70

        # 2. Create smart-plan task with v2 fields
        r_task = client.post("/api/tasks", headers=hdr, json={
            "book_id": "book700w", "book_title": "七百万字巨著", "target_minutes": 60,
            "schedule_type": "manual", "words_per_hour": 6.0, "target_finish_days": 30,
            "in_smart_plan": True, "weight": 30, "priority": 1,
        })
        assert r_task.status_code == 200
        tid = r_task.json()["task"]["id"]
        assert r_task.json()["task"]["words_per_hour"] == 6.0
        assert r_task.json()["task"]["in_smart_plan"] == 1

        # 3. Smart Plan GET / PUT / preview / rebuild / today / skip
        sp_upd = client.put("/api/smart-plan", headers=hdr, json={
            "smart_plan_enabled": True,
            "smart_preset": "always_yield",
            "apply_preset_slots": True,
            "smart_strategy": "weighted",
            "smart_daily_budget_minutes": 90,
            "auto_rebuild": True,
        })
        assert sp_upd.status_code == 200
        sp_get = client.get("/api/smart-plan", headers=hdr)
        assert sp_get.status_code == 200
        assert sp_get.json()["smart_plan_enabled"] is True
        today_slices = client.get("/api/smart-plan/today", headers=hdr).json()["slices"]
        if today_slices:
            sk = client.post(f"/api/smart-plan/slices/{today_slices[0]['id']}/skip", headers=hdr)
            assert sk.status_code == 200
            assert sk.json()["slice"]["status"] == "skipped"

        # 4. Guard API: mute / probe / resume
        g_mute = client.post("/api/guard/mute", headers=hdr, json={"minutes": 30, "source": "manual"})
        assert g_mute.status_code == 200
        assert g_mute.json()["muted"] is True
        g_probe = client.post("/api/guard/probe", headers=hdr)
        assert g_probe.status_code == 200
        assert g_probe.json()["decision"]["allowed"] is False
        assert g_probe.json()["decision"]["code"] == "muted"
        g_res = client.post("/api/guard/resume", headers=hdr, json={"source": "manual"})
        assert g_res.status_code == 200
        assert g_res.json()["muted"] is False

        # 5. Dashboard includes v2 guard & split metrics
        dash = client.get("/api/dashboard", headers=hdr)
        assert dash.status_code == 200
        dj = dash.json()
        assert "guard" in dj and "smart_plan_today" in dj
        assert "auto_today_seconds" in dj and "manual_today_seconds" in dj

        # 6. Telemetry endpoint
        tel = client.get("/api/system/telemetry", headers=hdr)
        assert tel.status_code == 200
        tj = tel.json()
        assert "db" in tj and "p95_ms" in tj["db"]
        assert "wrpa" in tj and "p95_ms" in tj["wrpa"]
        assert "chapter_cache" in tj and "hit_rate_pct" in tj["chapter_cache"]

        # 7. Online SQLite hot backup downloads a valid SQLite DB containing our task
        bak = client.get("/api/system/backup", headers=hdr)
        assert bak.status_code == 200
        bak_path = tmp_path / "downloaded.db"
        bak_path.write_bytes(bak.content)
        con = sqlite3.connect(str(bak_path))
        try:
            row = con.execute("SELECT book_title FROM read_tasks WHERE id=?", (tid,)).fetchone()
            assert row is not None and row[0] == "七百万字巨著"
        finally:
            con.close()

        # 8. SSE /api/events rejects unauthorized, accepts valid token and delivers hello
        assert client.get("/api/events").status_code == 401
        with client.stream("GET", f"/api/events?token={token}&once=1") as resp:
            assert resp.status_code == 200
            lines = []
            for line in resp.iter_lines():
                lines.append(line)
                if line.startswith("data:"):
                    break
            assert any("event: hello" in l for l in lines)

        # EventBus publish sanity
        q = event_bus.subscribe()
        delivered = event_bus.publish("test_ev", {"x": 1})
        assert delivered >= 1
        assert q.get_nowait()["event"] == "test_ev"
        event_bus.unsubscribe(q)


def test_v31_analyze_mark_finish_book_detail_and_idle_random(tmp_path, monkeypatch):
    import asyncio
    from app.api import routes as api_routes
    from app.models import repository as repo

    monkeypatch.setattr(settings, "data_dir", str(tmp_path))
    monkeypatch.setattr(settings, "jwt_secret", "")

    class FakeClient:
        def __init__(self):
            self.marked = []

        async def get_book_info(self, book_id: str):
            return {"bookId": book_id, "title": "蛊真人", "totalWords": 7_337_000, "chapterSize": 2334, "finished": 0}

        async def get_chapter_infos(self, book_id: str):
            return [
                {"chapterUid": 1, "chapterIdx": 1, "title": "第一章", "wordCount": 3_000_000, "paid": 1},
                {"chapterUid": 2, "chapterIdx": 2, "title": "第二章", "wordCount": 4_337_000, "paid": 1},
            ]

        async def get_progress(self, book_id: str):
            return {"book": {"chapterUid": 1, "chapterIdx": 1, "chapterOffset": 440_220, "progress": 6, "updateTime": 1767300000, "readingTime": 18000}}

        async def mark_book_finish(self, book_id: str, cancel: bool = False):
            self.marked.append((book_id, cancel))
            return {"succ": 1}

    fake = FakeClient()

    async def fake_get_client(acct=None):
        a = acct or await repo.get_primary_account()
        return fake, a

    monkeypatch.setattr(api_routes, "_get_client_for_account", fake_get_client)
    monkeypatch.setattr(api_routes.client_registry, "get_client", lambda acct, wrpa: asyncio.sleep(0, result=fake))

    with TestClient(app) as client:
        r_login = client.post("/api/panel/login", json={"password": settings.panel_password})
        hdr = {"Authorization": f"Bearer {r_login.json()['token']}"}

        # Seed account + cached book + detailed run log
        async def _seed():
            aid = await repo.upsert_account("938976076", "测试书友", {"wr_vid": "938976076", "wr_skey": "abc"}, {"preset_id": "win11_edge_131"}, "valid")
            await repo.save_books_cache(aid, [{
                "bookId": "32088687",
                "title": "蛊真人",
                "author": "蛊真人",
                "cover": "https://example.com/c.jpg",
                "totalWords": 0,
                "progressInfo": {"progress": 6, "readingTime": 18000},
                "archives": ["网文"],
            }])
            return aid

        aid = asyncio.run(_seed())

        # 1. Regression test for analyze_book 500 TypeError bug + progress preservation
        r_an = client.post("/api/books/32088687/analyze", headers=hdr)
        assert r_an.status_code == 200
        aj = r_an.json()
        assert aj["total_words"] == 7_337_000
        assert aj["progress_pct"] >= 6.0
        assert aj["cloud_reading_time"] == 18000

        # 2. Create task & detailed run_log, verify /api/books/{id}/detail
        r_t = client.post("/api/tasks", headers=hdr, json={
            "book_id": "32088687", "book_title": "蛊真人", "target_minutes": 300,
            "schedule_type": "manual", "words_per_hour": 4.0, "in_smart_plan": False,
        })
        assert r_t.status_code == 200
        tid = r_t.json()["task"]["id"]

        async def _seed_log():
            lid = await repo.create_run_log(tid, aid, "32088687", "蛊真人", start_chapter_idx=120, start_progress_pct=6.0, words_per_hour=4.0, trigger_source="idle_random")
            await repo.update_run_log(lid, 18000, 600, "completed", "", end_chapter_idx=185, end_chapter_title="第一百八十五章", end_progress_pct=8.8, words_advanced=200000)

        asyncio.run(_seed_log())

        r_det = client.get("/api/books/32088687/detail", headers=hdr)
        assert r_det.status_code == 200
        dj = r_det.json()
        assert dj["book"]["total_words"] == 7_337_000
        assert dj["summary"]["total_seconds"] == 18000
        assert dj["summary"]["total_words_advanced"] == 200000
        assert len(dj["logs"]) == 1
        assert dj["logs"][0]["start_chapter_idx"] == 120
        assert dj["logs"][0]["end_chapter_idx"] == 185
        assert dj["logs"][0]["trigger_source_label"] == "空闲随机"

        # 3. Idle-random quick toggle API + dashboard progress_books & idle_random summary
        r_ir = client.post("/api/smart-plan/idle-random", headers=hdr, json={"enabled": True, "daily_hours": 4.0})
        assert r_ir.status_code == 200
        irj = r_ir.json()
        assert irj["enabled"] is True
        assert irj["daily_hours"] == 4.0
        assert irj["pool_books_count"] == 1

        r_dash = client.get("/api/dashboard", headers=hdr)
        assert r_dash.status_code == 200
        dashj = r_dash.json()
        assert dashj["idle_random"]["enabled"] is True
        assert len(dashj["progress_books"]) == 1
        assert dashj["progress_books"][0]["book_id"] == "32088687"
        assert dashj["progress_books"][0]["total_words"] == 7_337_000

        # 4. Long-press Mark Finished (official + local + disables task) and Unmark
        r_mf = client.post("/api/books/32088687/mark-finish", headers=hdr, json={"finished": True, "sync_official": True})
        assert r_mf.status_code == 200
        assert r_mf.json()["is_finished"] is True
        assert r_mf.json()["official_synced"] is True
        assert ("32088687", False) in fake.marked
        tasks_after = client.get("/api/tasks", headers=hdr).json()["tasks"]
        assert tasks_after[0]["enabled"] == 0 and tasks_after[0]["is_finished"] == 1

        r_un = client.post("/api/books/32088687/mark-finish", headers=hdr, json={"finished": False, "sync_official": True})
        assert r_un.status_code == 200
        assert r_un.json()["is_finished"] is False
        assert ("32088687", True) in fake.marked


def test_v33_login_rate_limit_batch_smart_and_skip_job_cleanup(tmp_path, monkeypatch):
    import asyncio
    from app.api import routes as api_routes
    from app.models import repository as repo

    monkeypatch.setattr(settings, "data_dir", str(tmp_path))

    with TestClient(app) as client:
        # 1. Login brute-force protection: 5 failures from same IP lock with 429 + Retry-After
        bad_hdr = {"X-Forwarded-For": "203.0.113.77"}
        for i in range(4):
            r = client.post("/api/panel/login", json={"password": "wrong"}, headers=bad_hdr)
            assert r.status_code == 401
        r5 = client.post("/api/panel/login", json={"password": "wrong"}, headers=bad_hdr)
        assert r5.status_code == 429
        assert int(r5.headers.get("Retry-After", "0")) > 0
        # Even right password from locked IP stays 429
        r6 = client.post("/api/panel/login", json={"password": settings.panel_password}, headers=bad_hdr)
        assert r6.status_code == 429

        # Different IP logs in cleanly
        good_hdr = {"X-Forwarded-For": "198.51.100.12"}
        r_ok = client.post("/api/panel/login", json={"password": settings.panel_password}, headers=good_hdr)
        assert r_ok.status_code == 200
        hdr = {"Authorization": f"Bearer {r_ok.json()['token']}"}

        # Telemetry surfaces blocked security count
        tel = client.get("/api/system/telemetry", headers=hdr).json()
        assert tel["security"]["login_blocked_count"] >= 2
        assert tel["security"]["locked_ips"] >= 1

        # 2. Seed books and batch-add to smart plan
        async def _seed_books():
            aid = await repo.upsert_account("1001", "书友", {"wr_vid": "1001", "wr_skey": "k"}, {"preset_id": "win11_edge_131"}, "valid")
            await repo.save_books_cache(aid, [
                {"bookId": "b1", "title": "书一", "author": "甲", "totalWords": 500000},
                {"bookId": "b2", "title": "书二", "author": "乙", "totalWords": 600000},
            ])
        asyncio.run(_seed_books())

        rb1 = client.post("/api/tasks/batch-add-smart", headers=hdr, json={"book_ids": ["b1", "b2"], "target_minutes": 60, "words_per_hour": 5.0})
        assert rb1.status_code == 200
        assert rb1.json()["created"] == 2 and rb1.json()["updated"] == 0
        # Idempotent second call updates rather than duplicating
        rb2 = client.post("/api/tasks/batch-add-smart", headers=hdr, json={"book_ids": ["b1", "b2"]})
        assert rb2.status_code == 200
        assert rb2.json()["created"] == 0 and rb2.json()["updated"] == 2
        tasks = client.get("/api/tasks", headers=hdr).json()["tasks"]
        assert len(tasks) == 2 and all(t["in_smart_plan"] == 1 for t in tasks)

        # 3. Skip slice cleanly removes alloc_slice_{id} job from APScheduler
        async def _seed_slice_and_job():
            created = await repo.replace_pending_allocations(repo.cn_today_str(), [{
                "task_id": tasks[0]["id"],
                "book_id": "b1",
                "book_title": "书一",
                "slot_label": "测试窗",
                "planned_start_at": "2099-01-02T23:50:00+08:00",
                "planned_minutes": 30,
                "planned_words": 20000,
                "start_minute": 1430,
                "end_minute": 1440,
            }])
            sid = created[0]["id"]
            if api_routes.scheduler_service:
                from apscheduler.triggers.date import DateTrigger
                from datetime import datetime, timedelta, timezone
                api_routes.scheduler_service.scheduler.add_job(
                    lambda: None,
                    trigger=DateTrigger(run_date=datetime.now(timezone.utc) + timedelta(hours=1)),
                    id=f"alloc_slice_{sid}",
                    replace_existing=True,
                )
            return sid

        sid = asyncio.run(_seed_slice_and_job())
        assert api_routes.scheduler_service.scheduler.get_job(f"alloc_slice_{sid}") is not None
        r_skip = client.post(f"/api/smart-plan/slices/{sid}/skip", headers=hdr)
        assert r_skip.status_code == 200
        assert api_routes.scheduler_service.scheduler.get_job(f"alloc_slice_{sid}") is None
