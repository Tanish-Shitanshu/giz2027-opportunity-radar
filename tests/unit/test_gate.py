from __future__ import annotations

import copy
from datetime import timedelta

from gate_helpers import NOW, with_quote

from opportunity_radar.gate import run_gate


def gate(record, snapshot, scoring, **kw):
    return run_gate(record, snapshot, scoring, now=kw.pop("now", NOW), **kw)


def failed(result) -> set[str]:
    return set(result.failed_codes)


def quote_of(record) -> str:
    return record["facts"]["fact_quote"]["text"]


def test_genuine_record_passes_all_checks(real, scoring):
    record, snapshot = real
    result = gate(record, snapshot, scoring)
    assert result.passed, result.failed_codes
    assert [c.code for c in result.checks][0] == "G1_SOURCE_ALLOWLIST"
    assert len(result.checks) == 10


def test_whitespace_and_linebreak_variants_pass(real, scoring):
    record, snapshot = real
    variant = "  " + quote_of(record).replace(" ", "\n   ", 3) + "\t"
    assert gate(with_quote(record, variant), snapshot, scoring).passed


def test_unicode_variants_pass(real, scoring):
    record, snapshot = real
    q = quote_of(record)
    variant = q.replace("-", "–").replace(" ", " ", 2)
    variant = variant[:3] + "­" + variant[3:] + "​"
    assert gate(with_quote(record, variant), snapshot, scoring).passed


def test_invented_sentence_rejected(real, scoring):
    record, snapshot = real
    invented = "The contractor will supply 4,000 m2 of aluminium formwork panels for the new metro depot."
    result = gate(with_quote(record, invented), snapshot, scoring)
    assert "G3_QUOTE_PRESENT" in failed(result)


def test_single_character_change_rejected(real, scoring):
    record, snapshot = real
    q = quote_of(record)
    i = next(i for i, ch in enumerate(q) if ch.isalpha() and i > 5)
    mutated = q[:i] + ("x" if q[i] != "x" else "y") + q[i + 1 :]
    assert "G3_QUOTE_PRESENT" in failed(gate(with_quote(record, mutated), snapshot, scoring))


def test_changed_number_rejected(real, scoring):
    record, snapshot = real
    q = quote_of(record)
    i = next(i for i, ch in enumerate(q) if ch.isdigit())
    mutated = q[:i] + str((int(q[i]) + 1) % 10) + q[i + 1 :]
    assert "G3_QUOTE_PRESENT" in failed(gate(with_quote(record, mutated), snapshot, scoring))


def test_swapped_entity_rejected(in_real, scoring):
    record, snapshot = in_real
    mutated = quote_of(record).replace("Almora", "Nainital")
    assert mutated != quote_of(record)
    assert "G3_QUOTE_PRESENT" in failed(gate(with_quote(record, mutated), snapshot, scoring))


def test_spliced_quote_rejected(in_real, scoring):
    record, snapshot = in_real
    first = "Construction of 60m steel Motor Bridge in Almora- Sainar-Chan Motor Road."
    second = "Construction of 60M Span Steel Truss Motor Bridge Over Kosi River"
    spliced = first + " " + second
    assert first in snapshot and second in snapshot
    assert "G3_QUOTE_PRESENT" in failed(gate(with_quote(record, spliced), snapshot, scoring))


def test_quote_from_another_notice_rejected(de_real, in_real, scoring):
    de_record, _ = de_real
    in_record, in_snapshot = in_real
    borrowed = with_quote(in_record, quote_of(de_record))
    assert "G3_QUOTE_PRESENT" in failed(gate(borrowed, in_snapshot, scoring))


def test_ellipsis_join_rejected(real, scoring):
    record, snapshot = real
    words = quote_of(record).split()
    joined = " ".join(words[:4]) + " ... " + " ".join(words[-5:])
    result = failed(gate(with_quote(record, joined), snapshot, scoring))
    assert {"G3_QUOTE_PRESENT", "G5_QUOTE_UNEDITED"} <= result


def test_bracket_insertion_rejected(real, scoring):
    record, snapshot = real
    words = quote_of(record).split()
    edited = " ".join(words[:3] + ["[sic]"] + words[3:])
    assert "G5_QUOTE_UNEDITED" in failed(gate(with_quote(record, edited), snapshot, scoring))


def test_too_short_quote_rejected_even_if_present(real, scoring):
    record, snapshot = real
    short = " ".join(quote_of(record).split()[:4])
    result = gate(with_quote(record, short), snapshot, scoring)
    assert failed(result) == {"G4_QUOTE_LENGTH"}


def test_too_long_quote_rejected(de_real, scoring):
    record, snapshot = de_real
    from opportunity_radar.normalize import normalize

    long_quote = " ".join(normalize(snapshot).split()[:70])
    assert "G4_QUOTE_LENGTH" in failed(gate(with_quote(record, long_quote), snapshot, scoring))


