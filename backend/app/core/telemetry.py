from collections import deque
from datetime import datetime, timedelta, timezone
import os
import time
from typing import Any

_CN_TZ = timezone(timedelta(hours=8))


def _percentile(samples: list[float], pct: float) -> float:
    if not samples:
        return 0.0
    ordered = sorted(samples)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return round(ordered[idx], 2)


def _read_rss_mb() -> float:
    try:
        if os.path.exists("/proc/self/status"):
            with open("/proc/self/status", "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    if line.startswith("VmRSS:"):
                        kb = int(line.split()[1])
                        return round(kb / 1024.0, 1)
    except Exception:
        pass
    return 0.0


class TelemetryStore:
    """Bounded-memory ring-buffer telemetry store for industrial observability."""

    def __init__(self, maxlen: int = 120):
        self._started_at = time.time()
        self._wrpa_ms: deque[float] = deque(maxlen=maxlen)
        self._weread_rtt_ms: deque[float] = deque(maxlen=maxlen)
        self._weread_by_path: dict[str, deque[float]] = {}
        self._db_ms: deque[float] = deque(maxlen=maxlen)
        self._chapter_hits = 0
        self._chapter_misses = 0
        self._guard_probes: deque[dict[str, Any]] = deque(maxlen=25)

    def record_wrpa(self, ms: float) -> None:
        self._wrpa_ms.append(max(0.0, float(ms)))

    def record_weread_rtt(self, path: str, ms: float) -> None:
        val = max(0.0, float(ms))
        self._weread_rtt_ms.append(val)
        key = str(path or "").split("?")[0][:48]
        if key:
            bucket = self._weread_by_path.get(key)
            if bucket is None:
                if len(self._weread_by_path) >= 24:
                    self._weread_by_path.pop(next(iter(self._weread_by_path)))
                bucket = deque(maxlen=40)
                self._weread_by_path[key] = bucket
            bucket.append(val)

    def record_db(self, ms: float) -> None:
        self._db_ms.append(max(0.0, float(ms)))

    def record_chapter_cache(self, hit: bool) -> None:
        if hit:
            self._chapter_hits += 1
        else:
            self._chapter_misses += 1

    def record_guard_probe(self, allowed: bool, code: str, reason: str, book_title: str, ms: float) -> None:
        self._guard_probes.appendleft({
            "at": datetime.now(_CN_TZ).strftime("%H:%M:%S"),
            "allowed": bool(allowed),
            "code": str(code or ""),
            "reason": str(reason or ""),
            "book_title": str(book_title or ""),
            "ms": round(max(0.0, float(ms)), 1),
        })

    def _stats(self, buf: deque[float]) -> dict[str, Any]:
        arr = list(buf)
        return {
            "count": len(arr),
            "last_ms": round(arr[-1], 2) if arr else 0.0,
            "p50_ms": _percentile(arr, 50),
            "p95_ms": _percentile(arr, 95),
        }

    def snapshot(self, extra: dict[str, Any] | None = None) -> dict[str, Any]:
        total_cache = self._chapter_hits + self._chapter_misses
        hit_rate = round((100.0 * self._chapter_hits / total_cache), 1) if total_cache else 0.0
        out: dict[str, Any] = {
            "uptime_sec": int(time.time() - self._started_at),
            "rss_mb": _read_rss_mb(),
            "wrpa": self._stats(self._wrpa_ms),
            "weread_rtt": self._stats(self._weread_rtt_ms),
            "db": self._stats(self._db_ms),
            "chapter_cache": {
                "hits": self._chapter_hits,
                "misses": self._chapter_misses,
                "hit_rate_pct": hit_rate,
            },
            "guard_probes": list(self._guard_probes),
        }
        if extra:
            out.update(extra)
        return out


telemetry = TelemetryStore()
