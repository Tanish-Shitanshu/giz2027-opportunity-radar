"""Canonical record schema.

Three layers are kept strictly apart:
- ``facts``: values that appear in the source notice and are checked by the citation gate (G3, G8, G9).
- ``derived``: deterministic rule outputs computed from facts (no model involved).
- ``assessment``: scores, including the capped AI witness.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Market = Literal["DE", "IN"]
Status = Literal["new", "reviewed", "discarded"]
Stage = Literal["direct_open", "award", "tender_open", "tender_expired", "planning"]


class UrlCheck(BaseModel):
    status: int | None = None
    checked_at: str | None = None
    method: str = ""
    content_confirmed: bool = False
    note: str = ""


class SourceInfo(BaseModel):
    name: str
    notice_id: str
    url: str
    licence: str
    licence_url: str
    attribution: str
    retrieved_at: str
    url_check: UrlCheck = Field(default_factory=UrlCheck)
    snapshot_sha256_raw: str
    snapshot_sha256_redacted: str
    snapshot_path: str


class Quote(BaseModel):
    text: str
    lang: str
    char_start: int = -1
    char_end: int = -1


class EvidenceSpan(BaseModel):
    id: int
    text: str
    supports: str
    char_start: int = -1
    char_end: int = -1


class Value(BaseModel):
    amount: float | None = None
    currency: str | None = None
    basis: str | None = None


class Location(BaseModel):
    country: str
    region: str | None = None


class TitleEn(BaseModel):
    text: str
    provenance: str


class Facts(BaseModel):
    publication_date: str
    notice_type: str
    title_original: str
    title_en: TitleEn | None = None
    buyer: str | None = None
    winners: list[str] = Field(default_factory=list)
    location: Location
    value: Value = Field(default_factory=Value)
    deadline: str | None = None
    cpv_codes: list[str] = Field(default_factory=list)
    procurement_method: str | None = None
    reference: str | None = None
    project: str | None = None
    contract_nature: str | None = None
    procurement_group: str | None = None
    fact_quote: Quote
    evidence_spans: list[EvidenceSpan] = Field(default_factory=list)
    related_notices: list[str] = Field(default_factory=list)


class Segment(BaseModel):
    label: str
    derived_from: list[str] = Field(default_factory=list)


class Derived(BaseModel):
    stage: Stage
    demand_type: Literal["direct", "indirect"]
    procurement_access: Literal["open", "unknown", "domestic"]
    segment: Segment
    value_eur: float | None = None
    fx_rate: float | None = None
    age_days: int
    deadline_passed: bool | None = None
    rules: dict[str, str] = Field(default_factory=dict)


class GateCheck(BaseModel):
    code: str
    passed: bool
    detail: str = ""
    warning: str = ""
    skipped: bool = False


class GateResult(BaseModel):
    passed: bool
    mode: Literal["offline", "live", "ingest"]
    verified_at: str
    checks: list[GateCheck]

    @property
    def failed_codes(self) -> list[str]:
        return [c.code for c in self.checks if not c.passed]


class Assessment(BaseModel):
    relevance: float
    opportunity: float
    confidence: float
    confidence_band: Literal["high", "medium", "low"]
    breakdown: dict
    config_version: str
    config_sha256: str
    models: dict[str, str]
    scored_at: str


class HistoryEntry(BaseModel):
    status: Status
    at: str
    reviewer: str | None = None


class Workflow(BaseModel):
    status: Status = "new"
    history: list[HistoryEntry] = Field(default_factory=list)


class Record(BaseModel):
    id: str
    market: Market
    source: SourceInfo
    facts: Facts
    derived: Derived
    gate: GateResult
    assessment: Assessment
    workflow: Workflow = Field(default_factory=Workflow)
