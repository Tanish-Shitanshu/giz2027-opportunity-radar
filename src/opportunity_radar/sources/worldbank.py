"""World Bank procurement notices API adapter for the Indian market (civil works)."""

from __future__ import annotations

import re
from datetime import UTC, date, datetime
from typing import Any

from opportunity_radar.httpclient import PoliteClient
from opportunity_radar.normalize import html_to_text
from opportunity_radar.settings import source_config
from opportunity_radar.sources.base import SourceNotice

CONTACT_FIELDS = ("contact_name", "contact_email", "contact_phone_no", "contact_address")
KEPT_FIELDS = (
    "id",
    "notice_type",
    "noticedate",
    "notice_lang_name",
    "notice_status",
    "project_id",
    "project_name",
    "project_ctry_name",
    "bid_reference_no",
    "bid_description",
    "procurement_group",
    "procurement_method_code",
    "procurement_method_name",
    "submission_date",
    "submission_deadline_date",
    "contact_organization",
    "contact_ctry_name",
    "notice_text",
)
STAGE_BY_TYPE = {
    "Contract Award": "award",
    "Invitation for Bids": "tender",
    "General Procurement Notice": "planning",
}

# A winner counts as a legal entity only if its name carries one of these markers. Anything else may be a
# natural person (sole proprietor) and is excluded under the project's privacy rule.
ENTITY_MARKERS = re.compile(
    r"(?i)\b(pvt|private|ltd|limited|llp|inc|corp|corporation|company|construction|constructions|builders|"
    r"engineers|engineering|infra|infrastructure|infratech|infraprojects|enterprise|enterprises|projects|"
    r"associates|industries|developers|joint venture|jv|consortium|traders|agency|agencies|"
    r"services|technologies|solutions|buildcon|buildtech|nigam|board|authority|society|cooperative|udyog)\b"
)
AWARD_HEAD = re.compile(r"^(Awarded Bidder\(s\)|Awarded Firm\(s\)):\s*$", re.M)
OTHER_BIDDERS_HEAD = re.compile(r"^(Evaluated|Rejected) (Bidder|Firm)\(s\):\s*$", re.M)
BIDDER_ID = re.compile(r"\s*\(\d+\)\s*$")
PRICE = re.compile(r"Signed Contract price\s*\n\s*([A-Z]{3})\s+([\d,]+(?:\.\d+)?)")
EVAL_PRICE = re.compile(r"Evaluated Bid Price\s*\n\s*([A-Z]{3})\s+([\d,]+(?:\.\d+)?)")


def parse_date(value: str) -> date:
    return datetime.strptime(value, "%d-%b-%Y").date()


def fetch_window(client: PoliteClient, start: date, end: date, page_size: int = 200) -> list[dict[str, Any]]:
    """Page through India civil-works notices newest first; the API ignores date filters, so stop in code."""
    cfg = source_config("WB")
    out: list[dict[str, Any]] = []
    offset = 0
    while True:
        url = (
            f"{cfg['api']}?format=json&rows={page_size}&os={offset}&srt=submission_date&order=desc"
            "&project_ctry_code=IN&procurement_group=CW"
        )
        notices = client.request_json("GET", url).get("procnotices", [])
        if not notices:
            break
        dates = [parse_date(n["noticedate"]) for n in notices]
        out += [n for n, d in zip(notices, dates, strict=True) if start <= d <= end]
        if min(dates) < start:
            break
        offset += page_size
    return out


def fetch_one(client: PoliteClient, notice_id: str, cache: bool = True) -> dict[str, Any] | None:
    cfg = source_config("WB")
    data = client.request_json("GET", f"{cfg['api']}?format=json&id={notice_id}", cache=cache)
    notices = data.get("procnotices", [])
    return notices[0] if notices else None


def notice_body(n: dict[str, Any]) -> str:
    text = html_to_text(n.get("notice_text") or "")
    lines = [line.strip() for line in text.split("\n")]
    return "\n".join(line for line in lines if line)


def awarded_bidders(body: str) -> list[str]:
    match = AWARD_HEAD.search(body)
    if not match:
        return []
    names: list[str] = []
    rest = body[match.end() :].lstrip("\n").split("\n")
    expect_name = True
    for line in rest:
        if OTHER_BIDDERS_HEAD.match(line):
            break
        if expect_name and BIDDER_ID.search(line):
            names.append(BIDDER_ID.sub("", line).strip())
            expect_name = False
        elif line.startswith("Country:"):
            expect_name = True
    return names


