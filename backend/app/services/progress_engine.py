from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import math
import random
from typing import Any

SHANGHAI_TZ = timezone(timedelta(hours=8))

MIN_WPH = 0.3
MAX_WPH = 50.0
DEFAULT_WPH = 4.0


@dataclass
class StepResult:
    pos: int
    chapter_uid: int
    chapter_idx: int
    offset: int
    summary: str
    pr_int: int
    progress_pct: float
    words_advanced: int
    reached_book_end: bool
    chapters_crossed: int


def classify_speed_risk(words_per_hour: float) -> tuple[str, str]:
    wph = float(words_per_hour)
    if wph <= 5.0:
        return "realistic", "拟真精读区间（最贴近真人阅读节奏）"
    if wph <= 12.0:
        return "fast", "高效速读区间（适合长篇网文推进）"
    return "extreme", "极速推进区间（高于常规速读，建议配合免打扰窗与每日上限使用）"


def estimate_reading_plan(
    total_words: int,
    read_words: int = 0,
    words_per_hour: float | None = None,
    target_finish_days: int | None = None,
    daily_minutes: int | None = None,
    target_total_hours: float | None = None,
) -> dict[str, Any]:
    """Bidirectional speed <-> duration/finish-days calculator (pure math, deterministic)."""
    total_w = max(0, int(total_words or 0))
    read_w = min(total_w, max(0, int(read_words or 0)))
    rem_w = max(0, total_w - read_w)
    daily_min = max(1, int(daily_minutes or 60))

    wph = float(words_per_hour) if words_per_hour is not None and words_per_hour > 0 else DEFAULT_WPH
    reverse_mode = False
    if target_total_hours is not None and target_total_hours > 0 and rem_w > 0:
        wph = (rem_w / 10000.0) / float(target_total_hours)
        reverse_mode = True
    elif target_finish_days is not None and target_finish_days > 0 and rem_w > 0:
        budget_hours = (int(target_finish_days) * daily_min) / 60.0
        if budget_hours > 0:
            wph = (rem_w / 10000.0) / budget_hours
            reverse_mode = True

    clamped_wph = round(max(MIN_WPH, min(MAX_WPH, wph)), 2)
    wph_exceeded_cap = wph > MAX_WPH
    total_hours = round((total_w / 10000.0) / clamped_wph, 2) if total_w > 0 else 0.0
    rem_hours = round((rem_w / 10000.0) / clamped_wph, 2) if rem_w > 0 else 0.0
    rem_minutes = int(math.ceil(rem_hours * 60.0)) if rem_w > 0 else 0
    rem_days = int(math.ceil(rem_minutes / float(daily_min))) if rem_minutes > 0 else 0
    eta_date = (datetime.now(SHANGHAI_TZ).date() + timedelta(days=rem_days)).isoformat() if rem_days > 0 else datetime.now(SHANGHAI_TZ).date().isoformat()
    words_per_hb = int(round((clamped_wph * 10000.0 / 3600.0) * 30.0))
    risk_level, risk_hint = classify_speed_risk(clamped_wph)
    progress_pct = round((100.0 * read_w / total_w), 2) if total_w > 0 else 0.0

    return {
        "total_words": total_w,
        "read_words": read_w,
        "remaining_words": rem_w,
        "progress_pct": progress_pct,
        "words_per_hour": clamped_wph,
        "wph_exceeded_cap": wph_exceeded_cap,
        "reverse_calculated": reverse_mode,
        "daily_minutes": daily_min,
        "total_hours": total_hours,
        "remaining_hours": rem_hours,
        "remaining_minutes": rem_minutes,
        "remaining_days": rem_days,
        "eta_date": eta_date,
        "words_per_heartbeat": words_per_hb,
        "risk_level": risk_level,
        "risk_hint": risk_hint,
    }


