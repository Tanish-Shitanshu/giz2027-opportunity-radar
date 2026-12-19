from __future__ import annotations

from opportunity_radar.extract import extract
from opportunity_radar.gate import locate
from opportunity_radar.redact import TOKEN, contains_pii, redact
from opportunity_radar.sources import worldbank


def test_emails_and_phones_redacted(synthetic_pii_text):
    out = redact(synthetic_pii_text)
    for leaked in ("works.division@example.org", "98765 43210", "9876543210", "0711 2345678", "Rakesh"):
        assert leaked not in out
    assert out.count(TOKEN) >= 4


def test_company_names_with_titles_are_kept(synthetic_pii_text):
    assert "Dr. Fink-Stauf GmbH & Co. KG" in redact(synthetic_pii_text)


def test_genuine_quote_still_verifies_after_redaction(synthetic_pii_text, scoring):
    redacted = redact(synthetic_pii_text)
    evidence = extract(redacted, scoring, "en")
    quote = evidence["fact_quote"]["text"]
    assert TOKEN not in quote and not contains_pii(quote)
    assert locate(quote, redacted)[0] >= 0
    assert locate(quote, synthetic_pii_text)[0] >= 0


def test_contact_fields_dropped_and_values_redacted():
    notice = {
        "id": "OP00000001",
        "notice_type": "Invitation for Bids",
        "noticedate": "01-Dec-2026",
        "project_ctry_name": "India",
        "project_id": "P000001",
        "project_name": "SYNTHETIC test project",
        "bid_reference_no": "IN-TEST-1-CW-RFB",
        "bid_description": "Construction of a reinforced concrete bridge (synthetic)",
        "procurement_group": "CW",
        "procurement_method_code": "RFB",
        "procurement_method_name": "Request for Bids",
        "contact_name": "Anita Sharma",
        "contact_email": "anita.sharma@example.org",
        "contact_phone_no": "011-23456789",
        "contact_address": "Room 4, Nirman Bhawan, New Delhi",
        "notice_text": "<p>Bids are invited. Contact Anita Sharma for the documents of the bridge works.</p>",
    }
    out = worldbank.to_notice(notice)
    assert not any(
        k.startswith("contact_") and k != "contact_organization" and k != "contact_ctry_name"
        for k in out.api_record
    )
    assert "Anita Sharma" not in redact(out.raw_text, out.sensitive_values)


def test_individual_winner_award_is_excluded_without_text():
    notice = {
        "id": "OP00000002",
        "notice_type": "Contract Award",
        "noticedate": "01-Dec-2026",
        "procurement_group": "CW",
        "notice_text": "<p>Awarded Bidder(s):</p><p>RAMESH KUMAR (123)</p><p>Village Test</p><p>Country: India</p>",
    }
    out = worldbank.to_notice(notice)
    assert out.exclusion == "X_PERSONAL_DATA_WINNER"
    assert out.raw_text == "" and out.facts["winners"] == []


def test_entity_rule():
    assert worldbank.is_legal_entity("ARKS UNIVERSAL PVT. LTD.")
    assert worldbank.is_legal_entity("SHIVALYA CONSTRUCTION LIMITED")
    assert not worldbank.is_legal_entity("SADAN SHARMA")
    assert not worldbank.is_legal_entity("SUBHASH NEGI GOVT CONTRACTOR")
