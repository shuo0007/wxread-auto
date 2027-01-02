from collections import defaultdict
import time
from typing import Any

from fastapi import Request


class LoginRateLimiter:
    """Sliding-window per-IP login brute-force limiter with temporary IP lockout."""

    def __init__(self, max_failures: int = 5, window_sec: int = 900, lock_sec: int = 900):
        self.max_failures = max(1, int(max_failures))
        self.window_sec = max(60, int(window_sec))
        self.lock_sec = max(60, int(lock_sec))
        self._failures: dict[str, list[float]] = defaultdict(list)
        self._locked_until: dict[str, float] = {}
        self.blocked_attempts: int = 0

    @staticmethod
    def extract_client_ip(request: Request | None) -> str:
        if request is None:
            return "unknown"
        xff = (request.headers.get("x-forwarded-for") or "").strip()
        if xff:
            first = xff.split(",")[0].strip()
            if first:
                return first
        xri = (request.headers.get("x-real-ip") or "").strip()
        if xri:
            return xri
        if request.client and request.client.host:
            return str(request.client.host)
        return "unknown"

    def _prune(self, ip: str, now: float) -> None:
        cutoff = now - self.window_sec
        arr = self._failures.get(ip)
        if arr:
            kept = [ts for ts in arr if ts >= cutoff]
            if kept:
                self._failures[ip] = kept
            else:
                self._failures.pop(ip, None)
        until = self._locked_until.get(ip)
        if until is not None and until <= now:
            self._locked_until.pop(ip, None)

    def check_allowed(self, ip: str) -> tuple[bool, int]:
        now = time.time()
        self._prune(ip, now)
        until = self._locked_until.get(ip)
        if until is not None and until > now:
            self.blocked_attempts += 1
            return False, max(1, int(until - now))
        return True, 0

    def record_failure(self, ip: str) -> tuple[int, bool, int]:
        """Returns (remaining_attempts, newly_locked, lock_seconds)."""
        now = time.time()
        self._prune(ip, now)
        arr = self._failures[ip]
        arr.append(now)
        if len(arr) >= self.max_failures:
            already_locked = self._locked_until.get(ip, 0.0) > now
            self._locked_until[ip] = now + self.lock_sec
            self._failures.pop(ip, None)
            self.blocked_attempts += 1
            return 0, (not already_locked), self.lock_sec
        return max(0, self.max_failures - len(arr)), False, 0

    def record_success(self, ip: str) -> None:
        self._failures.pop(ip, None)
        self._locked_until.pop(ip, None)

    def snapshot(self) -> dict[str, Any]:
        now = time.time()
        active_locks = [ip for ip, until in list(self._locked_until.items()) if until > now]
        for ip in list(self._locked_until.keys()):
            if self._locked_until[ip] <= now:
                self._locked_until.pop(ip, None)
        return {
            "login_blocked_count": self.blocked_attempts,
            "locked_ips": len(active_locks),
        }

    def reset(self) -> None:
        self._failures.clear()
        self._locked_until.clear()
        self.blocked_attempts = 0


login_rate_limiter = LoginRateLimiter()
