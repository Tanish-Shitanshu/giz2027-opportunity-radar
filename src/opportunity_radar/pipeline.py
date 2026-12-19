"""Score every candidate, select 25 records per market, run live G10 checks on the shortlist and export."""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from typing import Any

from opportunity_radar.derive import derive
from opportunity_radar.export import to_csv, to_json
from opportunity_radar.gate import locate, run_gate
from opportunity_radar.httpclient import PoliteClient
from opportunity_radar.ingest import STAGE1_PATH, read_jsonl, write_jsonl
from opportunity_radar.models import Record
from opportunity_radar.scoring.config import load_scoring
from opportunity_radar.scoring.embed import load_scores
from opportunity_radar.scoring.score import score
from opportunity_radar.settings import DATA_DIR, ROOT
from opportunity_radar.verify import live_url_check

CANDIDATES_PATH = DATA_DIR / "candidates.jsonl"
RECORDS_JSON = DATA_DIR / "records_50.json"
RECORDS_CSV = DATA_DIR / "records_50.csv"
URL_CHECKS_PATH = DATA_DIR / "url_checks.json"
STAGE_RANK = {"award": 3, "direct_open": 2, "tender_open": 2, "tender_expired": 2, "planning": 1}


def scored_at(scoring: dict[str, Any]) -> str:
    return f"{scoring['as_of']}T00:00:00+05:30"


def snapshot(candidate: dict[str, Any]) -> str:
    return (ROOT / candidate["source"]["snapshot_path"]).read_text(encoding="utf-8")


def add_offsets(candidate: dict[str, Any], text: str) -> None:
    facts = candidate["facts"]
    if facts.get("fact_quote"):
        facts["fact_quote"]["char_start"], facts["fact_quote"]["char_end"] = locate(
            facts["fact_quote"]["text"], text
        )
    for span in facts.get("evidence_spans") or []:
        span["char_start"], span["char_end"] = locate(span["text"], text)


def score_all(candidates: list[dict[str, Any]], scoring: dict[str, Any]) -> None:
    semantic = load_scores(scoring["relevance"]["witness_semantic"])
    ts = scored_at(scoring)
    for c in candidates:
        if not c["facts"].get("fact_quote"):
            c["derived"] = None
            c["assessment"] = None
            continue
        add_offsets(c, snapshot(c))
        c["derived"] = derive(c, scoring)
        c["assessment"] = score(c["facts"], c["derived"], semantic.get(c["id"]), scoring, ts)


def buyer_key(c: dict[str, Any]) -> str:
    return c["facts"].get("buyer") or c["facts"].get("project") or c["id"]


