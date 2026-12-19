"""Deterministic citation gate. No model is involved: every check is a rule over the stored snapshot."""

from __future__ import annotations

import hashlib
import re
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import urlparse

from opportunity_radar.extract import BANNED, MAX_WORDS, MIN_WORDS
from opportunity_radar.keywords import term_in
from opportunity_radar.models import GateCheck, GateResult
from opportunity_radar.normalize import normalize
from opportunity_radar.redact import contains_pii
from opportunity_radar.settings import source_config

STALE_AFTER = timedelta(hours=72)
NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
CHECK_CODES = [
    "G1_SOURCE_ALLOWLIST",
    "G2_SNAPSHOT_INTEGRITY",
    "G3_QUOTE_PRESENT",
    "G4_QUOTE_LENGTH",
    "G5_QUOTE_UNEDITED",
    "G6_QUOTE_NO_PII",
    "G7_DATE_IN_WINDOW",
    "G8_FIELD_GROUNDING",
    "G9_EVIDENCE_BINDING",
    "G10_URL_REACHABLE",
]


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def date_variants(iso: str) -> list[str]:
    d = date.fromisoformat(iso[:10])
    return [
        d.isoformat(),
        d.strftime("%d-%b-%Y"),
        d.strftime("%d/%m/%Y"),
        d.strftime("%Y/%m/%d"),
        d.strftime("%d.%m.%Y"),
    ]


def _numbers(norm_snapshot: str) -> set[Decimal]:
    out: set[Decimal] = set()
    for token in NUMBER.findall(norm_snapshot):
        try:
            out.add(Decimal(token.replace(",", "")))
        except InvalidOperation:
            continue
    return out


def _divergence(quote: str, snapshot: str) -> int:
    """Length of the longest prefix of ``quote`` that occurs in ``snapshot``."""
    lo, hi = 0, len(quote)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if quote[:mid] in snapshot:
            lo = mid
        else:
            hi = mid - 1
    return lo


def quote_checks(quote: str, norm_snapshot: str) -> tuple[list[GateCheck], tuple[int, int]]:
    """Checks G3 to G6 for one quote against a normalised snapshot."""
    q = normalize(quote)
    checks: list[GateCheck] = []
    pos = norm_snapshot.find(q) if q else -1
    offsets = (pos, pos + len(q)) if pos >= 0 else (-1, -1)
    if pos >= 0:
        checks.append(GateCheck(code="G3_QUOTE_PRESENT", passed=True, detail=f"offset {pos}-{pos + len(q)}"))
    else:
        k = _divergence(q, norm_snapshot)
        detail = (
            "empty quote"
            if not q
            else f"not found in snapshot; first divergence at character {k} of {len(q)}"
        )
        checks.append(GateCheck(code="G3_QUOTE_PRESENT", passed=False, detail=detail))
    words = len(q.split())
    checks.append(
        GateCheck(
            code="G4_QUOTE_LENGTH",
            passed=MIN_WORDS <= words <= MAX_WORDS,
            detail=f"{words} words (allowed {MIN_WORDS}-{MAX_WORDS})",
        )
    )
    banned = BANNED.findall(q)
    checks.append(
        GateCheck(
            code="G5_QUOTE_UNEDITED",
            passed=not banned,
            detail="no ellipsis or bracket edits"
            if not banned
            else f"edit markers found: {' '.join(sorted(set(banned)))}",
        )
    )
    pii = contains_pii(q)
    checks.append(
        GateCheck(
            code="G6_QUOTE_NO_PII",
            passed=not pii,
            detail="no personal data patterns" if not pii else f"patterns found: {', '.join(pii)}",
        )
    )
    return checks, offsets


def _grounding(facts: dict[str, Any], norm_snapshot: str) -> list[str]:
    """Return the fact fields whose values do not appear in the snapshot."""
    missing: list[str] = []
    text_fields: list[tuple[str, Any]] = [
        ("title_original", facts.get("title_original")),
        ("title_en", (facts.get("title_en") or {}).get("text")),
        ("buyer", facts.get("buyer")),
        ("notice_type", facts.get("notice_type")),
        ("procurement_method", facts.get("procurement_method")),
        ("reference", facts.get("reference")),
        ("region", (facts.get("location") or {}).get("region")),
        ("project", facts.get("project")),
        ("contract_nature", facts.get("contract_nature")),
        ("procurement_group", facts.get("procurement_group")),
    ]
    text_fields += [(f"winners[{i}]", w) for i, w in enumerate(facts.get("winners") or [])]
    text_fields += [(f"cpv_codes[{i}]", c) for i, c in enumerate(facts.get("cpv_codes") or [])]
    for name, value in text_fields:
        if value and normalize(str(value)) not in norm_snapshot:
            missing.append(name)
    value = facts.get("value") or {}
    if value.get("amount") is not None:
        try:
            amount = Decimal(str(value["amount"]))
        except InvalidOperation:
            amount = None
        if amount is None or amount not in _numbers(norm_snapshot):
            missing.append("value.amount")
    if value.get("currency") and not re.search(rf"\b{re.escape(value['currency'])}\b", norm_snapshot):
        missing.append("value.currency")
    for name in ("publication_date", "deadline"):
        if facts.get(name) and not any(v in norm_snapshot for v in date_variants(facts[name])):
            missing.append(name)
    return missing


