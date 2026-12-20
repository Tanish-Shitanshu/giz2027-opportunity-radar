"""Checks on the shipped deliverable files (offline)."""

from __future__ import annotations

import csv
import io
import json
from datetime import date, timedelta

from opportunity_radar.export import CSV_COLUMNS, to_csv
from opportunity_radar.models import Record
from opportunity_radar.pipeline import CANDIDATES_PATH, RECORDS_CSV, RECORDS_JSON
from opportunity_radar.redact import contains_pii
from opportunity_radar.settings import ROOT


def records() -> list[dict]:
    return json.loads(RECORDS_JSON.read_text(encoding="utf-8"))["records"]


def test_fifty_records_twenty_five_per_market():
    rs = records()
    assert len(rs) == 50
    assert sum(r["market"] == "DE" for r in rs) == 25 and sum(r["market"] == "IN" for r in rs) == 25
    assert len({r["id"] for r in rs}) == 50


def test_records_in_window_gated_and_complete(scoring):
    as_of = date.fromisoformat(str(scoring["as_of"]))
    start = as_of - timedelta(days=scoring["window_days"])
    for r in records():
        Record.model_validate(r)
        assert start <= date.fromisoformat(r["facts"]["publication_date"]) <= as_of
        assert r["gate"]["passed"] and not any(c["skipped"] for c in r["gate"]["checks"])
        assert r["source"]["url"].startswith("https://") and r["source"]["url_check"]["content_confirmed"]
        assert r["facts"]["fact_quote"]["text"] and r["derived"]["segment"]["label"]
        assert 0 <= r["assessment"]["relevance"] <= 100 and 0 <= r["assessment"]["opportunity"] <= 100
        assert 0 <= r["assessment"]["confidence"] <= 1
        assert r["assessment"]["config_version"] == scoring["version"]
        assert r["assessment"]["config_sha256"] == scoring["_sha256"]


def test_selection_respects_relevance_floor_and_buyer_cap(scoring):
    per_buyer: dict[str, int] = {}
    for r in records():
        assert r["assessment"]["relevance"] >= scoring["selection"]["min_relevance"]
        key = r["facts"].get("buyer") or r["facts"].get("project") or r["id"]
        per_buyer[key] = per_buyer.get(key, 0) + 1
    assert max(per_buyer.values()) <= scoring["selection"]["max_per_buyer"]


def test_csv_matches_json():
    rows = list(csv.DictReader(io.StringIO(RECORDS_CSV.read_text(encoding="utf-8"))))
    assert list(rows[0].keys()) == CSV_COLUMNS
    assert [r["id"] for r in rows] == [r["id"] for r in records()]
    assert RECORDS_CSV.read_text(encoding="utf-8") == to_csv(records())


def test_export_carries_config_version_and_hash(scoring):
    payload = json.loads(RECORDS_JSON.read_text(encoding="utf-8"))
    assert payload["meta"]["config_version"] == scoring["version"]
    assert payload["meta"]["config_sha256"] == scoring["_sha256"]
    rows = list(csv.DictReader(io.StringIO(RECORDS_CSV.read_text(encoding="utf-8"))))
    assert {r["config_version"] for r in rows} == {scoring["version"]}


def test_json_records_validate_against_published_schema():
    schema = json.loads((ROOT / "docs" / "schema.json").read_text(encoding="utf-8"))
    required = set(schema["required"])
    for r in records():
        assert required <= set(r)


def _strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for v in node.values():
            yield from _strings(v)
    elif isinstance(node, list):
        for v in node:
            yield from _strings(v)


def test_no_pii_in_shipped_facts():
    for r in records():
        for text in _strings(r["facts"]):
            hits = [h for h in contains_pii(text) if h != "redaction-token"]
            assert not hits, (r["id"], text[:80], hits)


def test_no_emails_or_phones_in_any_shipped_snapshot_or_candidate():
    from opportunity_radar.redact import EMAIL, PHONE_IN_MOBILE, PHONE_INTL, PHONE_LABELLED

    texts = [CANDIDATES_PATH.read_text(encoding="utf-8")]
    texts += [p.read_text(encoding="utf-8") for p in (ROOT / "data" / "snapshots").glob("*.txt")]
    for text in texts:
        for pattern in (EMAIL, PHONE_LABELLED, PHONE_INTL, PHONE_IN_MOBILE):
            assert not pattern.search(text), pattern.pattern


def test_archived_v1_0_records_are_reproducible_v1_0_output():
    from opportunity_radar.pipeline import scored_at
    from opportunity_radar.scoring.config import load_scoring
    from opportunity_radar.scoring.embed import load_scores
    from opportunity_radar.scoring.score import score

    base = load_scoring("1.0.0")
    semantic = load_scores(base["relevance"]["witness_semantic"])
    archived = json.loads(
        (ROOT / "data" / "archive" / "v1.0.0" / "records_50.json").read_text(encoding="utf-8")
    )
    assert (
        archived["meta"]["config_version"] == "1.0.0" and archived["meta"]["config_sha256"] == base["_sha256"]
    )
    for r in archived["records"]:
        assert (
            score(r["facts"], r["derived"], semantic.get(r["id"]), base, scored_at(base)) == r["assessment"]
        ), r["id"]



def test_final_report_and_slides_are_in_place_and_never_rebuilt(tmp_path, monkeypatch):
    """The hand-made final PDFs ship as is (4-page report, 7-slide deck by the author); `radar docs` never rewrites them."""
    import hashlib

    from pypdf import PdfReader

    from opportunity_radar import docs_build

    report = ROOT / "docs" / "technical_report.pdf"
    slides = ROOT / "docs" / "slides.pdf"
    assert report.is_file() and slides.is_file()
    assert len(PdfReader(str(report)).pages) == 4
    deck = PdfReader(str(slides))
    assert len(deck.pages) == 7
    assert "Tanish Shitanshu" in " ".join((p.extract_text() or "") for p in deck.pages)

    before = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (report, slides)}
    for p in (report, slides):
        (tmp_path / p.name).write_bytes(p.read_bytes())
    monkeypatch.setattr(docs_build, "DOCS_DIR", tmp_path)
    monkeypatch.setattr(docs_build, "render", lambda name, n: "demo")
    monkeypatch.setattr(docs_build, "numbers", lambda: {"tests_total": 0, "tests_failed": 0})
    out = docs_build.build_all()
    assert (out["report_pages"], out["slides"]) == (4, 7)
    assert {n: hashlib.sha256((tmp_path / n).read_bytes()).hexdigest() for n in before} == before
