from __future__ import annotations

import json
import random

import pytest

from opportunity_radar.derive import derive
from opportunity_radar.scoring import confidence as conf
from opportunity_radar.scoring import opportunity as opp
from opportunity_radar.scoring import relevance as rel
from opportunity_radar.scoring.score import score


def test_worked_example_reproduces_plan():
    from opportunity_radar.scoring.config import load_scoring

    scoring = load_scoring("1.0.0")
    assert scoring["version"] == "1.0.0"
    r = rel.relevance(0.6, 0.6, 0.32, 0.0)
    assert round(r, 1) == 89.1
    factors = {"relevance": r / 100, "size_fit": 1.0, "timing": 0.556, "actionability": 0.6}
    o = opp.opportunity(factors, scoring["opportunity"]["exponents"], scoring["opportunity"]["floor"])
    assert round(o, 1) == 74.6
    assert round(o) == 75
    assert conf.agreement({"category": 0.6, "keyword": 0.6, "semantic": 0.32}, 0.25) == 1.0


def test_scores_always_within_bounds(scoring):
    rng = random.Random(42)
    exps, floor = scoring["opportunity"]["exponents"], scoring["opportunity"]["floor"]
    for _ in range(2000):
        w = [rng.random() for _ in range(3)]
        w[2] *= 0.4
        p = rng.choice([0.0, 0.3, 0.8])
        r = rel.relevance(*w, p)
        factors = {
            "relevance": r / 100,
            "size_fit": rng.random(),
            "timing": rng.random(),
            "actionability": rng.random(),
        }
        o = opp.opportunity(factors, exps, floor)
        assert 0.0 <= r <= 100.0 and 0.0 <= o <= 100.0


def test_noisy_or_is_monotonic():
    base = rel.noisy_or([0.3, 0.2])
    assert rel.noisy_or([0.3, 0.2, 0.1]) >= base
    assert rel.noisy_or([0.3, 0.2, 0.0]) == pytest.approx(base)


def test_max_within_family_no_stacking(scoring):
    families = scoring["relevance"]["witness_keyword"]["families"]
    spans = [
        {"id": 1, "supports": "keyword:insitu:Stahlbeton"},
        {"id": 2, "supports": "keyword:insitu:Ortbeton"},
        {"id": 3, "supports": "keyword:general:Neubau"},
        {"id": 4, "supports": "segment:Bridges & tunnels:Brücke"},
    ]
    w, basis = rel.keyword_witness(spans, families)
    assert w == families["insitu"]["weight"] and "insitu" in basis


def test_ai_witness_alone_is_capped_at_40(scoring):
    w3, m = rel.semantic_witness(0.99, scoring["relevance"]["witness_semantic"])
    assert m == 1.0
    assert rel.relevance(0.0, 0.0, w3, 0.0) == pytest.approx(40.0)


def test_semantic_mapping_is_clipped(scoring):
    cfg = scoring["relevance"]["witness_semantic"]
    mid = (cfg["s_low"] + cfg["s_high"]) / 2
    assert rel.semantic_witness(cfg["s_low"] - 0.05, cfg)[0] == 0.0
    assert rel.semantic_witness(mid, cfg)[0] == pytest.approx(cfg["cap"] / 2)
    assert rel.semantic_witness(cfg["s_high"] + 0.05, cfg)[0] == pytest.approx(cfg["cap"])
    assert rel.semantic_witness(None, cfg) == (0.0, None)


def test_penalty_scales_relevance():
    assert rel.relevance(0.6, 0.6, 0.32, 0.3) == pytest.approx(rel.relevance(0.6, 0.6, 0.32, 0.0) * 0.7)


def test_only_semantics_of_exclusion_penalty(scoring):
    assert rel.penalty("Wartung der Kläranlage Nord", [], scoring)[0] == 0.8
    assert rel.penalty("Neubau und Wartung der Kläranlage Nord", [], scoring)[0] == 0.0
    assert rel.penalty("Cleaning of drainage holes at Kadana dam", [], scoring)[0] == 0.8
    assert rel.penalty("Sanierung der Brücke", [], scoring)[0] == 0.3
    assert rel.penalty("Neubau Rathaus", ["45453000"], scoring) == (0.3, "cpv:45453000:renovation")


def test_category_witness_longest_prefix(scoring):
    cfg = scoring["relevance"]["witness_category"]
    assert rel.category_witness(["45262310"], None, cfg)[0] == 0.6
    assert rel.category_witness(["45221110"], None, cfg)[0] == 0.5
    assert rel.category_witness(["45233139"], None, cfg)[0] == 0.05
    assert rel.category_witness(["45233120"], None, cfg)[0] == 0.2
    assert rel.category_witness(["45310000"], None, cfg)[0] == 0.0
    assert rel.category_witness(["45310000", "45214200"], None, cfg)[0] == 0.4
    assert rel.category_witness([], "CW", cfg) == (0.3, "wb:procurement_group=CW", True)
    assert rel.category_witness([], None, cfg)[2] is False


def test_zero_relevance_means_zero_opportunity(scoring):
    factors = {"relevance": 0.0, "size_fit": 1.0, "timing": 1.0, "actionability": 1.0}
    assert opp.opportunity(factors, scoring["opportunity"]["exponents"], 0.01) == 0.0