class BookProgressEngine:
    """Word-count aware O(1) prefix-sum progression engine with multi-chapter rollover."""

    def __init__(
        self,
        chapters: list[dict[str, Any]],
        chapter_texts: dict[int, str],
        book_total_words: int = 0,
    ):
        playable = [c for c in chapters if int(c.get("paid", 0)) == 1 or int(c.get("price", 0)) == 0] or chapters
        self.chapters = list(playable)
        self.chapter_texts = chapter_texts
        self._uid_to_pos: dict[int, int] = {}
        self.chapter_words: list[int] = []
        self._is_zero_meta: list[bool] = []

        raw_counts = [int(c.get("wordCount") or 0) for c in self.chapters]
        sum_raw = sum(raw_counts)
        fallback_avg = int(book_total_words // max(1, len(self.chapters))) if book_total_words > 0 and sum_raw == 0 else 0

        for idx, ch in enumerate(self.chapters):
            uid = int(ch.get("chapterUid") or (idx + 1))
            self._uid_to_pos[uid] = idx
            raw_wc = raw_counts[idx]
            txt_len = len(self.chapter_texts.get(uid, ""))
            self._is_zero_meta.append(raw_wc <= 0 and txt_len < 120)
            if raw_wc > 0:
                wc = max(raw_wc, txt_len)
            elif txt_len > 0:
                wc = max(txt_len, 200)
            elif fallback_avg > 0:
                wc = max(fallback_avg, 600)
            else:
                wc = 600
            self.chapter_words.append(wc)

        self.prefix_words: list[int] = [0]
        acc = 0
        for wc in self.chapter_words:
            acc += wc
            self.prefix_words.append(acc)
        self.total_words = max(1, acc)

    def refresh_chapter_word_count(self, uid: int, text: str) -> None:
        pos = self._uid_to_pos.get(int(uid))
        if pos is None or not text:
            return
        if len(text) > self.chapter_words[pos]:
            diff = len(text) - self.chapter_words[pos]
            self.chapter_words[pos] = len(text)
            for i in range(pos + 1, len(self.prefix_words)):
                self.prefix_words[i] += diff
            self.total_words = max(1, self.prefix_words[-1])
            if len(text) >= 120:
                self._is_zero_meta[pos] = False

    def pos_for_uid(self, chapter_uid: int) -> int | None:
        return self._uid_to_pos.get(int(chapter_uid))

    def abs_words(self, pos: int, char_offset: int) -> int:
        if not self.chapters:
            return 0
        p = max(0, min(pos, len(self.chapters) - 1))
        return self.prefix_words[p] + min(max(0, int(char_offset)), self.chapter_words[p])

    def progress_pct_at(self, pos: int, char_offset: int) -> float:
        return round(min(100.0, max(0.0, 100.0 * self.abs_words(pos, char_offset) / float(self.total_words))), 2)

    def resolve_start_position(
        self,
        sync_mode: str,
        cloud_prog: dict[str, Any] | None,
        local_uid: int,
        local_offset: int,
    ) -> tuple[int, int]:
        """Resolve starting (pos, offset) honoring cloud_latest / force_cloud / local_only."""
        mode = str(sync_mode or "cloud_latest")
        cloud_pos: int | None = None
        cloud_off = 0
        bprog = cloud_prog.get("book") if isinstance(cloud_prog, dict) else None
        if isinstance(bprog, dict) and int(bprog.get("chapterUid") or 0) > 0:
            c_uid = int(bprog["chapterUid"])
            c_pos = self.pos_for_uid(c_uid)
            if c_pos is not None:
                cloud_pos = c_pos
                cloud_off = max(0, int(bprog.get("chapterOffset") or 0))

        local_pos: int | None = self.pos_for_uid(local_uid) if local_uid > 0 else None
        loc_off = max(0, int(local_offset or 0))

        if mode == "force_cloud" and cloud_pos is not None:
            return cloud_pos, cloud_off
        if mode == "local_only" and local_pos is not None:
            return local_pos, loc_off
        if cloud_pos is not None and local_pos is not None:
            if self.abs_words(cloud_pos, cloud_off) >= self.abs_words(local_pos, loc_off):
                return cloud_pos, cloud_off
            return local_pos, loc_off
        if cloud_pos is not None:
            return cloud_pos, cloud_off
        if local_pos is not None:
            return local_pos, loc_off
        return 0, 0

    def _snippet_at(self, pos: int, offset: int) -> str:
        ch = self.chapters[pos]
        uid = int(ch.get("chapterUid") or (pos + 1))
        text = self.chapter_texts.get(uid, "")
        if text:
            start = min(max(0, offset), max(0, len(text) - 1))
            seg = text[start : start + 20].strip()
            if seg:
                return seg[:20]
        return f"{str(ch.get('title') or '')[:14]}({offset})"[:20]

    def advance_step(
        self,
        pos: int,
        char_offset: int,
        step_sec: int = 30,
        words_per_hour: float = DEFAULT_WPH,
        jitter_factor: float | None = None,
        max_chapters_per_step: int = 3,
    ) -> StepResult:
        p = max(0, min(pos, len(self.chapters) - 1))
        off = max(0, int(char_offset))
        wph = max(MIN_WPH, min(MAX_WPH, float(words_per_hour or DEFAULT_WPH)))
        rate_cps = (wph * 10000.0) / 3600.0
        factor = float(jitter_factor) if jitter_factor is not None else random.uniform(0.88, 1.12)
        target_delta = max(20, int(round(rate_cps * max(1, int(step_sec)) * factor)))

        remaining = target_delta
        advanced = 0
        crossed = 0
        reached_end = False

        while remaining > 0:
            cap = self.chapter_words[p]
            room = max(0, cap - off)
            if remaining < room:
                off += remaining
                advanced += remaining
                remaining = 0
                break
            advanced += room
            remaining -= room
            if p + 1 >= len(self.chapters):
                off = max(0, cap - 1)
                reached_end = True
                break
            is_zero = self._is_zero_meta[p]
            if not is_zero and crossed >= max_chapters_per_step:
                off = max(0, cap - 1)
                break
            p += 1
            off = 0
            if not is_zero:
                crossed += 1

        ch = self.chapters[p]
        uid = int(ch.get("chapterUid") or (p + 1))
        idx = int(ch.get("chapterIdx") or (p + 1))
        sm = self._snippet_at(p, off)
        if reached_end:
            pct = 100.0
            pr_int = 100
        else:
            pct = self.progress_pct_at(p, off)
            pr_int = min(99, max(0, int(pct)))

        return StepResult(
            pos=p,
            chapter_uid=uid,
            chapter_idx=idx,
            offset=off,
            summary=sm,
            pr_int=pr_int,
            progress_pct=pct,
            words_advanced=advanced,
            reached_book_end=reached_end,
            chapters_crossed=crossed,
        )
