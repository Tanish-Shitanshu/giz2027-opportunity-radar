"""Fetch candidate notices, store snapshots, redact, extract evidence and run the gate (G1 to G9)."""

from __future__ import annotations

import json
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from opportunity_radar.extract import extract, unit_frequencies
from opportunity_radar.gate import run_gate, sha256_text
from opportunity_radar.httpclient import PoliteClient
from opportunity_radar.redact import redact
from opportunity_radar.scoring.config import load_scoring
from opportunity_radar.settings import DATA_DIR, RAW_DIR, RAW_SNAPSHOT_DIR, ROOT, SNAPSHOT_DIR, source_config
from opportunity_radar.sources import ted, worldbank
from opportunity_radar.sources.base import SourceNotice

STAGE1_PATH = RAW_DIR / "stage1_candidates.jsonl"
EXCLUDED_PATH = DATA_DIR / "excluded_notices.jsonl"
FACT_KEYS = (
    "publication_date", "notice_type", "title_original", "title_en", "buyer", "winners", "location", "value",
    "deadline", "cpv_codes", "procurement_method", "reference", "project", "contract_nature", "procurement_group",
)  # fmt: skip


def window(scoring: dict[str, Any]) -> tuple[date, date]:
    as_of = date.fromisoformat(str(scoring["as_of"]))
    return as_of - timedelta(days=int(scoring["window_days"])), as_of


def fetch_notices(client: PoliteClient, scoring: dict[str, Any], sources: list[str]) -> list[SourceNotice]:
    start, end = window(scoring)
    notices: list[SourceNotice] = []
    if "TED" in sources:
        pool = ted.fetch_pool(client, start, end)
        (RAW_DIR / "pool_ted.json").write_text(json.dumps(pool, ensure_ascii=False), encoding="utf-8")
        notices += [ted.to_notice(n) for n in pool]
    if "WB" in sources:
        pool = worldbank.fetch_window(client, start, end)
        notices += [worldbank.to_notice(n) for n in pool]
    return notices


def snapshot_rel(record_id: str) -> str:
    return f"data/snapshots/{record_id}.txt"


def build_candidate(notice: SourceNotice, redacted: str, scoring: dict[str, Any], freq: Counter[str]) -> dict:
    cfg = source_config(notice.source)
    evidence = extract(redacted, scoring, notice.lang, freq)
    facts = {k: notice.facts.get(k) for k in FACT_KEYS}
    facts["fact_quote"] = evidence["fact_quote"]
    facts["evidence_spans"] = evidence["evidence_spans"]
    facts["related_notices"] = []
    return {
        "id": notice.record_id,
        "market": notice.market,
        "source": {
            "name": notice.source,
            "notice_id": notice.notice_id,
            "url": notice.url,
            "licence": cfg["licence"],
            "licence_url": cfg["licence_url"],
            "attribution": cfg["attribution"],
            "retrieved_at": notice.retrieved_at,
            "url_check": {},
            "snapshot_sha256_raw": sha256_text(notice.raw_text),
            "snapshot_sha256_redacted": sha256_text(redacted),
            "snapshot_path": snapshot_rel(notice.record_id),
        },
        "facts": facts,
        "hints": {
            "procedure_key": notice.procedure_key,
            "access": notice.facts.get("access_hint"),
            "contract_nature": notice.facts.get("contract_nature"),
            "text_fields": notice.text_fields,
        },
    }


def process(notices: list[SourceNotice], scoring: dict[str, Any]) -> tuple[list[dict], list[dict]]:
    RAW_SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    excluded = [
        {"id": n.record_id, "market": n.market, "source": n.source, "reason": n.exclusion}
        for n in notices
        if n.exclusion
    ]
    kept = [n for n in notices if not n.exclusion]
    redacted = {n.record_id: redact(n.raw_text, n.sensitive_values) for n in kept}
    freq: dict[str, Counter[str]] = {}
    for src in {n.source for n in kept}:
        freq[src] = unit_frequencies([redacted[n.record_id] for n in kept if n.source == src])
    candidates: list[dict] = []
    for n in kept:
        (RAW_SNAPSHOT_DIR / f"{n.record_id}.txt").write_text(n.raw_text, encoding="utf-8")
        (ROOT / snapshot_rel(n.record_id)).write_text(redacted[n.record_id], encoding="utf-8")
        cand = build_candidate(n, redacted[n.record_id], scoring, freq[n.source])
        if cand["facts"]["fact_quote"] is None:
            cand["gate"] = {
                "passed": False,
                "mode": "ingest",
                "verified_at": "",
                "checks": [
                    {"code": "G3_QUOTE_PRESENT", "passed": False, "detail": "no quotable sentence found"}
                ],
            }
        else:
            cand["gate"] = run_gate(
                cand, redacted[n.record_id], scoring, mode="ingest", check_url=False
            ).model_dump()
        candidates.append(cand)
    return candidates, excluded


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n")


def read_jsonl(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def run_ingest(sources: list[str]) -> dict[str, Any]:
    scoring = load_scoring()
    client = PoliteClient()
    try:
        notices = fetch_notices(client, scoring, sources)
    finally:
        client.close()
    candidates, excluded = process(notices, scoring)
    write_jsonl(STAGE1_PATH, candidates)
    write_jsonl(EXCLUDED_PATH, excluded)
    by_market = Counter(c["market"] for c in candidates)
    passed = Counter(c["market"] for c in candidates if c["gate"]["passed"])
    reasons = Counter(chk["code"] for c in candidates for chk in c["gate"]["checks"] if not chk["passed"])
    return {
        "fetched": len(notices),
        "excluded": Counter(e["reason"] for e in excluded),
        "candidates": dict(by_market),
        "gate_passed_g1_g9": dict(passed),
        "failure_codes": dict(reasons),
    }
