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
