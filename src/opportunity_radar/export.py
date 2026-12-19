"""CSV and JSON exports. CSV is a flattened view of the canonical JSON record."""

from __future__ import annotations

import csv
import io
import json
from typing import Any

CSV_COLUMNS = [
    "id", "market", "source", "notice_id", "url", "publication_date", "notice_type", "stage", "demand_type",
    "segment", "title_original", "title_en", "buyer", "winners", "region", "value_amount", "value_currency",
    "value_eur", "deadline", "cpv_codes", "procurement_access", "fact_quote", "fact_quote_offsets", "relevance",
    "opportunity", "confidence", "confidence_band", "status", "gate_passed", "config_version", "config_sha256",
    "embedding_model", "licence", "attribution", "snapshot_sha256", "url_checked_at",
]  # fmt: skip


def flatten(r: dict[str, Any]) -> dict[str, Any]:
    f, s = r["facts"], r["source"]
    d = r.get("derived") or {
        "stage": "",
        "demand_type": "",
        "segment": {"label": ""},
        "procurement_access": "",
    }
    a = r.get("assessment") or {
        "relevance": "",
        "opportunity": "",
        "confidence": "",
        "confidence_band": "",
        "config_version": "",
        "config_sha256": "",
        "models": {},
    }
    q = f.get("fact_quote") or {}
    return {
        "id": r["id"],
        "market": r["market"],
        "source": s["name"],
        "notice_id": s["notice_id"],
        "url": s["url"],
        "publication_date": f["publication_date"],
        "notice_type": f["notice_type"],
        "stage": d["stage"],
        "demand_type": d["demand_type"],
        "segment": d["segment"]["label"],
        "title_original": f["title_original"],
        "title_en": (f.get("title_en") or {}).get("text", ""),
        "buyer": f.get("buyer") or "",
        "winners": "; ".join(f.get("winners") or []),
        "region": (f.get("location") or {}).get("region") or "",
        "value_amount": "" if f["value"].get("amount") is None else f["value"]["amount"],
        "value_currency": f["value"].get("currency") or "",
        "value_eur": "" if d.get("value_eur") is None else d["value_eur"],
        "deadline": f.get("deadline") or "",
        "cpv_codes": " ".join(f.get("cpv_codes") or []),
        "procurement_access": d["procurement_access"],
        "fact_quote": q.get("text", ""),
        "fact_quote_offsets": f"{q.get('char_start', '')}-{q.get('char_end', '')}",
        "relevance": a["relevance"],
        "opportunity": a["opportunity"],
        "confidence": a["confidence"],
        "confidence_band": a["confidence_band"],
        "status": (r.get("workflow") or {}).get("status", "new"),
        "gate_passed": r["gate"]["passed"],
        "config_version": a["config_version"],
        "config_sha256": a["config_sha256"],
        "embedding_model": a["models"].get("embedding", ""),
        "licence": s["licence"],
        "attribution": s["attribution"],
        "snapshot_sha256": s["snapshot_sha256_redacted"],
        "url_checked_at": (s.get("url_check") or {}).get("checked_at") or "",
    }


def to_csv(records: list[dict[str, Any]]) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=CSV_COLUMNS, lineterminator="\n")
    writer.writeheader()
    for r in records:
        writer.writerow(flatten(r))
    return buf.getvalue()


def to_json(records: list[dict[str, Any]], meta: dict[str, Any] | None = None) -> str:
    payload = {"meta": meta or {}, "records": records}
    return json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=False) + "\n"
