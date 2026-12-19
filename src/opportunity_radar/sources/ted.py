"""TED (Tenders Electronic Daily) Search API v3 adapter for the German market."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any

from opportunity_radar.httpclient import PoliteClient
from opportunity_radar.settings import source_config
from opportunity_radar.sources.base import SourceNotice, first, unique

FIELDS = [
    "publication-number",
    "publication-date",
    "notice-type",
    "notice-title",
    "title-proc",
    "description-proc",
    "title-lot",
    "description-lot",
    "buyer-name",
    "buyer-city",
    "winner-name",
    "total-value",
    "total-value-cur",
    "result-value-notice",
    "result-value-cur-notice",
    "estimated-value-proc",
    "estimated-value-cur-proc",
    "classification-cpv",
    "place-of-performance-subdiv-proc",
    "place-of-performance-subdiv-lot",
    "procedure-identifier",
    "procedure-type",
    "contract-nature-main-proc",
    "deadline-receipt-tender-date-lot",
    "official-language",
]
NOTICE_TYPES = ["cn-standard", "can-standard", "pin-only"]
KEYWORD_POOL = '(FT~"Schalung" OR FT~"Stahlbeton" OR FT~"Ortbeton" OR FT~"Lehrgerüst" OR FT~"Traggerüst")'
LANG_KEYS = {"DEU": "deu", "ENG": "eng"}


def _window_query(start: date, end: date) -> str:
    return (
        f"buyer-country=DEU AND classification-cpv=45* AND publication-date>={start:%Y%m%d} "
        f"AND publication-date<={end:%Y%m%d}"
    )


def search(client: PoliteClient, query: str, max_records: int, page_size: int = 250) -> list[dict[str, Any]]:
    cfg = source_config("TED")
    out: list[dict[str, Any]] = []
    page = 1
    while len(out) < max_records:
        body = {"query": query, "fields": FIELDS, "limit": page_size, "page": page}
        data = client.request_json("POST", cfg["api"], body)
        notices = data.get("notices", [])
        out.extend(notices)
        if len(notices) < page_size:
            break
        page += 1
    return out[:max_records]


def fetch_pool(
    client: PoliteClient, start: date, end: date, control_per_type: int = 100
) -> list[dict[str, Any]]:
    """Keyword pool (formwork / in-situ concrete terms) plus an unfiltered control sample per notice type.

    The control sample lets the radar show that it discriminates: most generic works notices score low.
    """
    base = _window_query(start, end)
    records: dict[str, dict[str, Any]] = {}
    for nt in NOTICE_TYPES:
        for n in search(
            client, f"{base} AND notice-type={nt} AND {KEYWORD_POOL} SORT BY publication-number DESC", 5000
        ):
            records[n["publication-number"]] = n
        control = f"{base} AND notice-type={nt} SORT BY publication-number DESC"
        for n in search(client, control, control_per_type, page_size=control_per_type):
            records.setdefault(n["publication-number"], n)
    return list(records.values())


def fetch_one(client: PoliteClient, publication_number: str, cache: bool = True) -> dict[str, Any] | None:
    cfg = source_config("TED")
    body = {"query": f"publication-number={publication_number}", "fields": FIELDS, "limit": 1}
    data = client.request_json("POST", cfg["api"], body, cache=cache)
    notices = data.get("notices", [])
    return notices[0] if notices else None


def _lang_values(field: Any) -> list[tuple[str, str]]:
    """Flatten a multilingual TED field ({lang: str | [str]}) into (LANG, text) pairs."""
    pairs: list[tuple[str, str]] = []
    if isinstance(field, dict):
        for lang, val in field.items():
            for v in val if isinstance(val, list) else [val]:
                if isinstance(v, str) and v.strip():
                    pairs.append((lang.upper(), v.strip()))
    return pairs


def _text_in(field: Any, lang: str) -> str | None:
    pairs = _lang_values(field)
    for code, text in pairs:
        if code == lang:
            return text
    return pairs[0][1] if pairs else None


def _num(value: Any) -> float | None:
    value = first(value)
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _fmt_num(value: float) -> str:
    return f"{value:.2f}".rstrip("0").rstrip(".")


def render(n: dict[str, Any]) -> tuple[str, list[str]]:
    """Render the API record as the snapshot text. Returns the text and the list of free-text fields."""
    lines: list[str] = ["Source: Tenders Electronic Daily (TED)", f"Notice: {n['publication-number']}"]
    lines.append(f"Notice type: {n.get('notice-type', '')}")
    lines.append(f"Publication date: {n.get('publication-date', '')}")
    title = n.get("notice-title") or {}
    for key in ("deu", "eng"):
        if key in title:
            lines.append(f"Notice title [{key.upper()}]: {title[key]}")
    for lang, text in _lang_values(n.get("title-proc")):
        lines.append(f"Procedure title [{lang}]: {text}")
    for lang, text in _lang_values(n.get("buyer-name")):
        lines.append(f"Buyer [{lang}]: {text}")
    for city in unique(n.get("buyer-city") or []) if isinstance(n.get("buyer-city"), list) else []:
        lines.append(f"Buyer city: {city}")
    for lang, text in unique(_lang_values(n.get("winner-name"))):
        lines.append(f"Winner [{lang}]: {text}")
    cpv = unique(n.get("classification-cpv") or [])
    if cpv:
        lines.append(f"CPV: {', '.join(cpv)}")
    regions = unique(
        (n.get("place-of-performance-subdiv-proc") or []) + (n.get("place-of-performance-subdiv-lot") or [])
    )
    if regions:
        lines.append(f"Place of performance (NUTS): {', '.join(regions)}")
    for label, key in (
        ("Procedure type", "procedure-type"),
        ("Contract nature", "contract-nature-main-proc"),
    ):
        if n.get(key):
            lines.append(f"{label}: {first(n[key])}")
    for label, vkey, ckey in (
        ("Total value", "total-value", "total-value-cur"),
        ("Result value", "result-value-notice", "result-value-cur-notice"),
        ("Estimated value", "estimated-value-proc", "estimated-value-cur-proc"),
    ):
        amount = _num(n.get(vkey))
        if amount is not None:
            lines.append(f"{label}: {_fmt_num(amount)} {first(n.get(ckey)) or ''}".rstrip())
    for d in unique(n.get("deadline-receipt-tender-date-lot") or []):
        lines.append(f"Tender deadline: {d}")
    if n.get("procedure-identifier"):
        lines.append(f"Procedure identifier: {n['procedure-identifier']}")
    if n.get("official-language"):
        lines.append(f"Official language: {', '.join(n['official-language'])}")
    text_fields: list[str] = []
    for lang, text in _lang_values(n.get("description-proc")):
        lines += ["", f"Procedure description [{lang}]:", text]
        text_fields.append(text)
    lot_titles = _lang_values(n.get("title-lot"))
    for lang, text in unique(lot_titles):
        lines.append(f"Lot title [{lang}]: {text}")
    for lang, text in unique(_lang_values(n.get("description-lot"))):
        lines += ["", f"Lot description [{lang}]:", text]
        text_fields.append(text)
    return "\n".join(lines) + "\n", text_fields


def to_notice(n: dict[str, Any], retrieved_at: str | None = None) -> SourceNotice:
    cfg = source_config("TED")
    pub = n["publication-number"]
    lang_code = first(n.get("official-language")) or "DEU"
    lang = LANG_KEYS.get(lang_code, lang_code.lower())
    raw_text, text_fields = render(n)
    title_original = _text_in(n.get("title-proc"), lang_code) or (n.get("notice-title") or {}).get(lang, "")
    eng = (n.get("notice-title") or {}).get("eng")
    value_amount = None
    value_cur = None
    basis = None
    for vkey, ckey, b in (
        ("result-value-notice", "result-value-cur-notice", "awarded"),
        ("total-value", "total-value-cur", "awarded"),
        ("estimated-value-proc", "estimated-value-cur-proc", "estimated"),
    ):
        amount = _num(n.get(vkey))
        if amount is not None and amount > 0:
            value_amount, value_cur, basis = amount, first(n.get(ckey)), b
            break
    regions = unique(
        (n.get("place-of-performance-subdiv-proc") or []) + (n.get("place-of-performance-subdiv-lot") or [])
    )
    deadlines = sorted(d[:10] for d in unique(n.get("deadline-receipt-tender-date-lot") or []))
    winners = unique([t for _, t in _lang_values(n.get("winner-name"))])[:6]
    facts = {
        "publication_date": (n.get("publication-date") or "")[:10],
        "notice_type": n.get("notice-type", ""),
        "title_original": title_original,
        "title_en": {"text": eng, "provenance": "TED-provided multilingual notice title"} if eng else None,
        "buyer": _text_in(n.get("buyer-name"), lang_code),
        "winners": winners,
        "location": {"country": "DE", "region": regions[0] if regions else None},
        "value": {"amount": value_amount, "currency": value_cur, "basis": basis},
        "deadline": deadlines[-1] if deadlines else None,
        "cpv_codes": unique(n.get("classification-cpv") or []),
        "procurement_method": first(n.get("procedure-type")),
        "reference": n.get("procedure-identifier"),
        "contract_nature": first(n.get("contract-nature-main-proc")),
    }
    return SourceNotice(
        source="TED",
        market="DE",
        notice_id=pub,
        record_id=f"DE-TED-{pub}",
        url=cfg["notice_url"].format(notice_id=pub),
        content_url=cfg["api"],
        retrieved_at=retrieved_at or datetime.now(UTC).isoformat(timespec="seconds"),
        api_record=n,
        raw_text=raw_text,
        facts=facts,
        lang=lang[:2] if lang in ("deu", "eng") else lang,
        procedure_key=n.get("procedure-identifier"),
        text_fields=text_fields,
    )
