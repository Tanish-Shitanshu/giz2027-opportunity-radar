from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = ROOT / "config"
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
CACHE_DIR = RAW_DIR / "cache"
RAW_SNAPSHOT_DIR = RAW_DIR / "snapshots"
SNAPSHOT_DIR = DATA_DIR / "snapshots"
REPORTS_DIR = ROOT / "reports"
DOCS_DIR = ROOT / "docs"


@lru_cache(maxsize=1)
def sources_config() -> dict[str, Any]:
    return yaml.safe_load((CONFIG_DIR / "sources.yaml").read_text(encoding="utf-8"))


def source_config(name: str) -> dict[str, Any]:
    return sources_config()["sources"][name]