def test_factor_floor(scoring):
    exps = scoring["opportunity"]["exponents"]
    a = opp.opportunity({"relevance": 0.5, "size_fit": 1.0, "timing": 0.0, "actionability": 1.0}, exps, 0.01)
    b = opp.opportunity({"relevance": 0.5, "size_fit": 1.0, "timing": 0.01, "actionability": 1.0}, exps, 0.01)
    assert a == pytest.approx(b) and a > 0


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (None, 0.5),
        (50_000, 0.2),
        (100_000, 0.2),
        (1_000_000, 1.0),
        (50_000_000, 1.0),
        (500_000_000, 0.4),
        (2e9, 0.4),
    ],
)
def test_size_fit_breakpoints(scoring, value, expected):
    assert opp.size_fit(value, scoring["opportunity"]["size_fit"]) == pytest.approx(expected)


def test_size_fit_is_continuous_and_log_shaped(scoring):
    cfg = scoring["opportunity"]["size_fit"]
    assert opp.size_fit(316_227.77, cfg) == pytest.approx(0.6, abs=1e-6)
    assert opp.size_fit(158_113_883, cfg) == pytest.approx(0.7, abs=1e-6)


def test_half_life(scoring):
    cfg = scoring["opportunity"]["timing"]
    assert opp.timing("award", 60, cfg) == pytest.approx(0.45)
    assert opp.timing("planning", 180, cfg) == pytest.approx(0.20)
    assert opp.timing("award", 0, cfg) == pytest.approx(0.90)


def test_actionability_combinations(scoring):
    cfg = scoring["opportunity"]["actionability"]
    assert opp.actionability(True, True, "open", cfg) == 1.0
    assert opp.actionability(False, True, "domestic", cfg) == pytest.approx(0.30)
    assert opp.actionability(False, False, "unknown", cfg) == pytest.approx(0.24)


def test_confidence_bands_and_ties(scoring):
    bands = scoring["confidence"]["bands"]
    assert (
        conf.band(0.75, bands) == "high"
        and conf.band(0.74, bands) == "medium"
        and conf.band(0.49, bands) == "low"
    )
    assert conf.agreement({"category": 0.3, "keyword": 0.0, "semantic": None}, 0.25) == 0.5
    assert conf.agreement({"category": None, "keyword": None, "semantic": None}, 0.25) == 0.0


def _candidate(notice_type: str, deadline: str | None, pub: str = "2026-11-01", source: str = "TED") -> dict:
    return {
        "source": {"name": source},
        "facts": {
            "publication_date": pub,
            "notice_type": notice_type,
            "title_original": "Neubau Rathaus Rohbauarbeiten",
            "deadline": deadline,
            "cpv_codes": ["45210000"],
            "procurement_method": "open",
            "value": {"amount": 2_000_000, "currency": "EUR"},
            "fact_quote": {"text": "Rohbauarbeiten in Stahlbeton für den Neubau des Rathauses"},
            "evidence_spans": [],
            "winners": [],
            "buyer": "Stadt Beispiel",
        },
        "hints": {"contract_nature": "works", "access": "unknown"},
    }


def test_stage_mapping(scoring):
    assert derive(_candidate("can-standard", None), scoring)["stage"] == "award"
    assert derive(_candidate("pin-only", None), scoring)["stage"] == "planning"
    assert derive(_candidate("cn-standard", "2027-01-15"), scoring)["stage"] == "tender_open"
    assert derive(_candidate("cn-standard", "2026-11-20"), scoring)["stage"] == "tender_expired"
    assert derive(_candidate("cn-standard", None, pub="2026-12-10"), scoring)["stage"] == "tender_open"
    assert derive(_candidate("cn-standard", None, pub="2026-09-01"), scoring)["stage"] == "tender_expired"
    wb = derive(_candidate("Invitation for Bids", "2027-01-08", source="WB"), scoring)
    assert wb["stage"] == "tender_open" and wb["procurement_access"] == "unknown"


def test_unknown_value_lowers_size_fit_and_coverage(scoring):
    c = _candidate("can-standard", None)
    d_known = derive(c, scoring)
    c["facts"]["value"] = {"amount": None, "currency": None}
    d_unknown = derive(c, scoring)
    a_known = score(c["facts"], d_known, 0.5, scoring, "t")
    a_unknown = score(c["facts"], d_unknown, 0.5, scoring, "t")
    assert a_unknown["breakdown"]["factors"]["size_fit"] == 0.5
    assert a_unknown["breakdown"]["coverage"] < a_known["breakdown"]["coverage"]


def test_rescoring_is_byte_identical(scoring):
    c = _candidate("can-standard", None)
    d = derive(c, scoring)
    first = json.dumps(score(c["facts"], d, 0.51, scoring, "2026-12-19"), sort_keys=True)
    second = json.dumps(score(c["facts"], derive(c, scoring), 0.51, scoring, "2026-12-19"), sort_keys=True)
    assert first == second


def test_shipped_records_rescore_identically(scoring):
    from opportunity_radar.pipeline import RECORDS_JSON, scored_at
    from opportunity_radar.scoring.embed import load_scores

    semantic = load_scores(scoring["relevance"]["witness_semantic"])
    records = json.loads(RECORDS_JSON.read_text(encoding="utf-8"))["records"]
    for r in records:
        candidate = {**r, "hints": {"contract_nature": r["facts"].get("contract_nature")}}
        fresh = score(r["facts"], r["derived"], semantic.get(r["id"]), scoring, scored_at(scoring))
        assert fresh == r["assessment"], r["id"]
        assert derive(candidate, scoring)["stage"] == r["derived"]["stage"]
