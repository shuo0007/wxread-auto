from datetime import datetime

from app.services.activity_guard import SHANGHAI_TZ
from app.services.allocator_service import SMART_PRESETS, compute_effective_windows, plan_daily_allocations


def test_effective_windows_subtracts_dnd_cleanly():
    slots = [{"label": "全天", "start": "00:00", "end": "23:59", "enabled": True}]
    dnd = [{"label": "晚间免打扰", "start": "19:00", "end": "23:59", "enabled": True}]
    wins = compute_effective_windows(slots, dnd, after_minute=60)
    assert len(wins) == 1
    assert wins[0][0] == 60
    assert wins[0][1] == 19 * 60


def test_allocator_surplus_redistribution_and_manual_deduction():
    now_cn = datetime(2026, 5, 1, 0, 10, tzinfo=SHANGHAI_TZ)
    tasks = [
        # Book A only has 10,000 remaining words @ 4 wph => needs only 15 minutes
        {"id": 1, "book_id": "A", "book_title": "短书A", "enabled": 1, "in_smart_plan": 1, "words_per_hour": 4.0, "weight": 50, "priority": 1, "target_finish_days": 5, "progress_pct": 90.0},
        # Book B has 7,000,000 remaining words @ 4 wph => needs thousands of minutes
        {"id": 2, "book_id": "B", "book_title": "长书B", "enabled": 1, "in_smart_plan": 1, "words_per_hour": 4.0, "weight": 50, "priority": 2, "target_finish_days": 60, "progress_pct": 0.0},
    ]
    books_map = {
        "A": {"book_id": "A", "total_words": 100_000, "progress_pct": 90.0, "is_finished": 0},
        "B": {"book_id": "B", "total_words": 7_000_000, "progress_pct": 0.0, "is_finished": 0},
    }
    cfg = {
        "smart_strategy": "weighted",
        "smart_daily_budget_minutes": 180,
        "smart_daily_hard_cap_minutes": 360,
        "smart_slice_min_minutes": 20,
        "smart_slice_max_minutes": 45,
        "smart_slots": SMART_PRESETS["idle_mix"]["slots"],
        "count_manual_reading_toward_goal": True,
    }
    # User already read 60 min on phone -> remaining budget = 120 min
    plan = plan_daily_allocations(
        tasks, books_map, cfg, now_cn=now_cn, today_already_sec=3600,
        dnd_slots=SMART_PRESETS["idle_mix"]["dnd_slots"], seed=42,
    )
    assert plan["effective_remaining_budget_minutes"] == 120
    assert plan["allocated_minutes"] == 120
    a_min = sum(s["planned_minutes"] for s in plan["slices"] if s["task_id"] == 1)
    b_min = sum(s["planned_minutes"] for s in plan["slices"] if s["task_id"] == 2)
    # Book A capped at 15 min, surplus 105 min redistributed to Book B
    assert a_min == 15
    assert b_min == 105
    # All slices stay outside evening DND (19:00-23:59)
    assert all(s["end_minute"] <= 19 * 60 for s in plan["slices"])


def test_allocator_sequential_and_deadline_strategies():
    now_cn = datetime(2026, 5, 1, 0, 10, tzinfo=SHANGHAI_TZ)
    tasks = [
        {"id": 1, "book_id": "A", "book_title": "优先书1", "enabled": 1, "in_smart_plan": 1, "words_per_hour": 5.0, "weight": 10, "priority": 1, "target_finish_days": 10, "progress_pct": 0.0},
        {"id": 2, "book_id": "B", "book_title": "次优先书2", "enabled": 1, "in_smart_plan": 1, "words_per_hour": 5.0, "weight": 10, "priority": 2, "target_finish_days": 30, "progress_pct": 0.0},
    ]
    books_map = {
        "A": {"book_id": "A", "total_words": 2_000_000, "progress_pct": 0.0, "is_finished": 0},
        "B": {"book_id": "B", "total_words": 2_000_000, "progress_pct": 0.0, "is_finished": 0},
    }
    seq_plan = plan_daily_allocations(
        tasks, books_map,
        {"smart_strategy": "sequential", "smart_daily_budget_minutes": 120, "smart_slots": SMART_PRESETS["sleep_only"]["slots"]},
        now_cn=now_cn, dnd_slots=SMART_PRESETS["sleep_only"]["dnd_slots"], seed=7,
    )
    assert all(s["task_id"] == 1 for s in seq_plan["slices"])
    assert seq_plan["allocated_minutes"] == 120

    dl_plan = plan_daily_allocations(
        tasks, books_map,
        {"smart_strategy": "deadline", "smart_daily_budget_minutes": 120, "smart_slots": SMART_PRESETS["sleep_only"]["slots"]},
        now_cn=now_cn, dnd_slots=SMART_PRESETS["sleep_only"]["dnd_slots"], seed=7,
    )
    a_dl = sum(s["planned_minutes"] for s in dl_plan["slices"] if s["task_id"] == 1)
    b_dl = sum(s["planned_minutes"] for s in dl_plan["slices"] if s["task_id"] == 2)
    # Book A has tighter deadline (10d vs 30d), so gets ~3x daily time
    assert a_dl > b_dl * 2


def test_allocator_idle_random_includes_all_enabled_and_scatters_with_breaks():
    now_cn = datetime(2026, 5, 1, 0, 10, tzinfo=SHANGHAI_TZ)
    tasks = [
        {"id": 1, "book_id": "A", "book_title": "随机书A", "enabled": 1, "in_smart_plan": 0, "target_minutes": 180, "words_per_hour": 4.0, "progress_pct": 10.0},
        {"id": 2, "book_id": "B", "book_title": "随机书B", "enabled": 1, "in_smart_plan": 0, "target_minutes": 120, "words_per_hour": 5.0, "progress_pct": 20.0},
        {"id": 3, "book_id": "C", "book_title": "已读完书C", "enabled": 1, "in_smart_plan": 1, "target_minutes": 120, "words_per_hour": 5.0, "progress_pct": 100.0},
    ]
    books_map = {
        "A": {"book_id": "A", "total_words": 5_000_000, "progress_pct": 10.0, "is_finished": 0},
        "B": {"book_id": "B", "total_words": 3_000_000, "progress_pct": 20.0, "is_finished": 0},
        "C": {"book_id": "C", "total_words": 1_000_000, "progress_pct": 100.0, "is_finished": 1},
    }
    plan = plan_daily_allocations(
        tasks,
        books_map,
        {
            "smart_strategy": "idle_random",
            "smart_daily_budget_minutes": 240,
            "smart_slots": SMART_PRESETS["idle_mix"]["slots"],
        },
        now_cn=now_cn,
        dnd_slots=SMART_PRESETS["idle_mix"]["dnd_slots"],
        seed=99,
    )
    assert plan["allocated_minutes"] == 240
    tids = {s["task_id"] for s in plan["slices"]}
    # Includes both A and B even though in_smart_plan=0, excludes finished C
    assert tids == {1, 2}
    # All slices stay outside evening DND (19:00-23:59)
    assert all(s["end_minute"] <= 19 * 60 for s in plan["slices"])
    # Consecutive slices inside the same window maintain >= 15 min break (no continuous marathon)
    slices = plan["slices"]
    for i in range(1, len(slices)):
        gap = slices[i]["start_minute"] - slices[i - 1]["end_minute"]
        assert gap >= 15