PERSON_TRADE_LABEL = re.compile(r"(?i)\b(govt\.?|government|registered)?\s*contractors?\b")


def is_legal_entity(name: str) -> bool:
    if PERSON_TRADE_LABEL.search(name):
        return False
    return bool(ENTITY_MARKERS.search(name))


def _amount(match: re.Match[str] | None) -> tuple[float | None, str | None]:
    if not match:
        return None, None
    return float(match.group(2).replace(",", "")), match.group(1)


def render(n: dict[str, Any]) -> str:
    lines = [
        "Source: World Bank procurement notices",
        f"Notice: {n['id']}",
        f"Notice type: {n.get('notice_type', '')}",
        f"Notice date: {n.get('noticedate', '')}",
        f"Country: {n.get('project_ctry_name', '')}",
        f"Project: {n.get('project_id', '')} - {n.get('project_name', '')}",
        f"Bid reference: {n.get('bid_reference_no', '')}",
    ]
    if n.get("bid_description"):
        lines.append(f"Bid description: {n['bid_description'].strip()}")
    lines.append(f"Procurement group: {n.get('procurement_group', '')}")
    lines.append(
        f"Procurement method: {n.get('procurement_method_code', '')} - {n.get('procurement_method_name', '')}"
    )
    if n.get("submission_deadline_date"):
        lines.append(f"Submission deadline: {n['submission_deadline_date']}")
    if n.get("contact_organization"):
        lines.append(f"Contact organization: {n['contact_organization'].strip()}")
    return "\n".join(lines) + "\n\nNotice text:\n" + notice_body(n) + "\n"


def access_from(n: dict[str, Any], body: str) -> str:
    lowered = body.lower()
    if "international competitive" in lowered:
        return "open"
    if "national competitive" in lowered or n.get("procurement_method_code") == "RFQ":
        return "domestic"
    return "unknown"


def to_notice(n: dict[str, Any], retrieved_at: str | None = None) -> SourceNotice:
    cfg = source_config("WB")
    personal = ("contact_name", "contact_email", "contact_phone_no")
    sensitive = [str(n[k]).strip() for k in personal if n.get(k) and str(n[k]).strip()]
    kept = {k: n[k] for k in KEPT_FIELDS if k in n}
    body = notice_body(kept)
    winners = awarded_bidders(body) if n.get("notice_type") == "Contract Award" else []
    exclusion = None
    if n.get("notice_type") == "Contract Award" and (not winners or not all(map(is_legal_entity, winners))):
        exclusion = "X_PERSONAL_DATA_WINNER" if winners else "X_NO_WINNER_PARSED"
    amount, currency = _amount(PRICE.search(body))
    basis = "signed contract price" if amount is not None else None
    if amount is None and winners:
        amount, currency = _amount(EVAL_PRICE.search(body))
        basis = "evaluated bid price" if amount is not None else None
    pub = parse_date(n["noticedate"]).isoformat()
    deadline = (n.get("submission_deadline_date") or "")[:10] or None
    facts = {
        "publication_date": pub,
        "notice_type": n.get("notice_type", ""),
        "title_original": (n.get("bid_description") or n.get("project_name") or "").strip(),
        "title_en": None,
        "buyer": (n.get("contact_organization") or "").strip() or None,
        "winners": winners if exclusion is None else [],
        "location": {"country": "IN", "region": None},
        "value": {"amount": amount, "currency": currency, "basis": basis},
        "deadline": deadline,
        "cpv_codes": [],
        "procurement_method": n.get("procurement_method_name"),
        "reference": n.get("bid_reference_no"),
        "project": f"{n.get('project_id', '')} - {n.get('project_name', '')}",
        "procurement_group": n.get("procurement_group"),
        "access_hint": access_from(n, body),
    }
    return SourceNotice(
        source="WB",
        market="IN",
        notice_id=n["id"],
        record_id=f"IN-WB-{n['id']}",
        url=cfg["notice_url"].format(notice_id=n["id"]),
        content_url=f"{cfg['api']}?format=json&id={n['id']}",
        retrieved_at=retrieved_at or datetime.now(UTC).isoformat(timespec="seconds"),
        api_record=kept,
        raw_text="" if exclusion else render(kept),
        facts=facts,
        lang="en",
        procedure_key=n.get("bid_reference_no"),
        exclusion=exclusion,
        sensitive_values=sensitive,
        text_fields=[kept.get("bid_description") or ""],
    )
