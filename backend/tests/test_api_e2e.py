from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app, create_app


def test_panel_api_e2e_flow(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", str(tmp_path))
    monkeypatch.setattr(settings, "jwt_secret", "")
    desktop_app = create_app("desktop")
    with TestClient(app) as m_client, TestClient(desktop_app) as d_client:
        r_m = m_client.get("/")
        r_d = d_client.get("/")
        assert r_m.status_code == 200 and "移动端管理面板" in r_m.text
        assert r_d.status_code == 200 and "桌面端控制台" in r_d.text
        assert m_client.get("/desktop").status_code == 200 and "桌面端控制台" in m_client.get("/desktop").text
        assert d_client.get("/mobile").status_code == 200 and "移动端管理面板" in d_client.get("/mobile").text
        assert m_client.get("/api/health").json()["ok"] is True

        r_login = m_client.post("/api/panel/login", json={"password": settings.panel_password})
        assert r_login.status_code == 200
        hdr = {"Authorization": f"Bearer {r_login.json()['token']}"}

        # Desktop app shares identical DB, secret, and task data
        r_task = m_client.post("/api/tasks", headers=hdr, json={
            "book_id": "32088687", "book_title": "测试书目", "target_minutes": 45,
            "schedule_type": "daily", "cron_expr": "30 8 * * *", "jitter_minutes": 5,
        })
        assert r_task.status_code == 200
        tid = r_task.json()["task"]["id"]

        d_tasks = d_client.get("/api/tasks", headers=hdr).json()["tasks"]
        assert len(d_tasks) == 1 and d_tasks[0]["status_label"] == "空闲中" and d_tasks[0]["next_run_at"]
        assert d_client.post("/api/tasks/batch", headers=hdr, json={"enabled": False}).json()["updated"] == 1
        assert d_client.get("/api/stats/overview", headers=hdr).status_code == 200
        assert d_client.get("/api/logs/export", headers=hdr).status_code == 200
        assert d_client.delete("/api/logs", headers=hdr).status_code == 200

        for asset in (
            "/static/shared/status_i18n.js",
            "/static/shared/api_client.js",
            "/static/mobile/styles.css",
            "/static/mobile/ui_views.js",
            "/static/mobile/ui_modals.js",
            "/static/mobile/app.js",
            "/static/desktop/desktop.css",
            "/static/desktop/desktop_views.js",
            "/static/desktop/desktop_app.js",
        ):
            assert m_client.get(asset).status_code == 200
        assert m_client.delete(f"/api/tasks/{tid}", headers=hdr).status_code == 200
