from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import json
import time
from typing import Any

from ..core.config import settings
from ..core.event_bus import event_bus
from ..core.telemetry import telemetry
from ..core.weread_client import WeReadClient
from ..models import repository as repo
from .readdata_service import fetch_official_today_seconds

SHANGHAI_TZ = timezone(timedelta(hours=8))

DEFAULT_DND_SLOTS = [
    {"label": "晚间手读免打扰", "start": "19:00", "end": "23:59", "enabled": True},
]


@dataclass
class GuardDecision:
    allowed: bool
    code: str
    reason: str
    detected_book: str = ""
    retry_after_sec: int = 60
    source: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "allowed": self.allowed,
            "code": self.code,
            "reason": self.reason,
            "detected_book": self.detected_book,
            "retry_after_sec": self.retry_after_sec,
            "source": self.source,
        }


def _hhmm_to_min(hhmm: str) -> int:
    parts = str(hhmm or "00:00").strip().split(":")
    h = max(0, min(23, int(parts[0])))
    m = max(0, min(59, int(parts[1]) if len(parts) > 1 else 0))
    return h * 60 + m


def _in_time_range(now_min: int, start_hhmm: str, end_hhmm: str) -> bool:
    s = _hhmm_to_min(start_hhmm)
    e = _hhmm_to_min(end_hhmm)
    if s <= e:
        return s <= now_min <= e
    # Wraps across midnight, e.g. 22:00 - 01:00
    return now_min >= s or now_min <= e


def is_in_slot_list(now_cn: datetime, slots: list[dict[str, Any]]) -> tuple[bool, str]:
    now_min = now_cn.hour * 60 + now_cn.minute
    for sl in slots:
        if not sl or not sl.get("enabled", True):
            continue
        if _in_time_range(now_min, str(sl.get("start") or "00:00"), str(sl.get("end") or "00:00")):
            return True, str(sl.get("label") or f"{sl.get('start')}-{sl.get('end')}")
    return False, ""