def dedupe(eligible: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep one record per procedure: the latest stage, then the latest publication."""
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in eligible:
        groups[c["hints"].get("procedure_key") or c["id"]].append(c)
    kept: list[dict[str, Any]] = []
    for members in groups.values():
        members.sort(
            key=lambda c: (STAGE_RANK[c["derived"]["stage"]], c["facts"]["publication_date"], c["id"]),
            reverse=True,
        )
        head, rest = members[0], members[1:]
        head["facts"]["related_notices"] = sorted(m["id"] for m in rest)
        for m in rest:
            m["selection"] = {
                "selected": False,
                "code": "SUPERSEDED",
                "reason": f"superseded by {head['id']} (same procedure)",
            }
        kept.append(head)
    return kept


def select_market(
    candidates: list[dict[str, Any]],
    market: str,
    scoring: dict[str, Any],
    client: PoliteClient | None,
    url_checks: dict[str, Any],
) -> list[dict[str, Any]]:
    sel_cfg = scoring["selection"]
    pool = [c for c in candidates if c["market"] == market and c.get("assessment")]
    eligible = []
    for c in pool:
        if not c["gate"]["passed"]:
            c["selection"] = {
                "selected": False,
                "code": "GATE_REJECTED",
                "reason": "gate rejected: "
                + ", ".join(ch["code"] for ch in c["gate"]["checks"] if not ch["passed"]),
            }
        elif c["assessment"]["relevance"] < sel_cfg["min_relevance"]:
            c["selection"] = {
                "selected": False,
                "code": "LOW_RELEVANCE",
                "reason": f"relevance {c['assessment']['relevance']} below {sel_cfg['min_relevance']}",
            }
        else:
            eligible.append(c)
    ranked = sorted(
        dedupe(eligible),
        key=lambda c: (-c["assessment"]["opportunity"], -c["assessment"]["relevance"], c["id"]),
    )
    per_buyer: Counter[str] = Counter()
    chosen: list[dict[str, Any]] = []
    for c in ranked:
        if len(chosen) == sel_cfg["per_market"]:
            c["selection"] = {"selected": False, "code": "BELOW_TOP_25", "reason": "ranked below the top 25"}
            continue
        key = buyer_key(c)
        if per_buyer[key] >= sel_cfg["max_per_buyer"]:
            c["selection"] = {
                "selected": False,
                "code": "BUYER_CAP",
                "reason": f"max {sel_cfg['max_per_buyer']} records per buyer reached",
            }
            continue
        if c["id"] not in url_checks:
            if client is None:
                c["selection"] = {
                    "selected": False,
                    "code": "NO_URL_CHECK",
                    "reason": "no live URL check available (offline build)",
                }
                continue
            url_checks[c["id"]], _ = live_url_check(client, c)
        c["source"]["url_check"] = url_checks[c["id"]]
        result = run_gate(c, snapshot(c), scoring, mode="ingest")
        c["gate"] = result.model_dump()
        if not result.passed:
            c["selection"] = {
                "selected": False,
                "code": "GATE_REJECTED",
                "reason": "gate rejected: " + ", ".join(result.failed_codes),
            }
            continue
        per_buyer[key] += 1
        c["selection"] = {
            "selected": True,
            "code": "SELECTED",
            "reason": f"rank {len(chosen) + 1} in {market} by opportunity",
        }
        chosen.append(c)
    return chosen


def to_record(c: dict[str, Any]) -> dict[str, Any]:
    record = {k: c[k] for k in ("id", "market", "source", "facts", "derived", "gate", "assessment")}
    record["workflow"] = {"status": "new", "history": []}
    return Record.model_validate(record).model_dump(mode="json")


def public_candidate(c: dict[str, Any]) -> dict[str, Any]:
    out = {
        k: c.get(k) for k in ("id", "market", "source", "facts", "derived", "gate", "assessment", "selection")
    }
    out["hints"] = {"procedure_key": c["hints"].get("procedure_key")}
    return out


def write_schema() -> None:
    schema = Record.model_json_schema()
    schema["title"] = "Opportunity record (Global Business Opportunity Radar)"
    (ROOT / "docs" / "schema.json").write_text(
        json.dumps(schema, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


def run_build(live: bool = True) -> dict[str, Any]:
    scoring = load_scoring()
    candidates = read_jsonl(STAGE1_PATH)
    score_all(candidates, scoring)
    url_checks: dict[str, Any] = json.loads(URL_CHECKS_PATH.read_text()) if URL_CHECKS_PATH.exists() else {}
    client = PoliteClient(use_cache=False) if live else None
    try:
        chosen = {m: select_market(candidates, m, scoring, client, url_checks) for m in ("DE", "IN")}
    finally:
        if client:
            client.close()
    URL_CHECKS_PATH.write_text(json.dumps(url_checks, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    for c in candidates:
        c.setdefault(
            "selection",
            {"selected": False, "code": "NOT_SCORED", "reason": "no quotable sentence; not scored"},
        )
    records = [to_record(c) for m in ("DE", "IN") for c in chosen[m]]
    write_jsonl(CANDIDATES_PATH, [public_candidate(c) for c in candidates])
    meta = {
        "title": "Global Business Opportunity Radar",
        "as_of": str(scoring["as_of"]),
        "config_version": str(scoring["version"]),
        "config_sha256": scoring["_sha256"],
        "count": len(records),
    }
    RECORDS_JSON.write_text(to_json(records, meta), encoding="utf-8")
    write_schema()
    RECORDS_CSV.write_text(to_csv(records), encoding="utf-8")
    return {
        "candidates": Counter(c["market"] for c in candidates),
        "selected": {m: len(v) for m, v in chosen.items()},
        "url_checks": len(url_checks),
        "selection_codes": Counter(f"{c['market']}:{c['selection']['code']}" for c in candidates),
    }
