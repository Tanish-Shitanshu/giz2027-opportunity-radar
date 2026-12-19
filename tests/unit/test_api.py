from __future__ import annotations

import csv
import io
import json

import pytest
from fastapi.testclient import TestClient

from opportunity_radar.api.app import Repository, create_app
from opportunity_radar.store import Store


@pytest.fixture(scope="module")
def repo() -> Repository:
    return Repository()


@pytest.fixture
def client(repo, tmp_path) -> TestClient:
    return TestClient(create_app(repo=repo, store=Store(tmp_path / "test.db")))


def first_id(client, **params) -> str:
    return client.get("/api/records", params=params).json()["items"][0]["id"]


def test_list_default_is_fifty_sorted_by_opportunity(client):
    data = client.get("/api/records").json()
    assert data["total"] == 50
    scores = [r["opportunity"] for r in data["items"]]
    assert scores == sorted(scores, reverse=True)


def test_filters_combine(client):
    all_de = client.get("/api/records", params={"market": "DE"}).json()
    assert all_de["total"] == 25 and {r["market"] for r in all_de["items"]} == {"DE"}
    seg = all_de["items"][0]["segment"]
    both = client.get("/api/records", params={"market": "DE", "segment": seg, "min_o": 50}).json()
    assert 0 < both["total"] <= 25
    assert all(r["segment"] == seg and r["opportunity"] >= 50 and r["market"] == "DE" for r in both["items"])
    assert client.get("/api/records", params={"q": "zzzz-no-match"}).json()["total"] == 0


def test_all_scope_includes_rejected_candidates(client):
    data = client.get("/api/records", params={"scope": "all"}).json()
    assert data["total"] > 4000
    assert any(not r["gate_passed"] for r in data["items"])


def test_status_change_persists_and_appends_history(client):
    rid = first_id(client)
    r1 = client.patch(f"/api/records/{rid}/status", json={"status": "reviewed", "reviewer": "Test Reviewer"})
    assert r1.status_code == 200 and r1.json()["from"] == "new"
    r2 = client.patch(
        f"/api/records/{rid}/status", json={"status": "new", "reviewer": "Test Reviewer", "note": "undo"}
    )
    assert r2.status_code == 200
    detail = client.get(f"/api/records/{rid}").json()
    assert detail["status"] == "new" and len(detail["history"]) == 2
    assert client.get("/api/records", params={"status": "reviewed"}).json()["total"] == 0


def test_invalid_status_is_422_with_message(client):
    rid = first_id(client)
    r = client.patch(f"/api/records/{rid}/status", json={"status": "approved"})
    assert r.status_code == 422 and "Allowed" in r.json()["detail"]


def test_unknown_record_is_404(client):
    r = client.get("/api/records/DE-TED-000000-2026")
    assert r.status_code == 404 and "No record" in r.json()["detail"]


def test_csv_export_matches_filtered_view(client):
    params = {"market": "IN", "min_r": 50}
    view = client.get("/api/records", params=params).json()
    r = client.get("/api/export", params={**params, "format": "csv"})
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert [row["id"] for row in rows] == [item["id"] for item in view["items"]]
    assert r.headers["x-export-filename"].endswith(".csv")


def test_json_export_carries_config_and_filters(client, scoring):
    r = client.get("/api/export", params={"format": "json", "market": "DE"})
    payload = json.loads(r.text)
    assert (
        payload["meta"]["config_version"] == scoring["version"]
        and payload["meta"]["config_sha256"] == scoring["_sha256"]
    )
    assert payload["meta"]["filters"]["market"] == "DE" and len(payload["records"]) == 25
    assert all("facts" in rec and "assessment" in rec for rec in payload["records"])


def test_record_detail_has_highlight_context(client):
    rid = first_id(client)
    d = client.get(f"/api/records/{rid}").json()
    ctx = d["quote_context"]
    assert ctx["match"] == d["record"]["facts"]["fact_quote"]["text"]
    assert ctx["char_end"] - ctx["char_start"] == len(ctx["match"])


