"""Compute relevance, opportunity and confidence for one candidate, with a full score receipt."""

from __future__ import annotations

from typing import Any

from opportunity_radar.scoring import confidence as conf
from opportunity_radar.scoring import opportunity as opp
from opportunity_radar.scoring import relevance as rel


def score(
    facts: dict[str, Any],
    derived: dict[str, Any],
    similarity: float | None,
    scoring: dict[str, Any],
    scored_at: str,
    disable: frozenset[str] = frozenset(),
) -> dict[str, Any]:
    """``disable`` switches off named components (semantic, size_fit, timing) for ablation runs only."""
    r_cfg = scoring["relevance"]
    o_cfg = scoring["opportunity"]
    c_cfg = scoring["confidence"]

    w1, w1_basis, cat_present = rel.category_witness(
        facts.get("cpv_codes") or [], facts.get("procurement_group"), r_cfg["witness_category"]
    )
    w2, w2_basis = rel.keyword_witness(
        facts.get("evidence_spans") or [], r_cfg["witness_keyword"]["families"]
    )
    sim = None if "semantic" in disable else similarity
    w3, m = rel.semantic_witness(sim, r_cfg["witness_semantic"])
    p, p_basis = rel.penalty(facts["title_original"], facts.get("cpv_codes") or [], scoring)
    r_value = rel.relevance(w1, w2, w3, p)

    factors = {
        "relevance": r_value / 100.0,
        "size_fit": 1.0
        if "size_fit" in disable
        else opp.size_fit(derived.get("value_eur"), o_cfg["size_fit"]),
        "timing": 1.0
        if "timing" in disable
        else opp.timing(derived["stage"], derived["age_days"], o_cfg["timing"]),
        "actionability": opp.actionability(
            bool(facts.get("winners")),
            bool(facts.get("buyer")),
            derived["procurement_access"],
            o_cfg["actionability"],
        ),
    }
    o_value = opp.opportunity(factors, o_cfg["exponents"], o_cfg["floor"])

    has_text = bool(facts.get("fact_quote"))
    present = {
        "category": cat_present,
        "keyword": has_text,
        "semantic": sim is not None,
        "value": derived.get("value_eur") is not None,
        "stage_date": bool(derived.get("stage") and facts.get("publication_date")),
        "contact": bool(facts.get("winners") or facts.get("buyer")),
    }
    cov = conf.coverage(present, c_cfg["coverage_weights"])
    witnesses = {
        "category": w1 if cat_present else None,
        "keyword": w2 if has_text else None,
        "semantic": w3 if sim is not None else None,
    }
    agr = conf.agreement(witnesses, c_cfg["vote_threshold"])
    c_value = round(cov * agr, 2)

    return {
        "relevance": round(r_value, 1),
        "opportunity": round(o_value, 1),
        "confidence": c_value,
        "confidence_band": conf.band(c_value, c_cfg["bands"]),
        "breakdown": {
            "witnesses": {"category": round(w1, 4), "keyword": round(w2, 4), "semantic": round(w3, 4)},
            "witness_basis": {
                "category": w1_basis,
                "keyword": w2_basis,
                "semantic": None if sim is None else f"cosine {sim:.4f}, m {m:.4f}",
            },
            "semantic_similarity": sim,
            "penalty": p,
            "penalty_basis": p_basis,
            "factors": {k: round(v, 4) for k, v in factors.items()},
            "exponents": dict(o_cfg["exponents"]),
            "present": present,
            "coverage": round(cov, 4),
            "agreement": round(agr, 4),
            "disabled": sorted(disable),
        },
        "config_version": str(scoring["version"]),
        "config_sha256": scoring["_sha256"],
        "models": {
            "embedding": f"{r_cfg['witness_semantic']['model']}@{r_cfg['witness_semantic']['revision']}"
        },
        "scored_at": scored_at,
    }
