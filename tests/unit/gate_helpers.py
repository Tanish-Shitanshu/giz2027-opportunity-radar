from __future__ import annotations

import copy
from datetime import UTC, datetime

NOW = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)


def with_quote(record: dict, quote: str) -> dict:
    out = copy.deepcopy(record)
    out["facts"]["fact_quote"]["text"] = quote
    return out
