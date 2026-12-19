from __future__ import annotations

import copy
import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from opportunity_radar.scoring.config import load_scoring

FIXTURES = Path(__file__).parent / "fixtures"
REAL_IDS = ["DE-TED-882704-2026", "IN-WB-OP00475067"]
CHECKED_AT = "2026-12-19T09:00:00+00:00"
NOW = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)


def load_real(record_id: str) -> tuple[dict, str]:
    record = json.loads((FIXTURES / "real" / f"{record_id}.json").read_text(encoding="utf-8"))
    snapshot = (FIXTURES / "real" / f"{record_id}.txt").read_text(encoding="utf-8")
    record["source"]["url_check"] = {"status": 200, "checked_at": CHECKED_AT, "content_confirmed": True}
    return record, snapshot


@pytest.fixture(scope="session")
def scoring() -> dict:
    return load_scoring()


@pytest.fixture(params=REAL_IDS)
def real(request) -> tuple[dict, str]:
    return load_real(request.param)


@pytest.fixture
def de_real() -> tuple[dict, str]:
    return load_real(REAL_IDS[0])


@pytest.fixture
def in_real() -> tuple[dict, str]:
    return load_real(REAL_IDS[1])


@pytest.fixture
def synthetic_pii_text() -> str:
    return (FIXTURES / "synthetic" / "pii_notice.txt").read_text(encoding="utf-8")


def with_quote(record: dict, quote: str) -> dict:
    out = copy.deepcopy(record)
    out["facts"]["fact_quote"]["text"] = quote
    return out
