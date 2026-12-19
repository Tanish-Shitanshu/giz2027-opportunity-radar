"""Live reachability checks (G10) and offline/live re-verification of records."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from opportunity_radar.gate import now_iso, quote_checks, run_gate
from opportunity_radar.httpclient import PoliteClient
from opportunity_radar.normalize import normalize
from opportunity_radar.settings import ROOT
from opportunity_radar.sources import ted, worldbank


def fetch_live_text(client: PoliteClient, source: str, notice_id: str) -> str | None:
    """Re-fetch the notice from the official API (no cache) and render it the same way as at ingestion."""
    if source == "TED":
        n = ted.fetch_one(client, notice_id, cache=False)
        return ted.render(n)[0] if n else None
    n = worldbank.fetch_one(client, notice_id, cache=False)
    return worldbank.render({k: n[k] for k in worldbank.KEPT_FIELDS if k in n}) if n else None


def live_url_check(client: PoliteClient, record: dict[str, Any]) -> tuple[dict[str, Any], str | None]:
    src = record["source"]
    response = client.request("GET", src["url"])
    live_text = fetch_live_text(client, src["name"], src["notice_id"])
    note = ""
    if response.headers.get("x-amzn-waf-action") == "challenge":
        note = "website answered with an AWS WAF browser challenge; notice confirmed via the official API"
    check = {
        "status": response.status_code,
        "checked_at": now_iso(),
        "method": "GET canonical URL + official API lookup by notice id",
        "content_confirmed": live_text is not None,
        "note": note,
    }
    return check, live_text


def snapshot_text(record: dict[str, Any]) -> str:
    return (ROOT / record["source"]["snapshot_path"]).read_text(encoding="utf-8")


def verify_record(
    record: dict[str, Any], scoring: dict[str, Any], client: PoliteClient | None = None
) -> dict[str, Any]:
    """Offline: gate against the shipped snapshot. Live: refresh G10 and re-check the quote in fresh source text."""
    if client is None:
        result = run_gate(record, snapshot_text(record), scoring, mode="offline")
        return result.model_dump()
    check, live_text = live_url_check(client, record)
    record = {**record, "source": {**record["source"], "url_check": check}}
    result = run_gate(record, snapshot_text(record), scoring, mode="live", now=datetime.now(UTC))
    payload = result.model_dump()
    if live_text is not None:
        live_checks, _ = quote_checks(record["facts"]["fact_quote"]["text"], normalize(live_text))
        g3_live = live_checks[0]
        payload["checks"].append(
            {
                "code": "G3_LIVE_SOURCE",
                "passed": g3_live.passed,
                "detail": g3_live.detail,
                "warning": "",
                "skipped": False,
            }
        )
        payload["passed"] = payload["passed"] and g3_live.passed
    payload["url_check"] = check
    return payload


def load_records() -> list[dict[str, Any]]:
    import json

    from opportunity_radar.settings import DATA_DIR

    return json.loads((DATA_DIR / "records_50.json").read_text(encoding="utf-8"))["records"]


def run_verify(live: bool = False, records: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    from opportunity_radar.scoring.config import load_scoring

    scoring = load_scoring()
    records = records if records is not None else load_records()
    client = PoliteClient(use_cache=False) if live else None
    failures, warnings, results = [], [], {}
    try:
        for r in records:
            res = verify_record(r, scoring, client)
            results[r["id"]] = res
            failed = [c["code"] for c in res["checks"] if not c["passed"]]
            if failed:
                failures.append({"id": r["id"], "failed": failed})
            for c in res["checks"]:
                if c.get("warning"):
                    warnings.append({"id": r["id"], "warning": c["warning"]})
    finally:
        if client:
            client.close()
    return {
        "mode": "live" if live else "offline",
        "total": len(records),
        "passed": len(records) - len(failures),
        "failures": failures,
        "warnings": warnings,
        "results": results,
        "config_version": str(scoring["version"]),
        "config_sha256": scoring["_sha256"],
        "verified_at": now_iso(),
    }