def test_gate_check_endpoint_rejects_edit_and_reports_fuzzy_baseline(client):
    rid = first_id(client)
    quote = client.get(f"/api/records/{rid}").json()["record"]["facts"]["fact_quote"]["text"]
    ok = client.post("/api/gate/check", json={"record_id": rid, "quote": quote}).json()
    assert ok["passed"]
    edited = quote[:-3] + ("x" if quote[-3] != "x" else "y") + quote[-2:]
    bad = client.post("/api/gate/check", json={"record_id": rid, "quote": edited}).json()
    assert not bad["passed"] and bad["fuzzy_baseline"]["would_accept"]


def test_mutation_presets(client):
    rid = first_id(client)
    ops = [o["code"] for o in client.get("/api/gate/operators").json()]
    assert len(ops) == 10
    r = client.post("/api/gate/mutate", json={"record_id": rid, "operator": "invented_sentence"}).json()
    assert r["mutated"] != r["original"]
    assert client.post("/api/gate/mutate", json={"record_id": rid, "operator": "nope"}).status_code == 422


def test_admin_verify_and_reset(client):
    summary = client.post("/api/admin/verify").json()
    assert summary["passed"] == summary["total"] == 50
    assert client.post("/api/admin/reset-status").status_code == 400
    assert client.post("/api/admin/reset-status", params={"confirm": True}).status_code == 200
    kinds = [r["kind"] for r in client.get("/api/audit").json()["runs"]]
    assert kinds[:2] == ["reset-status", "verify"]


def test_audit_csv_and_meta(client):
    rid = first_id(client)
    client.patch(f"/api/records/{rid}/status", json={"status": "discarded", "reviewer": "Test Reviewer"})
    text = client.get("/api/audit.csv").text
    assert text.splitlines()[0] == "at,record_id,from_status,to_status,reviewer,note" and rid in text
    meta = client.get("/api/meta").json()
    assert meta["per_market"] == {"DE": 25, "IN": 25} and len(meta["sources"]) == 2


def test_unknown_api_path_is_json_404(client):
    r = client.get("/api/does-not-exist")
    assert r.status_code == 404 and "detail" in r.json()


def test_overview_funnel_adds_up_and_matches_shipped_files(client, repo):
    o = client.get("/api/overview").json()
    f = {b["key"]: b for b in o["funnel"]}
    assert f["fetched"]["count"] == len(repo.candidates) + len(repo.excluded)
    assert f["fetched"]["count"] + f["privacy"]["count"] == f["candidates"]["count"] == len(repo.candidates)
    assert f["candidates"]["count"] + f["gate"]["count"] == f["gate_passed"]["count"]
    assert f["gate_passed"]["count"] + f["relevance"]["count"] == f["eligible"]["count"]
    assert f["eligible"]["count"] + f["ranked_out"]["count"] == f["selected"]["count"] == 50
    assert f["selected"]["by_market"] == {"DE": 25, "IN": 25}
    assert sum(f["fetched"]["by_market"].values()) == f["fetched"]["count"]
    assert o["verified"]["offline"] == o["verified"]["live"] == o["verified"]["total"] == 50
    assert sorted(o["markets"]["DE"]["opportunity"]) == sorted(
        r["assessment"]["opportunity"] for r in repo.records.values() if r["market"] == "DE"
    )
    assert o["redteam"]["mutations"] == o["redteam"]["rejected"]


def test_curves_are_the_scoring_functions(client, repo):
    from opportunity_radar.scoring.opportunity import size_fit, timing

    c = client.get("/api/curves").json()
    opp = repo.scoring["opportunity"]
    assert c["config_version"] == str(repo.scoring["version"])
    for stage, pts in c["timing"].items():
        for p in pts[::10]:
            assert p["value"] == round(timing(stage, p["age_days"], opp["timing"]), 5)
    for p in c["size_fit"][::7]:
        assert p["value"] == round(size_fit(p["value_eur"], opp["size_fit"]), 5)
    # the receipts of the shipped records lie on these curves
    for r in list(repo.records.values())[:10]:
        b, d = r["assessment"]["breakdown"], r["derived"]
        assert abs(b["factors"]["timing"] - timing(d["stage"], d["age_days"], opp["timing"])) < 1e-3


