from datetime import datetime, timedelta, timezone
import json
import math
import random
from typing import Any

from ..core.config import settings
from ..core.event_bus import event_bus
from ..models import repository as repo
from .activity_guard import DEFAULT_DND_SLOTS, SHANGHAI_TZ, _hhmm_to_min
from .progress_engine import DEFAULT_WPH, estimate_reading_plan
from .readdata_service import fetch_official_today_seconds

SMART_PRESETS: dict[str, dict[str, Any]] = {
    "idle_mix": {
        "name": "空闲穿插 + 晚间免打扰（推荐）",
        "desc": "夜间睡眠与白天工作间隙自动穿插刷读，晚间 19:00-23:59 强免打扰留给手机手读",
        "slots": [
            {"label": "夜间睡眠", "start": "00:30", "end": "07:30", "enabled": True},
            {"label": "上午空闲", "start": "09:30", "end": "11:30", "enabled": True},
            {"label": "下午空闲", "start": "14:00", "end": "17:30", "enabled": True},
        ],
        "dnd_slots": [
            {"label": "晚间手读免打扰", "start": "19:00", "end": "23:59", "enabled": True},
        ],
    },
    "sleep_only": {
        "name": "睡眠专属零冲突",
        "desc": "仅在凌晨 00:30-07:30 挂机刷书，白天与晚间彻底不自动触发",
        "slots": [
            {"label": "睡眠专属窗", "start": "00:30", "end": "07:30", "enabled": True},
        ],
        "dnd_slots": [
            {"label": "日间与晚间免打扰", "start": "07:31", "end": "23:59", "enabled": True},
        ],
    },
    "always_yield": {
        "name": "全天候见缝插针",
        "desc": "24 小时开放自动补刷，完全依赖手机在读守卫实时避让与冷却续刷",
        "slots": [
            {"label": "全天自动避让", "start": "00:00", "end": "23:59", "enabled": True},
        ],
        "dnd_slots": [],
    },
}


def _subtract_intervals(base: list[tuple[int, int]], cutouts: list[tuple[int, int]]) -> list[tuple[int, int]]:
    cur = list(base)
    for cs, ce in cutouts:
        nxt: list[tuple[int, int]] = []
        for bs, be in cur:
            if ce <= bs or cs >= be:
                nxt.append((bs, be))
            else:
                if cs > bs:
                    nxt.append((bs, cs))
                if ce < be:
                    nxt.append((ce, be))
        cur = nxt
    return [(s, e) for s, e in cur if e - s >= 5]


def _expand_slot(start_s: str, end_s: str) -> list[tuple[int, int]]:
    s = _hhmm_to_min(start_s)
    e = _hhmm_to_min(end_s)
    if s < e:
        return [(s, e)]
    if s > e:
        return [(0, e), (s, 1439)]
    return []


def compute_effective_windows(
    slots: list[dict[str, Any]],
    dnd_slots: list[dict[str, Any]],
    after_minute: int = 0,
) -> list[tuple[int, int, str]]:
    """Return sorted non-overlapping (start_min, end_min, label) windows after `after_minute`."""
    cutouts: list[tuple[int, int]] = []
    for d in dnd_slots or []:
        if d and d.get("enabled", True):
            cutouts.extend(_expand_slot(str(d.get("start") or "00:00"), str(d.get("end") or "00:00")))

    out: list[tuple[int, int, str]] = []
    for sl in slots or []:
        if not sl or not sl.get("enabled", True):
            continue
        lbl = str(sl.get("label") or f"{sl.get('start')}-{sl.get('end')}")
        pieces = _subtract_intervals(_expand_slot(str(sl.get("start") or "00:00"), str(sl.get("end") or "00:00")), cutouts)
        for s, e in pieces:
            eff_s = max(s, after_minute)
            if e - eff_s >= 5:
                out.append((eff_s, e, lbl))
    out.sort(key=lambda x: x[0])
    # Merge overlapping allowed windows safely
    merged: list[tuple[int, int, str]] = []
    for s, e, lbl in out:
        if merged and s <= merged[-1][1]:
            ps, pe, pl = merged[-1]
            merged[-1] = (ps, max(pe, e), pl)
        else:
            merged.append((s, e, lbl))
    return merged


