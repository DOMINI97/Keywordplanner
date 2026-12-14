"""Minimal in-process rate limiter.

The Next.js server is the only expected client, but a runaway loop or a leaked
key should not be able to hammer Google. A sliding window per caller is enough
for a single-process service; when this runs multi-worker, each worker enforces
its own window (documented in python-trends/README.md).
"""
import threading
import time
from collections import deque


class SlidingWindowLimiter:
    def __init__(self, limit_per_minute: int = 30):
        self.limit = max(1, limit_per_minute)
        self.window = 60.0
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, caller: str) -> float:
        """Return 0 when allowed, otherwise the seconds to wait."""
        now = time.time()
        with self._lock:
            hits = self._hits.setdefault(caller, deque())
            while hits and now - hits[0] > self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return max(0.0, self.window - (now - hits[0]))
            hits.append(now)
            return 0.0

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
