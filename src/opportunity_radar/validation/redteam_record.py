"""Per-record view of the red-team run: the same operators, skip rule, gate and fuzzy baseline as run_redteam.

Summing these results over the 50 records reproduces reports/redteam.json exactly (tested), so the
Gate Lab arena can show a single record's attacks without changing the published numbers.
"""

from __future__ import annotations

from typing import Any

from opportunity_radar.gate import run_gate
from opportunity_radar.normalize import normalize
from opportunity_radar.validation.redteam import OPERATORS, fuzzy_accepts


def record_attacks(
    record: dict[str, Any],
    snapshot: str,
    scoring: dict[str, Any],
    other_quotes: list[str],
    fuzzy_threshold: float = 90.0,
) -> list[dict[str, Any]]:
    norm = normalize(snapshot)
    quote = record["facts"]["fact_quote"]["text"]
    ctx = {"lang": record["facts"]["fact_quote"]["lang"], "snapshot": snapshot, "other_quotes": other_quotes}
    out = []
    for op in OPERATORS:
        mutated = op.apply(quote, ctx)
        if mutated is None:
            out.append({"code": op.code, "label": op.label, "status": "not_applicable"})
            continue
        if normalize(mutated) in norm:
            out.append(
                {"code": op.code, "label": op.label, "status": "not_a_hallucination", "mutated": mutated}
            )
            continue
        result = run_gate(record, snapshot, scoring, mode="offline", quote_override=mutated)
        accepted, score = fuzzy_accepts(mutated, norm, fuzzy_threshold)
        out.append(
            {
                "code": op.code,
                "label": op.label,
                "status": "attacked",
                "mutated": mutated,
                "gate_passed": result.passed,
                "gate_failed": result.failed_codes,
                "fuzzy_score": score,
                "fuzzy_accepts": accepted,
            }
        )
    return out
