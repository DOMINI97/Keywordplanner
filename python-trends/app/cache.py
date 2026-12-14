"""TTL cache for Trends responses.

Keys are derived from the provider, endpoint and normalized request payload.
Only successful responses are cached; errors are never cached so a transient
failure does not stick for an hour.
"""
import hashlib
import json
import threading
import time
from typing import Any, Optional


class TTLCache:
    def __init__(self, default_ttl: int = 3600, max_entries: int = 512):
        self.default_ttl = default_ttl
        self.max_entries = max_entries
        self._store: dict[str, tuple[float, Any]] = {}
        self._lock = threading.Lock()

    @staticmethod
    def make_key(provider: str, endpoint: str, payload: Any) -> str:
        serialized = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
        digest = hashlib.sha256(serialized.encode("utf-8")).hexdigest()
        return f"{provider}:{endpoint}:{digest}"

    def get(self, key: str) -> Optional[Any]:
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                return None
            expires_at, value = entry
            if expires_at < time.time():
                self._store.pop(key, None)
                return None
            return value

    def set(self, key: str, value: Any, ttl: Optional[int] = None) -> None:
        with self._lock:
            if len(self._store) >= self.max_entries:
                now = time.time()
                for stale_key in [k for k, (expires, _) in self._store.items() if expires < now]:
                    self._store.pop(stale_key, None)
                if len(self._store) >= self.max_entries:
                    self._store.pop(next(iter(self._store)), None)
            self._store[key] = (time.time() + (ttl or self.default_ttl), value)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()

    def size(self) -> int:
        with self._lock:
            return len(self._store)
