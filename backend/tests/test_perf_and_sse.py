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