def run_gate(
    record: dict[str, Any],
    snapshot_text: str,
    scoring: dict[str, Any],
    mode: str = "offline",
    now: datetime | None = None,
    quote_override: str | None = None,
    check_url: bool = True,
) -> GateResult:
    """Run G1 to G10. ``record`` carries ``source`` and ``facts`` in the canonical schema."""
    src = record["source"]
    facts = record["facts"]
    now = now or datetime.now(UTC)
    checks: list[GateCheck] = []
    norm = normalize(snapshot_text)

    host = urlparse(src["url"]).hostname or ""
    allowed = source_config(src["name"])["allowed_hosts"]
    checks.append(
        GateCheck(
            code="G1_SOURCE_ALLOWLIST",
            passed=urlparse(src["url"]).scheme == "https" and host in allowed,
            detail=f"host {host or '(none)'}; allowed: {', '.join(allowed)}",
        )
    )

    actual = sha256_text(snapshot_text)
    expected = src.get("snapshot_sha256_redacted", "")
    checks.append(
        GateCheck(
            code="G2_SNAPSHOT_INTEGRITY",
            passed=actual == expected,
            detail=f"sha256 {actual[:16]}" + ("" if actual == expected else f" != recorded {expected[:16]}"),
        )
    )

    quote = quote_override if quote_override is not None else (facts.get("fact_quote") or {}).get("text", "")
    q_checks, _ = quote_checks(quote, norm)
    checks += q_checks

    as_of = date.fromisoformat(str(scoring["as_of"]))
    start = as_of - timedelta(days=int(scoring["window_days"]))
    pub = facts.get("publication_date")
    in_window = bool(pub) and start <= date.fromisoformat(pub) <= as_of
    present = bool(pub) and any(v in norm for v in date_variants(pub))
    checks.append(
        GateCheck(
            code="G7_DATE_IN_WINDOW",
            passed=in_window and present,
            detail=f"{pub} in [{start}, {as_of}]: {in_window}; present in snapshot: {present}",
        )
    )

    missing = _grounding(facts, norm)
    checks.append(
        GateCheck(
            code="G8_FIELD_GROUNDING",
            passed=not missing,
            detail="all fact fields found in snapshot"
            if not missing
            else f"not grounded: {', '.join(missing)}",
        )
    )

    span_failures: list[str] = []
    exclusions = tuple(scoring["matching"]["exclude_overlaps"])
    for span in facts.get("evidence_spans") or []:
        sc, _ = quote_checks(span["text"], norm)
        failed = [c.code.split("_")[0] for c in sc if not c.passed]
        term = span["supports"].split(":")[-1]
        if not term_in(span["text"], term, exclusions):
            failed.append(f"keyword '{term}' absent")
        if failed:
            span_failures.append(f"span {span['id']}: {', '.join(failed)}")
    n_spans = len(facts.get("evidence_spans") or [])
    checks.append(
        GateCheck(
            code="G9_EVIDENCE_BINDING",
            passed=not span_failures,
            detail=f"{n_spans} spans bound" if not span_failures else "; ".join(span_failures),
        )
    )

    if not check_url:
        checks.append(
            GateCheck(
                code="G10_URL_REACHABLE",
                passed=True,
                skipped=True,
                detail="deferred: live reachability is checked for shortlisted records only",
            )
        )
        return GateResult(
            passed=all(c.passed for c in checks), mode=mode, verified_at=now_iso(), checks=checks
        )

    uc = src.get("url_check") or {}
    status = uc.get("status")
    ok = bool(uc.get("content_confirmed")) and status is not None and status < 400
    warning = ""
    if uc.get("checked_at"):
        age = now - datetime.fromisoformat(uc["checked_at"])
        if age > STALE_AFTER:
            warning = f"last live check {age.days} days ago (older than 72 h); run 'radar verify --live'"
    detail = f"status {status}, content confirmed via official API: {bool(uc.get('content_confirmed'))}"
    if uc.get("checked_at"):
        detail += f", checked {uc['checked_at']}"
    checks.append(
        GateCheck(
            code="G10_URL_REACHABLE", passed=ok, detail=detail, warning=warning if mode != "live" else ""
        )
    )

    return GateResult(passed=all(c.passed for c in checks), mode=mode, verified_at=now_iso(), checks=checks)


def locate(text: str, snapshot_text: str) -> tuple[int, int]:
    norm = normalize(snapshot_text)
    q = normalize(text)
    pos = norm.find(q)
    return (pos, pos + len(q)) if pos >= 0 else (-1, -1)
