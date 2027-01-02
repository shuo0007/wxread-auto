from datetime import datetime
import time
from types import SimpleNamespace
import pytest

from app.core.config import settings
from app.models.db import close_db_pools, init_db
from app.services.activity_guard import ActivityGuardService, SHANGHAI_TZ, is_in_slot_list


class FakeGuardClient:
    def __init__(self, app_id="wb182564874603h266381671", shelf_progress=None, book_titles=None, same_book_progress=None):
        self.profile = SimpleNamespace(app_id=app_id)
        self._shelf_progress = shelf_progress or []
        self._book_titles = book_titles or {}
        self._same_book_progress = same_book_progress or {}

    async def fetch_shelf_progress_light(self):
        return {"bookProgress": self._shelf_progress, "bookTitles": self._book_titles}

    async def get_progress(self, book_id: str):
        return self._same_book_progress


@pytest.mark.asyncio
async def test_guard_cross_book_detection_and_same_book_appid(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", str(tmp_path))
    await init_db()
    try:
        guard = ActivityGuardService()
        await guard.save_config({"guard_enabled": True, "guard_cooldown_minutes": 10, "guard_dnd_slots": []})
        now_ts = int(time.time())

        # Cross-book: currently auto-reading book A (100), phone just read book B (200) 60s ago
        client_cross = FakeGuardClient(
            shelf_progress=[
                {"bookId": "100", "updateTime": now_ts - 20, "readingTime": 500},
                {"bookId": "200", "updateTime": now_ts - 60, "readingTime": 1200},
            ],
            book_titles={"100": "自动刷的书", "200": "手机手读的书"},
        )
        dec = await guard.probe(client=client_cross, current_book_id="100")
        assert dec.allowed is False
        assert dec.code == "phone_reading"
        assert dec.detected_book == "手机手读的书"
        assert dec.source == "shelf_cross_book"

        # Same-book appId mismatch (phone read same book A with mobile appId)
        guard2 = ActivityGuardService()
        client_same = FakeGuardClient(
            shelf_progress=[],
            same_book_progress={"book": {"appId": "ios_mobile_client_xyz", "updateTime": now_ts - 30, "title": "同一本书"}},
        )
        dec2 = await guard2.probe(client=client_same, current_book_id="100")
        assert dec2.allowed is False
        assert dec2.code == "phone_reading"
        assert dec2.source == "same_book_appid"
    finally:
        await close_db_pools()


@pytest.mark.asyncio
async def test_guard_android_mute_and_dnd_and_manual_override(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", str(tmp_path))
    await init_db()
    try:
        guard = ActivityGuardService()
        await guard.save_config({
            "guard_enabled": True,
            "guard_cooldown_minutes": 10,
            "guard_dnd_slots": [{"label": "晚间免打扰", "start": "19:00", "end": "23:59", "enabled": True}],
        })

        # DND blocks scheduled auto-run at 20:30
        dt_evening = datetime(2026, 5, 1, 20, 30, tzinfo=SHANGHAI_TZ)
        dec_dnd = await guard.probe(client=None, manual_override=False, now_cn=dt_evening)
        assert dec_dnd.allowed is False
        assert dec_dnd.code == "dnd_window"

        # Manual override bypasses DND when not muted
        dec_override = await guard.probe(client=None, manual_override=True, now_cn=dt_evening)
        assert dec_override.allowed is True

        # Android foreground app mute blocks even manual_override
        st = await guard.set_mute(minutes=0, source="android_app", book_title="微信读书App")
        assert st["muted"] is True
        dec_mute = await guard.probe(client=None, manual_override=True, now_cn=dt_evening)
        assert dec_mute.allowed is False
        assert dec_mute.code == "muted"
        assert dec_mute.source == "android_app"

        # Android exit starts cooldown instead of immediately allowing
        st_exit = await guard.resume_from_mute(source="android_app_exit")
        assert st_exit["muted"] is False
        assert st_exit["phone_active"] is True
        assert st_exit["cooldown_remaining_seconds"] > 0

        # Manual resume clears cooldown immediately
        st_res = await guard.resume_from_mute(source="manual")
        assert st_res["muted"] is False
        assert st_res["phone_active"] is False
    finally:
        await close_db_pools()


def test_wrap_midnight_slot():
    slots = [{"label": "跨夜", "start": "23:00", "end": "01:30", "enabled": True}]
    assert is_in_slot_list(datetime(2026, 5, 1, 23, 30, tzinfo=SHANGHAI_TZ), slots)[0] is True
    assert is_in_slot_list(datetime(2026, 5, 2, 1, 0, tzinfo=SHANGHAI_TZ), slots)[0] is True
    assert is_in_slot_list(datetime(2026, 5, 2, 12, 0, tzinfo=SHANGHAI_TZ), slots)[0] is False