def plan_daily_allocations(
    tasks: list[dict[str, Any]],
    books_map: dict[str, dict[str, Any]],
    config: dict[str, Any],
    now_cn: datetime | None = None,
    today_already_sec: int = 0,
    dnd_slots: list[dict[str, Any]] | None = None,
    seed: int | None = None,
) -> dict[str, Any]:
    """Pure multi-book daily budget allocator & humanized multi-slot slicer."""
    rng = random.Random(seed) if seed is not None else random.Random()
    now = now_cn or datetime.now(SHANGHAI_TZ)
    plan_date = now.date().isoformat()
    strategy = str(config.get("smart_strategy") or "deadline")
    daily_budget = max(15, int(config.get("smart_daily_budget_minutes") or 120))
    hard_cap = max(0, int(config.get("smart_daily_hard_cap_minutes") or 0))
    count_manual = bool(config.get("count_manual_reading_toward_goal", True))
    slice_min = max(10, int(config.get("smart_slice_min_minutes") or 20))
    slice_max = max(slice_min, int(config.get("smart_slice_max_minutes") or 45))
    slots = config.get("smart_slots") or SMART_PRESETS["idle_mix"]["slots"]
    eff_dnd = dnd_slots if dnd_slots is not None else DEFAULT_DND_SLOTS

    already_min = max(0, int(today_already_sec) // 60)
    eff_budget = max(0, daily_budget - already_min) if count_manual else daily_budget
    if hard_cap > 0:
        eff_budget = min(eff_budget, max(0, hard_cap - already_min))

    eligible: list[dict[str, Any]] = []
    for t in tasks:
        if not t.get("enabled"):
            continue
        if strategy != "idle_random" and not t.get("in_smart_plan"):
            continue
        b = books_map.get(str(t["book_id"])) or {}
        if int(b.get("is_finished") or 0) == 1 or float(t.get("progress_pct") or 0.0) >= 100.0:
            continue
        total_w = int(b.get("total_words") or 0)
        pct = max(float(t.get("progress_pct") or 0.0), float(b.get("progress_pct") or b.get("progress") or 0.0))
        read_w = int(round(total_w * min(100.0, pct) / 100.0)) if total_w > 0 else int(t.get("words_read_total") or 0)
        rem_w = max(0, total_w - read_w) if total_w > 0 else 0
        wph = max(0.3, min(50.0, float(t.get("words_per_hour") or DEFAULT_WPH)))
        if rem_w > 0:
            max_need_min = max(1, int(math.ceil((rem_w / 10000.0) / wph * 60.0)))
        else:
            max_need_min = max(15, int(t.get("target_minutes") or 60))
        eligible.append({
            "task": t,
            "total_words": total_w,
            "read_words": read_w,
            "remaining_words": rem_w,
            "wph": wph,
            "max_need_min": max_need_min,
            "weight": max(1, int(t.get("weight") or 10)),
            "priority": int(t.get("priority") or 100),
            "target_finish_days": max(0, int(t.get("target_finish_days") or 0)),
            "configured_minutes": max(15, int(t.get("target_minutes") or 60)),
        })

    # Step 1: Allocate budget minutes per book with per-book remaining cap & surplus redistribution
    alloc_by_tid: dict[int, int] = {int(e["task"]["id"]): 0 for e in eligible}
    rem_budget = eff_budget

    if eligible and rem_budget > 0:
        if strategy == "sequential":
            ordered = sorted(eligible, key=lambda x: (x["priority"], int(x["task"]["id"])))
            for e in ordered:
                if rem_budget <= 0:
                    break
                take = min(rem_budget, e["max_need_min"])
                alloc_by_tid[int(e["task"]["id"])] = take
                rem_budget -= take
        else:
            # deadline, weighted, or idle_random: iterative proportional allocation with cap + surplus roll
            active = list(eligible)
            rand_jitter = {int(e["task"]["id"]): rng.uniform(0.75, 1.25) for e in eligible}
            while active and rem_budget > 0:
                scores: list[tuple[dict[str, Any], float]] = []
                for e in active:
                    tid = int(e["task"]["id"])
                    if strategy == "idle_random":
                        score = max(10.0, float(e["configured_minutes"]) * rand_jitter[tid])
                    elif strategy == "deadline":
                        days = e["target_finish_days"] if e["target_finish_days"] > 0 else 14
                        score = max(1.0, e["max_need_min"] / float(days))
                    else:
                        score = float(e["weight"])
                    scores.append((e, score))
                total_score = sum(s for _, s in scores) or 1.0
                capped_any = False
                next_active: list[dict[str, Any]] = []
                assigned_round = 0
                for e, sc in scores:
                    tid = int(e["task"]["id"])
                    cap_left = e["max_need_min"] - alloc_by_tid[tid]
                    if cap_left <= 0:
                        continue
                    share = int(round(rem_budget * (sc / total_score)))
                    if share <= 0 and rem_budget > assigned_round:
                        share = 1
                    take = min(share, cap_left, rem_budget - assigned_round)
                    if take >= cap_left:
                        capped_any = True
                    else:
                        next_active.append(e)
                    alloc_by_tid[tid] += take
                    assigned_round += take
                rem_budget -= assigned_round
                if not capped_any or assigned_round == 0:
                    # Distribute tiny rounding remainder to first non-capped item
                    for e in next_active:
                        if rem_budget <= 0:
                            break
                        tid = int(e["task"]["id"])
                        cap_left = e["max_need_min"] - alloc_by_tid[tid]
                        if cap_left > 0:
                            extra = min(rem_budget, cap_left)
                            alloc_by_tid[tid] += extra
                            rem_budget -= extra
                    break
                active = next_active

    # Step 2: Split each book's allocated minutes into natural chunks & interleave
    eff_slice_min = max(25, slice_min) if strategy == "idle_random" else slice_min
    eff_slice_max = max(55, slice_max) if strategy == "idle_random" else slice_max
    book_chunks: list[list[dict[str, Any]]] = []
    ordered_for_chunks = sorted(eligible, key=lambda x: (x["priority"], int(x["task"]["id"])))
    if strategy == "idle_random":
        rng.shuffle(ordered_for_chunks)
    for e in ordered_for_chunks:
        tid = int(e["task"]["id"])
        mins = alloc_by_tid.get(tid, 0)
        if mins <= 0:
            continue
        chunks: list[dict[str, Any]] = []
        left = mins
        while left > 0:
            if left <= eff_slice_max:
                dur = left
            elif left < eff_slice_min * 2:
                dur = left // 2
            else:
                dur = rng.randint(eff_slice_min, eff_slice_max)
            planned_words = int(round((e["wph"] * 10000.0 / 60.0) * dur))
            chunks.append({
                "task_id": tid,
                "book_id": str(e["task"]["book_id"]),
                "book_title": str(e["task"]["book_title"]),
                "planned_minutes": dur,
                "planned_words": planned_words,
            })
            left -= dur
        if chunks:
            book_chunks.append(chunks)

    interleaved: list[dict[str, Any]] = []
    while any(book_chunks):
        if strategy == "idle_random":
            non_empty = [q for q in book_chunks if q]
            rng.shuffle(non_empty)
            for q in non_empty:
                interleaved.append(q.pop(0))
        else:
            for q in book_chunks:
                if q:
                    interleaved.append(q.pop(0))

    # Step 3: Pack interleaved slices into remaining allowed windows with natural breaks & jitter
    now_min = now.hour * 60 + now.minute + 1
    windows = compute_effective_windows(slots, eff_dnd, after_minute=now_min)
    slot_capacity = sum(e - s for s, e, _ in windows)

    # For idle_random, scatter chunks naturally across the entire available idle capacity
    # with mandatory 15-45 min breaks whenever capacity permits (avoiding continuous marathon brushing)
    total_chunk_mins = sum(c["planned_minutes"] for c in interleaved)
    spare_mins = max(0, slot_capacity - total_chunk_mins)
    avg_idle_gap = (spare_mins // max(1, len(interleaved) + 1)) if strategy == "idle_random" else 0

    slices: list[dict[str, Any]] = []
    w_idx = 0
    cursor = windows[0][0] if windows else 0
    first_in_window = True

    for ch in interleaved:
        dur = ch["planned_minutes"]
        placed = False
        while w_idx < len(windows):
            ws, we, wlbl = windows[w_idx]
            if cursor < ws:
                cursor = ws
                first_in_window = True
            if strategy == "idle_random":
                if first_in_window:
                    max_lead = min(25, max(5, avg_idle_gap))
                    gap = rng.randint(3, max(4, max_lead))
                else:
                    hi = min(45, max(20, avg_idle_gap + 10))
                    lo = min(15, hi)
                    gap = rng.randint(lo, max(lo, hi))
            else:
                gap = rng.randint(2, 6) if first_in_window else rng.randint(6, 14)
            # Only apply jitter gap if room allows; for idle_random never smash back-to-back if another window exists
            if cursor + gap + dur <= we:
                start_m = cursor + gap
            elif strategy == "idle_random" and not first_in_window:
                if cursor + 15 + dur <= we:
                    start_m = cursor + 15
                elif w_idx + 1 < len(windows):
                    w_idx += 1
                    first_in_window = True
                    cursor = windows[w_idx][0]
                    continue
                else:
                    start_m = cursor
            else:
                start_m = cursor
            if start_m + dur <= we:
                start_dt = datetime(now.year, now.month, now.day, start_m // 60, start_m % 60, tzinfo=SHANGHAI_TZ)
                slices.append({
                    **ch,
                    "slot_label": wlbl,
                    "planned_start_at": start_dt.isoformat(),
                    "start_minute": start_m,
                    "end_minute": start_m + dur,
                })
                cursor = start_m + dur
                first_in_window = False
                placed = True
                break
            # Try fitting a trimmed partial slice if >= 10 minutes remain in current window
            avail = we - cursor
            if avail >= 10 and avail < dur:
                start_dt = datetime(now.year, now.month, now.day, cursor // 60, cursor % 60, tzinfo=SHANGHAI_TZ)
                part_words = int(round(ch["planned_words"] * (avail / float(dur))))
                slices.append({
                    **ch,
                    "planned_minutes": avail,
                    "planned_words": part_words,
                    "slot_label": wlbl,
                    "planned_start_at": start_dt.isoformat(),
                    "start_minute": cursor,
                    "end_minute": we,
                })
                dur -= avail
                ch = {**ch, "planned_minutes": dur, "planned_words": max(0, ch["planned_words"] - part_words)}
            w_idx += 1
            first_in_window = True
            if w_idx < len(windows):
                cursor = windows[w_idx][0]
        if not placed:
            break

    allocated_minutes = sum(s["planned_minutes"] for s in slices)
    capacity_warning = ""
    if eligible and eff_budget > 0 and allocated_minutes < min(eff_budget, sum(e["max_need_min"] for e in eligible)):
        capacity_warning = (
            f"今日剩余可用作息窗口容量约 {slot_capacity / 60:.1f}h，"
            f"已安排 {allocated_minutes / 60:.1f}h（目标剩余 {eff_budget / 60:.1f}h）"
        )

    book_etas = []
    for e in eligible:
        tid = int(e["task"]["id"])
        today_min = sum(s["planned_minutes"] for s in slices if s["task_id"] == tid)
        est = estimate_reading_plan(
            total_words=e["total_words"],
            read_words=e["read_words"],
            words_per_hour=e["wph"],
            daily_minutes=max(15, today_min or alloc_by_tid.get(tid, 0) or int(e["task"].get("target_minutes") or 30)),
        )
        book_etas.append({
            "task_id": tid,
            "book_id": str(e["task"]["book_id"]),
            "book_title": str(e["task"]["book_title"]),
            "total_words": e["total_words"],
            "remaining_words": e["remaining_words"],
            "progress_pct": est["progress_pct"],
            "words_per_hour": e["wph"],
            "weight": e["weight"],
            "priority": e["priority"],
            "target_finish_days": e["target_finish_days"],
            "today_allocated_minutes": today_min,
            "remaining_hours": est["remaining_hours"],
            "remaining_days": est["remaining_days"],
            "eta_date": est["eta_date"],
        })

    return {
        "plan_date": plan_date,
        "strategy": strategy,
        "budget_minutes": daily_budget,
        "already_today_minutes": already_min,
        "effective_remaining_budget_minutes": eff_budget,
        "allocated_minutes": allocated_minutes,
        "slot_capacity_minutes": slot_capacity,
        "capacity_warning": capacity_warning,
        "effective_windows": [{"start_minute": s, "end_minute": e, "label": l} for s, e, l in windows],
        "slices": slices,
        "book_etas": book_etas,
    }


class TimeAllocatorService:
    """Manages smart-plan settings and daily allocation rebuilding."""

    async def get_smart_config(self) -> dict[str, Any]:
        cfg = await repo.get_settings_map()
        preset_key = cfg.get("smart_preset") or "idle_mix"
        if preset_key not in SMART_PRESETS:
            preset_key = "idle_mix"
        slots_raw = cfg.get("smart_slots_json")
        try:
            slots = json.loads(slots_raw) if slots_raw else list(SMART_PRESETS[preset_key]["slots"])
            if not isinstance(slots, list):
                slots = list(SMART_PRESETS[preset_key]["slots"])
        except Exception:
            slots = list(SMART_PRESETS[preset_key]["slots"])
        return {
            "smart_plan_enabled": cfg.get("smart_plan_enabled", "0") == "1",
            "smart_preset": preset_key,
            "smart_strategy": cfg.get("smart_strategy") or "deadline",
            "smart_daily_budget_minutes": max(15, min(1080, int(cfg.get("smart_daily_budget_minutes") or 120))),
            "smart_daily_hard_cap_minutes": max(0, min(1440, int(cfg.get("smart_daily_hard_cap_minutes") or 360))),
            "smart_slice_min_minutes": max(10, min(120, int(cfg.get("smart_slice_min_minutes") or 20))),
            "smart_slice_max_minutes": max(15, min(180, int(cfg.get("smart_slice_max_minutes") or 45))),
            "smart_slots": slots,
            "count_manual_reading_toward_goal": cfg.get("count_manual_reading_toward_goal", "1") != "0",
            "presets": {k: {"name": v["name"], "desc": v["desc"], "slots": v["slots"], "dnd_slots": v["dnd_slots"]} for k, v in SMART_PRESETS.items()},
        }

    async def save_smart_config(self, updates: dict[str, Any]) -> dict[str, Any]:
        items: dict[str, str] = {}
        preset_key = updates.get("smart_preset")
        if preset_key in SMART_PRESETS:
            items["smart_preset"] = str(preset_key)
            if "apply_preset_slots" in updates and updates["apply_preset_slots"]:
                items["smart_slots_json"] = json.dumps(SMART_PRESETS[preset_key]["slots"], ensure_ascii=False)
                items["guard_dnd_slots_json"] = json.dumps(SMART_PRESETS[preset_key]["dnd_slots"], ensure_ascii=False)
        if "smart_plan_enabled" in updates and updates["smart_plan_enabled"] is not None:
            items["smart_plan_enabled"] = "1" if updates["smart_plan_enabled"] else "0"
        if "smart_strategy" in updates and updates["smart_strategy"] in ("deadline", "weighted", "sequential", "idle_random"):
            items["smart_strategy"] = str(updates["smart_strategy"])
        if "smart_daily_budget_minutes" in updates and updates["smart_daily_budget_minutes"] is not None:
            items["smart_daily_budget_minutes"] = str(max(15, min(1080, int(updates["smart_daily_budget_minutes"]))))
        if "smart_daily_hard_cap_minutes" in updates and updates["smart_daily_hard_cap_minutes"] is not None:
            items["smart_daily_hard_cap_minutes"] = str(max(0, min(1440, int(updates["smart_daily_hard_cap_minutes"]))))
        if "smart_slice_min_minutes" in updates and updates["smart_slice_min_minutes"] is not None:
            items["smart_slice_min_minutes"] = str(max(10, min(120, int(updates["smart_slice_min_minutes"]))))
        if "smart_slice_max_minutes" in updates and updates["smart_slice_max_minutes"] is not None:
            items["smart_slice_max_minutes"] = str(max(15, min(180, int(updates["smart_slice_max_minutes"]))))
        if "smart_slots" in updates and updates["smart_slots"] is not None:
            items["smart_slots_json"] = json.dumps(updates["smart_slots"], ensure_ascii=False)
        if "count_manual_reading_toward_goal" in updates and updates["count_manual_reading_toward_goal"] is not None:
            items["count_manual_reading_toward_goal"] = "1" if updates["count_manual_reading_toward_goal"] else "0"
        if items:
            await repo.save_settings_map(items)
        return await self.get_smart_config()

    async def _today_already_seconds(self) -> int:
        cfg = await repo.get_settings_map()
        api_key = cfg.get("weread_api_key") or settings.weread_api_key
        official = await fetch_official_today_seconds(api_key) if api_key else None
        local = await repo.get_today_local_seconds()
        return max(official or 0, local)

    async def preview_today(self, override_cfg: dict[str, Any] | None = None, dnd_slots: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        smart_cfg = await self.get_smart_config()
        if override_cfg:
            smart_cfg.update({k: v for k, v in override_cfg.items() if v is not None})
        raw_settings = await repo.get_settings_map()
        if dnd_slots is None:
            try:
                dnd_slots = json.loads(raw_settings.get("guard_dnd_slots_json") or "") if raw_settings.get("guard_dnd_slots_json") else list(DEFAULT_DND_SLOTS)
            except Exception:
                dnd_slots = list(DEFAULT_DND_SLOTS)
        tasks = await repo.list_tasks()
        books = await repo.list_books_cache()
        books_map = {str(b["book_id"]): b for b in books}
        already_sec = await self._today_already_seconds()
        return plan_daily_allocations(tasks, books_map, smart_cfg, today_already_sec=already_sec, dnd_slots=dnd_slots)

    async def rebuild_today_plan(self, scheduler: Any = None, force: bool = False) -> dict[str, Any]:
        smart_cfg = await self.get_smart_config()
        today_str = repo.cn_today_str()
        if not smart_cfg["smart_plan_enabled"] and not force:
            await repo.replace_pending_allocations(today_str, [])
            if scheduler is not None and hasattr(scheduler, "sync_allocation_jobs"):
                await scheduler.sync_allocation_jobs()
            return {"plan_date": today_str, "slices": [], "book_etas": [], "enabled": False}
        plan = await self.preview_today()
        created = await repo.replace_pending_allocations(today_str, plan["slices"])
        all_today = await repo.list_daily_allocations(today_str)
        if scheduler is not None and hasattr(scheduler, "sync_allocation_jobs"):
            await scheduler.sync_allocation_jobs()
        out = {**plan, "created_count": len(created), "today_slices": all_today, "enabled": smart_cfg["smart_plan_enabled"]}
        event_bus.publish("slice_update", {"plan_date": today_str, "count": len(all_today)})
        return out
