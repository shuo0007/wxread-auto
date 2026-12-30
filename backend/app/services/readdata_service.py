from datetime import datetime, timedelta, timezone
import os
import time
from typing import Any
import httpx

CHINA_TZ = timezone(timedelta(hours=8))
GATEWAY_URL = "https://i.weread.qq.com/api/agent/gateway"
_CACHE: dict[str, tuple[float, dict[str, Any] | None]] = {}
_TTL_SECONDS = 30.0
_ORIG_INIT = httpx.AsyncClient.__init__


async def _fetch_weekly_raw(api_key: str) -> dict[str, Any] | None:
    if not api_key:
        return None
    now = time.monotonic()
    cached = _CACHE.get(api_key)
    if cached and (now - cached[0]) < _TTL_SECONDS:
        return cached[1]
    body = {"api_name": "/readdata/detail", "mode": "weekly", "baseTime": 0, "skill_version": "1.0.6"}
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    has_proxy = bool(os.environ.get("HTTP_PROXY") or os.environ.get("HTTPS_PROXY"))
    kwargs: dict[str, Any] = {"timeout": 3.5, "trust_env": has_proxy}
    if not has_proxy and httpx.AsyncClient.__init__ is _ORIG_INIT:
        kwargs["transport"] = httpx.AsyncHTTPTransport(local_address="0.0.0.0")
    try:
        async with httpx.AsyncClient(**kwargs) as client:
            r = await client.post(GATEWAY_URL, headers=headers, json=body)
            data = r.json()
        res_data = data.get("data") if isinstance(data.get("data"), dict) else data
        if isinstance(res_data, dict) and ("readTimes" in res_data or "dailyReadTimes" in res_data):
            _CACHE[api_key] = (now, res_data)
            return res_data
    except Exception:
        pass
    return cached[1] if cached else None


async def fetch_official_today_seconds(api_key: str) -> int | None:
    """Optionally fetch official today reading seconds via WEREAD_API_KEY (30s TTL cache)."""
    res_data = await _fetch_weekly_raw(api_key)
    if not res_data:
        return None
    read_times = res_data.get("readTimes") or res_data.get("dailyReadTimes") or {}
    today = datetime.now(CHINA_TZ).date()
    total = 0
    for k, v in read_times.items():
        ts = int(float(k))
        if ts > 10**11:
            ts //= 1000
        if datetime.fromtimestamp(ts, CHINA_TZ).date() == today:
            total += max(0, int(float(v)))
    return total


async def fetch_official_weekly_overview(api_key: str) -> dict[str, Any] | None:
    """Return normalized 7-day official breakdown, longest read books, and ranking."""
    res_data = await _fetch_weekly_raw(api_key)
    if not res_data:
        return None
    read_times = res_data.get("readTimes") or res_data.get("dailyReadTimes") or {}
    by_day: dict[str, int] = {}
    for k, v in read_times.items():
        ts = int(float(k))
        if ts > 10**11:
            ts //= 1000
        d_str = datetime.fromtimestamp(ts, CHINA_TZ).date().isoformat()
        by_day[d_str] = by_day.get(d_str, 0) + max(0, int(float(v)))
    today = datetime.now(CHINA_TZ).date()
    daily = []
    for offset in range(6, -1, -1):
        d = today - timedelta(days=offset)
        ds = d.isoformat()
        daily.append({"date": ds, "label": d.strftime("%m-%d"), "seconds": by_day.get(ds, 0)})
    longest = []
    for item in res_data.get("readLongest") or []:
        b = item.get("book") or {}
        if b.get("title"):
            longest.append({
                "book_id": b.get("bookId", ""),
                "title": b.get("title", ""),
                "author": b.get("author", ""),
                "cover": b.get("cover", ""),
                "seconds": int(item.get("readTime") or 0),
                "tags": item.get("tags") or [],
            })
    rank_info = res_data.get("rank") or {}
    return {
        "source": "official",
        "daily": daily,
        "today_seconds": by_day.get(today.isoformat(), 0),
        "total_read_time": int(res_data.get("totalReadTime") or sum(d["seconds"] for d in daily)),
        "day_average_read_time": int(res_data.get("dayAverageReadTime") or 0),
        "read_days": int(res_data.get("readDays") or sum(1 for d in daily if d["seconds"] > 0)),
        "rank_text": str(rank_info.get("text") or ""),
        "longest_books": longest[:3],
    }