def test_pii_quote_rejected(in_real, scoring):
    record, snapshot = in_real
    quote = "For clarifications contact the engineer at works.division@example.org before the pre-bid meeting today."
    result = gate(with_quote(record, quote), snapshot + "\n" + quote, scoring)
    assert "G6_QUOTE_NO_PII" in failed(result)


def test_non_allowlisted_url_rejected(real, scoring):
    record, snapshot = real
    bad = copy.deepcopy(record)
    bad["source"]["url"] = "https://example.com/notice/123"
    assert "G1_SOURCE_ALLOWLIST" in failed(gate(bad, snapshot, scoring))


def test_plain_http_url_rejected(real, scoring):
    record, snapshot = real
    bad = copy.deepcopy(record)
    bad["source"]["url"] = bad["source"]["url"].replace("https://", "http://")
    assert "G1_SOURCE_ALLOWLIST" in failed(gate(bad, snapshot, scoring))


def test_out_of_window_date_rejected(real, scoring):
    record, snapshot = real
    old = {**scoring, "as_of": "2028-06-01"}
    assert "G7_DATE_IN_WINDOW" in failed(gate(record, snapshot, old))


def test_tampered_snapshot_rejected(real, scoring):
    record, snapshot = real
    tampered = snapshot.replace("Construction", "Construktion", 1).replace("Ortbeton", "Ortbeton ", 1)
    assert "G2_SNAPSHOT_INTEGRITY" in failed(gate(record, tampered, scoring))


def test_ungrounded_buyer_rejected(de_real, scoring):
    record, snapshot = de_real
    bad = copy.deepcopy(record)
    bad["facts"]["buyer"] = "Stadt Musterhausen"
    result = gate(bad, snapshot, scoring)
    assert failed(result) == {"G8_FIELD_GROUNDING"}
    assert "buyer" in next(c.detail for c in result.checks if c.code == "G8_FIELD_GROUNDING")


def test_ungrounded_value_rejected(real, scoring):
    record, snapshot = real
    bad = copy.deepcopy(record)
    bad["facts"]["value"]["amount"] = bad["facts"]["value"]["amount"] * 10
    detail = next(c.detail for c in gate(bad, snapshot, scoring).checks if c.code == "G8_FIELD_GROUNDING")
    assert "value.amount" in detail


def test_ungrounded_winner_rejected(real, scoring):
    record, snapshot = real
    bad = copy.deepcopy(record)
    bad["facts"]["winners"] = ["Imaginary Formwork Systems GmbH"]
    assert "G8_FIELD_GROUNDING" in failed(gate(bad, snapshot, scoring))


def test_evidence_span_without_claimed_keyword_rejected(real, scoring):
    record, snapshot = real
    bad = copy.deepcopy(record)
    bad["facts"]["evidence_spans"][0]["supports"] = "keyword:formwork:falsework"
    result = gate(bad, snapshot, scoring)
    assert "G9_EVIDENCE_BINDING" in failed(result)


def test_evidence_span_not_in_source_rejected(real, scoring):
    record, snapshot = real
    bad = copy.deepcopy(record)
    bad["facts"]["evidence_spans"][0]["text"] = (
        "Schalung und Lehrgerüst für den Neubau einer Brücke über den Fluss werden benötigt."
    )
    bad["facts"]["evidence_spans"][0]["supports"] = "keyword:formwork:Schalung"
    assert "G9_EVIDENCE_BINDING" in failed(gate(bad, snapshot, scoring))


def test_stale_url_check_warns_but_passes_offline(real, scoring):
    record, snapshot = real
    result = gate(record, snapshot, scoring, now=NOW + timedelta(days=10))
    g10 = next(c for c in result.checks if c.code == "G10_URL_REACHABLE")
    assert result.passed and g10.warning


def test_missing_url_check_rejected(real, scoring):
    record, snapshot = real
    bad = copy.deepcopy(record)
    bad["source"]["url_check"] = {}
    assert "G10_URL_REACHABLE" in failed(gate(bad, snapshot, scoring))


def test_divergence_position_reported(in_real, scoring):
    record, snapshot = in_real
    q = quote_of(record)
    mutated = q[:20] + "Q" + q[21:]
    g3 = next(
        c for c in gate(with_quote(record, mutated), snapshot, scoring).checks if c.code == "G3_QUOTE_PRESENT"
    )
    assert "first divergence at character 20" in g3.detail


def test_gate_is_case_sensitive(real, scoring):
    record, snapshot = real
    assert "G3_QUOTE_PRESENT" in failed(gate(with_quote(record, quote_of(record).upper()), snapshot, scoring))
