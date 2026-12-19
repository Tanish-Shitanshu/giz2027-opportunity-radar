"""Remove personal data from snapshot text before anything is shipped."""

from __future__ import annotations

import re

TOKEN = "[REDACTED]"

EMAIL = re.compile(r"[A-Za-z0-9._%+-]+\s*(?:@|\[at\]|\(at\))\s*[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_LABELLED = re.compile(
    r"(?i)\b(tel|telephone|phone|ph|mob|mobile|cell|fax|telefon|telefax|whatsapp)\b\.?\s*(no\.?|nr\.?|number)?"
    r"\s*[:.-]?\s*\+?[\d][\d\s()/.-]{5,}\d"
)
PHONE_INTL = re.compile(r"(?<![\w.])\+\s?\d{1,3}[\s().-]*\d[\d\s().-]{6,}\d(?![\w])")
PHONE_IN_MOBILE = re.compile(r"(?<![\w.,/-])[6-9]\d{9}(?![\w.,/-])")
PHONE_DE = re.compile(r"(?<![\w.,/-])0\d{2,4}[ /-]\d{5,}(?:[ -]\d{1,5})?(?![\w.,/-])")
HONORIFIC_NAME = re.compile(
    r"\b(Mr|Mrs|Ms|Miss|Dr|Shri|Smt|Sri|Kum|Herr|Frau)\.?\s+(?:[A-Z][a-zA-Z.'-]+\s?){1,4}"
)
COMPANY_AFTER_NAME = re.compile(
    r"^[^\n]{0,40}?\b(GmbH|mbH|AG|KG|SE|UG|e\.\s?V\.|Ltd|Limited|Pvt|LLP|Inc|& Co|Partnerschaft|PartG)\b"
)
WB_OTHER_BIDDERS = re.compile(r"(?ms)^(Evaluated|Rejected) (Bidder|Firm)\(s\):\s*$.*")
WB_AWARD_BLOCK = re.compile(r"(?m)^(Awarded Bidder\(s\)|Awarded Firm\(s\)):\s*$")
BIDDER_LINE = re.compile(r"\(\d+\)\s*$")


def _strip_bidder_addresses(text: str) -> str:
    """Keep the awarded company name and country but drop the address lines between them."""
    match = WB_AWARD_BLOCK.search(text)
    if not match:
        return text
    head, tail = text[: match.end()], text[match.end() :]
    out: list[str] = []
    in_address = False
    for line in tail.split("\n"):
        if BIDDER_LINE.search(line):
            out.append(line)
            in_address = True
            continue
        if line.startswith("Country:"):
            in_address = False
        if in_address and line.strip():
            if not out or out[-1] != TOKEN:
                out.append(TOKEN)
            continue
        out.append(line)
    return head + "\n".join(out)


def redact(text: str, sensitive_values: list[str] | None = None) -> str:
    for value in sorted(sensitive_values or [], key=len, reverse=True):
        if len(value) >= 4:
            text = text.replace(value, TOKEN)
    text = WB_OTHER_BIDDERS.sub(TOKEN + "\n", text)
    text = _strip_bidder_addresses(text)
    for pattern in (EMAIL, PHONE_LABELLED, PHONE_INTL, PHONE_IN_MOBILE, PHONE_DE):
        text = pattern.sub(TOKEN, text)
    return HONORIFIC_NAME.sub(lambda m: m.group(0) if _is_company(text, m) else TOKEN, text)


def _is_company(text: str, match: re.Match[str]) -> bool:
    """Titles such as "Dr." also start German company names (Dr. Fink-Stauf GmbH & Co. KG)."""
    return bool(COMPANY_AFTER_NAME.match(text[match.start() :]))


def contains_pii(text: str) -> list[str]:
    """Return the names of PII patterns found in ``text`` (used by gate check G6 and the export scan)."""
    hits = []
    for name, pattern in (
        ("email", EMAIL),
        ("phone", PHONE_LABELLED),
        ("phone", PHONE_INTL),
        ("phone", PHONE_IN_MOBILE),
        ("phone", PHONE_DE),
    ):
        if pattern.search(text):
            hits.append(name)
    if any(not _is_company(text, m) for m in HONORIFIC_NAME.finditer(text)):
        hits.append("person")
    if TOKEN in text:
        hits.append("redaction-token")
    return sorted(set(hits))
