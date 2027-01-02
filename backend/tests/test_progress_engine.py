import pytest

from app.services.progress_engine import BookProgressEngine, estimate_reading_plan


def test_estimate_700w_forward_and_reverse():
    # 7,000,000 words @ 4.0 wph -> 175.0h; @ 120m/day -> 88 days
    fwd = estimate_reading_plan(total_words=7_000_000, read_words=0, words_per_hour=4.0, daily_minutes=120)
    assert fwd["total_hours"] == 175.0
    assert fwd["remaining_hours"] == 175.0
    assert fwd["remaining_days"] == 88
    assert fwd["risk_level"] == "realistic"

    # Reverse: 7,000,000 words in 30 days @ 120m/day (60h total) -> 11.67 wph
    rev = estimate_reading_plan(total_words=7_000_000, read_words=0, target_finish_days=30, daily_minutes=120)
    assert rev["reverse_calculated"] is True
    assert abs(rev["words_per_hour"] - 11.67) <= 0.02
    assert rev["risk_level"] == "fast"
    assert rev["wph_exceeded_cap"] is False

    # Extreme reverse exceeding 50 wph cap gets clamped with warning flag
    cap = estimate_reading_plan(total_words=7_000_000, read_words=0, target_finish_days=3, daily_minutes=60)
    assert cap["words_per_hour"] == 50.0
    assert cap["wph_exceeded_cap"] is True
    assert cap["risk_level"] == "extreme"


def test_cross_chapter_rollover_and_empty_preface_skip():
    chapters = [
        {"chapterUid": 1, "chapterIdx": 1, "wordCount": 0, "title": "封面", "paid": 1},
        {"chapterUid": 2, "chapterIdx": 2, "wordCount": 0, "title": "目录", "paid": 1},
        {"chapterUid": 3, "chapterIdx": 3, "wordCount": 400, "title": "第一章", "paid": 1},
        {"chapterUid": 4, "chapterIdx": 4, "wordCount": 400, "title": "第二章", "paid": 1},
        {"chapterUid": 5, "chapterIdx": 5, "wordCount": 400, "title": "第三章", "paid": 1},
        {"chapterUid": 6, "chapterIdx": 6, "wordCount": 400, "title": "第四章", "paid": 1},
        {"chapterUid": 7, "chapterIdx": 7, "wordCount": 2000, "title": "第五章", "paid": 1},
    ]
    engine = BookProgressEngine(chapters, {})
    # High speed 50 wph -> ~4167 words per 30s heartbeat, capped at 3 content chapters
    step = engine.advance_step(0, 0, step_sec=30, words_per_hour=50.0, jitter_factor=1.0)
    assert step.chapters_crossed <= 3
    assert step.chapter_uid in (5, 6)
    assert step.reached_book_end is False
    assert 0 < step.progress_pct < 100.0


def test_reach_book_end_returns_100_percent():
    chapters = [
        {"chapterUid": 10, "chapterIdx": 1, "wordCount": 500, "title": "序章", "paid": 1},
        {"chapterUid": 11, "chapterIdx": 2, "wordCount": 500, "title": "终章", "paid": 1},
    ]
    engine = BookProgressEngine(chapters, {11: "这是全书的最后一章正文内容，用来验证抵达结尾时进度归百。"})
    step = engine.advance_step(1, 300, step_sec=30, words_per_hour=10.0, jitter_factor=1.0)
    assert step.reached_book_end is True
    assert step.pr_int == 100
    assert step.progress_pct == 100.0


def test_anti_rollback_sync_modes():
    chapters = [
        {"chapterUid": 1, "chapterIdx": 1, "wordCount": 2000, "title": "第一章", "paid": 1},
        {"chapterUid": 2, "chapterIdx": 2, "wordCount": 2000, "title": "第二章", "paid": 1},
        {"chapterUid": 3, "chapterIdx": 3, "wordCount": 2000, "title": "第三章", "paid": 1},
    ]
    engine = BookProgressEngine(chapters, {})
    cloud_ahead = {"book": {"chapterUid": 3, "chapterOffset": 500}}
    cloud_behind = {"book": {"chapterUid": 1, "chapterOffset": 100}}

    # cloud_latest picks whichever is further ahead
    assert engine.resolve_start_position("cloud_latest", cloud_ahead, local_uid=2, local_offset=300) == (2, 500)
    assert engine.resolve_start_position("cloud_latest", cloud_behind, local_uid=2, local_offset=300) == (1, 300)

    # force_cloud obeys cloud even if behind
    assert engine.resolve_start_position("force_cloud", cloud_behind, local_uid=2, local_offset=300) == (0, 100)

    # local_only obeys local even if cloud is ahead
    assert engine.resolve_start_position("local_only", cloud_ahead, local_uid=2, local_offset=300) == (1, 300)
