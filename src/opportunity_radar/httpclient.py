"""Polite HTTP client: per-host rate limit, retries with exponential backoff, on-disk cache."""

from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

from opportunity_radar.settings import CACHE_DIR, sources_config

RETRY_STATUS = {429, 500, 502, 503, 504}


class PoliteClient:
    def __init__(self, use_cache: bool = True, timeout: float = 90.0) -> None:
        cfg = sources_config()
        contact = os.environ.get("RADAR_CONTACT_EMAIL", "").strip()
        agent = cfg["user_agent"] + (f" contact: {contact}" if contact else "")
        self.min_interval = 1.0 / float(cfg["rate_limit_per_second"])
        self.max_retries = int(cfg["max_retries"])
        self.use_cache = use_cache
        self._last: dict[str, float] = {}
        self._client = httpx.Client(timeout=timeout, headers={"User-Agent": agent}, follow_redirects=True)

    def _wait(self, host: str) -> None:
        elapsed = time.monotonic() - self._last.get(host, 0.0)
        if elapsed < self.min_interval:
            time.sleep(self.min_interval - elapsed)
        self._last[host] = time.monotonic()

    @staticmethod
    def _cache_path(method: str, url: str, body: Any) -> Path:
        key = hashlib.sha256(json.dumps([method, url, body], sort_keys=True).encode()).hexdigest()
        return CACHE_DIR / f"{key}.json"

    def request_json(self, method: str, url: str, body: Any = None, cache: bool | None = None) -> Any:
        use_cache = self.use_cache if cache is None else cache
        path = self._cache_path(method, url, body)
        if use_cache and path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
        response = self.request(method, url, json=body)
        response.raise_for_status()
        data = response.json()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return data

    def request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        host = urlparse(url).netloc
        for attempt in range(self.max_retries + 1):
            self._wait(host)
            try:
                response = self._client.request(method, url, **kwargs)
            except httpx.TransportError:
                if attempt == self.max_retries:
                    raise
                time.sleep(2**attempt)
                continue
            if response.status_code in RETRY_STATUS and attempt < self.max_retries:
                retry_after = response.headers.get("retry-after", "")
                time.sleep(float(retry_after) if retry_after.isdigit() else 2**attempt)
                continue
            return response
        raise RuntimeError(f"unreachable: {url}")

    def close(self) -> None:
        self._client.close()