def test_read_only_endpoints_change_no_stored_file(client):
    import hashlib

    from opportunity_radar.settings import DATA_DIR, REPORTS_DIR

    files = [DATA_DIR / "records_50.json", DATA_DIR / "candidates.jsonl", REPORTS_DIR / "redteam.json"]
    before = [hashlib.sha256(p.read_bytes()).hexdigest() for p in files]
    for path in ("/api/overview", "/api/curves", "/api/overview"):
        assert client.get(path).status_code == 200
    assert [hashlib.sha256(p.read_bytes()).hexdigest() for p in files] == before


def test_normalized_snapshot_matches_quote_offsets(client, repo):
    rid = repo.deliverable_order[0]
    q = repo.records[rid]["facts"]["fact_quote"]
    text = client.get(f"/api/records/{rid}/snapshot", params={"normalized": True}).text
    assert text[q["char_start"] : q["char_end"]] == q["text"]
    raw = client.get(f"/api/records/{rid}/snapshot").text
    assert raw == repo.snapshot(repo.records[rid])


def test_comparison_detail_agrees_with_comparison_report(client):
    from opportunity_radar.settings import REPORTS_DIR

    report = json.loads((REPORTS_DIR / "config_comparison.json").read_text(encoding="utf-8"))
    d = client.get("/api/config/comparison-detail").json()
    assert d["candidates"] == report["candidates_compared"]
    assert sum(d["histogram"]["base"]) == sum(d["histogram"]["new"]) == d["candidates"]
    for version, key in (("base", "base"), ("new", "new")):
        counts, edges, half = d["histogram"][version], d["bin_edges"], d["candidates"] / 2
        cum = 0
        for i, n in enumerate(counts):
            cum += n
            if cum >= half:
                assert edges[i] - 1e-9 <= report["semantic_witness"][key]["median"] <= edges[i + 1] + 1e-3
                break
    kept = [p for p in d["ranks"] if p["rank_base"] and p["rank_new"]]
    assert len(kept) == report["rank_shift_of_kept"]["kept"]
    moved = {m["id"]: m for m in report["rank_shift_of_kept"]["biggest"]}
    for p in kept:
        if p["id"] in moved:
            assert (p["rank_base"], p["rank_new"]) == (
                moved[p["id"]]["rank_v1_0"],
                moved[p["id"]]["rank_v1_1"],
            )


def test_junit_counts_reads_reports_and_excludes_skipped(tmp_path):
    from opportunity_radar.testcounts import junit_counts

    (tmp_path / "tests").mkdir()
    (tmp_path / "tests" / "unit.xml").write_text(
        '<testsuites><testsuite tests="10" failures="1" errors="0" skipped="2"/></testsuites>',
        encoding="utf-8",
    )
    (tmp_path / "tests" / "e2e.xml").write_text(
        '<testsuite tests="5" failures="0" errors="0" skipped="1"/>', encoding="utf-8"
    )
    c = junit_counts(tmp_path)
    assert c["suites"]["unit"]["counted"] == 8 and c["suites"]["unit"]["passed"] == 7
    assert c["suites"]["e2e"]["counted"] == 4
    assert (c["total"], c["failed"], c["available"]) == (12, 1, True)
    assert junit_counts(tmp_path / "missing") == {"suites": {}, "total": 0, "failed": 0, "available": False}


