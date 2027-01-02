import asyncio
import time
from typing import Any


class EventBus:
    """In-process async pub/sub bus for SSE real-time fan-out with drop-oldest backpressure."""

    def __init__(self, max_queue_size: int = 64):
        self._max_queue_size = max_queue_size
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = set()

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=self._max_queue_size)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.discard(q)

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)

    def publish(self, event: str, data: dict[str, Any] | None = None) -> int:
        if not self._subscribers:
            return 0
        msg = {
            "event": event,
            "data": data if data is not None else {},
            "ts_ms": int(time.time() * 1000),
        }
        delivered = 0
        for q in list(self._subscribers):
            try:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                q.put_nowait(msg)
                delivered += 1
            except Exception:
                pass
        return delivered


event_bus = EventBus()
