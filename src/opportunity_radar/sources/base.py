from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class SourceNotice:
    """One notice as fetched from an official API, before redaction and gating."""

    source: str
    market: str
    notice_id: str
    record_id: str
    url: str
    content_url: str
    retrieved_at: str
    api_record: dict[str, Any]
    raw_text: str
    facts: dict[str, Any]
    lang: str
    procedure_key: str | None = None
    exclusion: str | None = None
    sensitive_values: list[str] = field(default_factory=list)
    text_fields: list[str] = field(default_factory=list)


def first(value: Any) -> Any:
    if isinstance(value, list):
        return value[0] if value else None
    return value


def unique(values: list[Any]) -> list[Any]:
    seen: list[Any] = []
    for v in values:
        if v not in seen and v not in (None, ""):
            seen.append(v)
    return seen