def test_overview_and_report_use_the_same_test_count(client):
    from opportunity_radar.docs_build import numbers
    from opportunity_radar.testcounts import junit_counts

    tests = client.get("/api/overview").json()["tests"]
    assert tests == junit_counts()
    n = numbers()
    assert n["tests_total"] == tests["total"]
    assert n["tests_unit"] == tests["suites"].get("unit", {}).get("counted", 0)
    assert n["tests_e2e"] == tests["suites"].get("e2e", {}).get("counted", 0)


def test_gate_passed_is_one_figure_everywhere(client, repo):
    from opportunity_radar.docs_build import numbers
    from opportunity_radar.settings import ROOT

    o = client.get("/api/overview").json()
    f = {b["key"]: b["count"] for b in o["funnel"]}
    passed = sum(1 for c in repo.candidates.values() if c["gate"]["passed"])
    assert o["gate_passed"] == f["gate_passed"] == passed == numbers()["gate_passed"]
    assert passed == len(repo.candidates) - sum(
        1 for c in repo.candidates.values() if not c["gate"]["passed"]
    )
    # 'scored' is a different, real number: candidates with an assessment, including ones the gate rejected
    assert o["scored"] == o["gate_passed"] + len(o["scored_but_rejected"])
    for x in o["scored_but_rejected"]:
        assert not repo.candidates[x["id"]]["gate"]["passed"] and repo.candidates[x["id"]]["assessment"]
    report = (ROOT / "docs" / "templates" / "technical_report.html").read_text(encoding="utf-8")
    assert "candidates scored" not in report and "${gate_passed}" in report


def test_sensitivity_distribution_reproduces_the_published_summary(client):
    from opportunity_radar.scoring.config import load_scoring
    from opportunity_radar.settings import REPORTS_DIR
    from opportunity_radar.validation.sensitivity_distribution import run_distribution

    report = json.loads((REPORTS_DIR / "sensitivity.json").read_text(encoding="utf-8"))
    d = client.get("/api/sensitivity/distribution").json()
    assert d["summary"] == report["kendall_tau"]  # mean 0.938, p5 0.891, p95 0.9681
    assert d["runs"] == report["runs"] == 1000 and d["seed"] == report["seed"] == 42
    for m in ("DE", "IN"):
        assert len(d["kendall_tau"][m]) == 1000
        assert round(sum(d["kendall_tau"][m]) / 1000, 4) == report["per_market"][m]["kendall_tau_mean"]
    fresh = run_distribution(load_scoring())
    assert fresh["summary"] == d["summary"]
    assert [round(t, 6) for t in fresh["kendall_tau"]["DE"][:50]] == d["kendall_tau"]["DE"][:50]


def test_per_record_redteam_sums_to_the_published_report(client, repo):
    from opportunity_radar.settings import REPORTS_DIR
    from opportunity_radar.validation.redteam_record import record_attacks

    report = json.loads((REPORTS_DIR / "redteam.json").read_text(encoding="utf-8"))
    quotes = [r["facts"]["fact_quote"]["text"] for r in repo.records.values()]
    totals = {op["code"]: {"applicable": 0, "rejected": 0, "fuzzy_accepted": 0} for op in report["operators"]}
    for r in repo.records.values():
        q = r["facts"]["fact_quote"]["text"]
        for a in record_attacks(r, repo.snapshot(r), repo.scoring, [x for x in quotes if x != q]):
            if a["status"] != "attacked":
                continue
            t = totals[a["code"]]
            t["applicable"] += 1
            t["rejected"] += int(not a["gate_passed"])
            t["fuzzy_accepted"] += int(a["fuzzy_accepts"])
    for op in report["operators"]:
        assert totals[op["code"]] == {k: op[k] for k in ("applicable", "rejected", "fuzzy_accepted")}, op[
            "code"
        ]
    top = repo.deliverable_order[0]
    d = client.get(f"/api/redteam/record/{top}").json()
    assert d["gate_caught"] == d["attacked"]
    assert d["fuzzy_accepted"] == sum(1 for a in d["attacks"] if a.get("fuzzy_accepts"))
    assert client.get("/api/redteam/record/IN-WB-NOPE").status_code == 404
