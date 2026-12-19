from __future__ import annotations

from opportunity_radar.normalize import normalize
from opportunity_radar.validation import redteam
from opportunity_radar.validation.sensitivity import run_sensitivity
from opportunity_radar.verify import load_records


def test_redteam_rejects_every_hallucination_and_no_genuine_quote(scoring):
    rep = redteam.run_redteam(load_records(), scoring)
    totals = rep["totals"]
    assert totals["mutations"] >= 400
    assert totals["rejected"] == totals["mutations"]
    assert totals["false_rejections"] == 0
    assert all(o["applicable"] > 0 for o in rep["operators"])


def test_fuzzy_baseline_accepts_small_edits_that_the_gate_rejects(in_real, scoring):
    record, snapshot = in_real
    quote = record["facts"]["fact_quote"]["text"]
    mutated = redteam.mutate("number_alteration", quote, {"lang": "en", "snapshot": snapshot})
    accepted, score = redteam.fuzzy_accepts(mutated, normalize(snapshot))
    assert accepted and score >= 90


def test_every_operator_changes_the_quote(de_real):
    record, snapshot = de_real
    quote = record["facts"]["fact_quote"]["text"]
    ctx = {
        "lang": "de",
        "snapshot": snapshot,
        "other_quotes": ["Construction of a new bridge over the river at the village for the district."],
    }
    for op in redteam.OPERATORS:
        out = op.apply(quote, ctx)
        assert out is None or out != quote, op.code


def test_sensitivity_is_seeded_and_reproduces_baseline(scoring):
    a = run_sensitivity(scoring, runs=20, seed=7)
    b = run_sensitivity(scoring, runs=20, seed=7)
    assert a == b
    assert a["baseline_reproduction_max_abs_error"] <= 0.1
    assert 0.0 <= a["kendall_tau"]["mean"] <= 1.0