class ActivityGuardService:
    """Phone-Always-Wins conflict guard: Android native mute + 3-signal cross-book probe + DND."""

    def __init__(self, scheduler: Any = None):
        self._scheduler = scheduler
        self._last_shelf_snapshot: dict[str, tuple[int, int]] = {}
        self._last_external_read_ts: float = 0.0
        self._last_external_book: str = ""
        self._last_idle_official_sec: int | None = None
        self._our_recent_writes: dict[str, float] = {}
        self._mute_source: str = ""

    def attach_scheduler(self, scheduler: Any) -> None:
        self._scheduler = scheduler

    def mark_our_report(self, book_id: str) -> None:
        self._our_recent_writes[str(book_id)] = time.time()

    async def get_config(self) -> dict[str, Any]:
        cfg = await repo.get_settings_map()
        dnd_raw = cfg.get("guard_dnd_slots_json")
        try:
            dnd_slots = json.loads(dnd_raw) if dnd_raw else list(DEFAULT_DND_SLOTS)
            if not isinstance(dnd_slots, list):
                dnd_slots = list(DEFAULT_DND_SLOTS)
        except Exception:
            dnd_slots = list(DEFAULT_DND_SLOTS)

        mute_until = cfg.get("guard_mute_until", "")
        muted = self._is_muted_str(mute_until)
        cooldown_min = max(2, min(60, int(cfg.get("guard_cooldown_minutes") or 10)))
        now = time.time()
        cooldown_rem = max(0, int(cooldown_min * 60 - (now - self._last_external_read_ts))) if self._last_external_read_ts > 0 else 0
        in_dnd, dnd_label = is_in_slot_list(datetime.now(SHANGHAI_TZ), dnd_slots)

        return {
            "guard_enabled": cfg.get("guard_enabled", "1") != "0",
            "guard_cooldown_minutes": cooldown_min,
            "guard_auto_resume": cfg.get("guard_auto_resume", "1") != "0",
            "guard_dnd_slots": dnd_slots,
            "count_manual_reading_toward_goal": cfg.get("count_manual_reading_toward_goal", "1") != "0",
            "muted": muted,
            "mute_until": mute_until if muted else "",
            "mute_source": self._mute_source if muted else "",
            "in_dnd": in_dnd,
            "dnd_label": dnd_label,
            "phone_active": cooldown_rem > 0,
            "cooldown_remaining_seconds": cooldown_rem,
            "last_phone_activity_at": cfg.get("guard_last_phone_activity_at", ""),
            "last_phone_book": self._last_external_book or cfg.get("guard_last_phone_book", ""),
        }

    async def save_config(self, updates: dict[str, Any]) -> dict[str, Any]:
        items: dict[str, str] = {}
        if "guard_enabled" in updates and updates["guard_enabled"] is not None:
            items["guard_enabled"] = "1" if updates["guard_enabled"] else "0"
        if "guard_cooldown_minutes" in updates and updates["guard_cooldown_minutes"] is not None:
            items["guard_cooldown_minutes"] = str(max(2, min(60, int(updates["guard_cooldown_minutes"]))))
        if "guard_auto_resume" in updates and updates["guard_auto_resume"] is not None:
            items["guard_auto_resume"] = "1" if updates["guard_auto_resume"] else "0"
        if "guard_dnd_slots" in updates and updates["guard_dnd_slots"] is not None:
            items["guard_dnd_slots_json"] = json.dumps(updates["guard_dnd_slots"], ensure_ascii=False)
        if "count_manual_reading_toward_goal" in updates and updates["count_manual_reading_toward_goal"] is not None:
            items["count_manual_reading_toward_goal"] = "1" if updates["count_manual_reading_toward_goal"] else "0"
        if items:
            await repo.save_settings_map(items)
        state = await self.get_config()
        event_bus.publish("guard_state", state)
        return state

    def _is_muted_str(self, mute_until: str) -> bool:
        val = str(mute_until or "").strip()
        if not val:
            return False
        if val == "forever":
            return True
        try:
            if val.endswith("Z"):
                val = val[:-1] + "+00:00"
            dt = datetime.fromisoformat(val)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=SHANGHAI_TZ)
            return datetime.now(SHANGHAI_TZ) < dt.astimezone(SHANGHAI_TZ)
        except Exception:
            return False

    async def set_mute(self, minutes: int = 0, source: str = "manual", book_title: str = "") -> dict[str, Any]:
        if minutes <= 0:
            mute_until = "forever"
        else:
            mute_until = (datetime.now(SHANGHAI_TZ) + timedelta(minutes=int(minutes))).isoformat()
        self._mute_source = str(source or "manual")
        items = {"guard_mute_until": mute_until}
        if book_title:
            self._last_external_book = str(book_title)
            items["guard_last_phone_book"] = str(book_title)
        if source in ("android_app", "tile"):
            self._last_external_read_ts = time.time()
            items["guard_last_phone_activity_at"] = datetime.now(SHANGHAI_TZ).strftime("%Y-%m-%d %H:%M:%S")
        await repo.save_settings_map(items)
        if self._scheduler is not None and hasattr(self._scheduler, "notify_guard_changed"):
            self._scheduler.notify_guard_changed(muted=True)
        state = await self.get_config()
        event_bus.publish("guard_state", state)
        return state

    async def resume_from_mute(self, source: str = "manual") -> dict[str, Any]:
        self._mute_source = ""
        await repo.save_settings_map({"guard_mute_until": ""})
        if source == "android_app_exit":
            self._last_external_read_ts = time.time()
        else:
            self._last_external_read_ts = 0.0
        if self._scheduler is not None and hasattr(self._scheduler, "notify_guard_changed"):
            self._scheduler.notify_guard_changed(muted=False)
        state = await self.get_config()
        event_bus.publish("guard_state", state)
        return state

    async def probe(
        self,
        client: WeReadClient | None,
        current_book_id: str = "",
        our_session_sent_sec: int = 0,
        session_base_official_sec: int | None = None,
        check_allowed_slots: list[dict[str, Any]] | None = None,
        manual_override: bool = False,
        now_cn: datetime | None = None,
    ) -> GuardDecision:
        t0 = time.perf_counter()
        cfg = await self.get_config()
        now_dt = now_cn or datetime.now(SHANGHAI_TZ)
        now_ts = time.time()
        cooldown_sec = int(cfg["guard_cooldown_minutes"]) * 60

        def _finish(dec: GuardDecision) -> GuardDecision:
            telemetry.record_guard_probe(dec.allowed, dec.code, dec.reason, dec.detected_book, (time.perf_counter() - t0) * 1000.0)
            return dec

        # 1. Manual or Android native foreground mute (highest priority, 0s overlap)
        if cfg["muted"]:
            src = cfg.get("mute_source") or "manual"
            if src == "android_app":
                msg = f"Android 客户端检测到正在使用微信读书，已静默避让"
            elif cfg["mute_until"] == "forever":
                msg = "已开启「我正在看书」全局静音避让（点击恢复挂机）"
            else:
                msg = f"已开启静音避让至 {cfg['mute_until'][11:16]}"
            return _finish(GuardDecision(False, "muted", msg, cfg.get("last_phone_book", ""), 30, src))

        # 2. Static DND & allowed schedule windows (skipped when user explicitly clicks immediate manual start)
        if not manual_override:
            in_dnd, dnd_lbl = is_in_slot_list(now_dt, cfg["guard_dnd_slots"])
            if in_dnd:
                return _finish(GuardDecision(False, "dnd_window", f"当前处于免打扰禁刷时段（{dnd_lbl}），等待结束", "", 60, "dnd"))
            if check_allowed_slots:
                enabled_slots = [s for s in check_allowed_slots if s and s.get("enabled", True)]
                if enabled_slots:
                    in_allow, _ = is_in_slot_list(now_dt, enabled_slots)
                    if not in_allow:
                        return _finish(GuardDecision(False, "outside_window", "当前不在允许挂机时段内，等待下一窗口", "", 60, "window"))

        # 3. Dynamic 3-signal phone activity detection
        if cfg["guard_enabled"] and client is not None:
            detected_ts = 0.0
            detected_book = ""
            detected_src = ""

            # Signal A: Primary cross-book shelf progress scan (catches ANY other book on shelf)
            try:
                light = await client.fetch_shelf_progress_light()
                titles = light.get("bookTitles") or {}
                for item in light.get("bookProgress") or []:
                    bid = str(item.get("bookId") or "")
                    if not bid:
                        continue
                    ut = int(item.get("updateTime") or 0)
                    rt = int(item.get("readingTime") or 0)
                    prev_ut, prev_rt = self._last_shelf_snapshot.get(bid, (0, 0))
                    self._last_shelf_snapshot[bid] = (ut, rt)

                    if current_book_id and bid == str(current_book_id):
                        continue
                    # Ignore books we ourselves wrote within last 120s
                    our_ts = self._our_recent_writes.get(bid, 0.0)
                    if our_ts > 0 and abs(ut - our_ts) <= 120 and rt <= prev_rt + 45:
                        continue
                    is_recent = ut > 0 and (now_ts - ut) < cooldown_sec
                    grew_externally = prev_ut > 0 and (ut > prev_ut or rt > prev_rt) and (now_ts - max(ut, int(now_ts))) < cooldown_sec
                    if is_recent or grew_externally:
                        cand_ts = float(ut) if ut > 0 and ut <= now_ts + 60 else now_ts
                        if cand_ts > detected_ts:
                            detected_ts = cand_ts
                            detected_book = titles.get(bid) or f"书籍({bid})"
                            detected_src = "shelf_cross_book"
            except Exception:
                pass

            # Signal B: Same-book appId fingerprint check (from WeRead official 9.cfa7f14d.js)
            if current_book_id:
                try:
                    prog = await client.get_progress(current_book_id)
                    bprog = prog.get("book") if isinstance(prog, dict) else None
                    if isinstance(bprog, dict):
                        c_app = str(bprog.get("appId") or "")
                        c_ut = int(bprog.get("updateTime") or 0)
                        if c_app and c_app != client.profile.app_id and c_ut > 0 and (now_ts - c_ut) < cooldown_sec:
                            if float(c_ut) > detected_ts:
                                detected_ts = float(c_ut)
                                detected_book = str(bprog.get("title") or f"当前书({current_book_id})")
                                detected_src = "same_book_appid"
                except Exception:
                    pass

            # Signal C: Off-shelf Skill official today reading delta
            try:
                raw_cfg = await repo.get_settings_map()
                api_key = raw_cfg.get("weread_api_key") or settings.weread_api_key
                if api_key:
                    official_today = await fetch_official_today_seconds(api_key)
                    if official_today is not None:
                        if session_base_official_sec is not None:
                            delta_official = official_today - session_base_official_sec
                            if delta_official >= (our_session_sent_sec + 25):
                                if now_ts > detected_ts:
                                    detected_ts = now_ts
                                    detected_book = detected_book or "手机端在读书目"
                                    detected_src = "skill_delta_running"
                        else:
                            if self._last_idle_official_sec is not None and official_today >= self._last_idle_official_sec + 15:
                                if now_ts > detected_ts:
                                    detected_ts = now_ts
                                    detected_book = detected_book or "手机端在读书目"
                                    detected_src = "skill_delta_idle"
                            self._last_idle_official_sec = official_today
            except Exception:
                pass

            if detected_ts > self._last_external_read_ts:
                self._last_external_read_ts = detected_ts
                self._last_external_book = detected_book
                await repo.save_settings_map({
                    "guard_last_phone_activity_at": datetime.fromtimestamp(detected_ts, SHANGHAI_TZ).strftime("%Y-%m-%d %H:%M:%S"),
                    "guard_last_phone_book": detected_book,
                })
                event_bus.publish("guard_state", await self.get_config())

            if self._last_external_read_ts > 0 and (now_ts - self._last_external_read_ts) < cooldown_sec:
                rem_sec = max(1, int(cooldown_sec - (now_ts - self._last_external_read_ts)))
                rem_min = max(1, (rem_sec + 59) // 60)
                book_lbl = self._last_external_book or "其他书籍"
                return _finish(GuardDecision(
                    False,
                    "phone_reading",
                    f"检测到手机正在阅读《{book_lbl}》，已自动避让（静默冷却剩余约 {rem_min} 分钟）",
                    book_lbl,
                    min(60, rem_sec),
                    detected_src or "cooldown",
                ))

        return _finish(GuardDecision(True, "ok", "手机空闲，允许执行", "", 0, "ok"))
