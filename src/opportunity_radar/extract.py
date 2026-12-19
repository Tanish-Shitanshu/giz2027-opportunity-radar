"""Deterministic evidence extraction: choose the fact quote and evidence spans from the redacted snapshot."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass
from typing import Any

from opportunity_radar.keywords import Match, find_terms
from opportunity_radar.normalize import normalize
from opportunity_radar.redact import contains_pii

MIN_WORDS, MAX_WORDS, WINDOW_WORDS = 8, 60, 40
LABEL_LINE = re.compile(r"^([A-Z][A-Za-z /()&.,'-]{1,60}?)(?: \[[A-Z]{3}\])?:\s*(.*)$")
NON_TEXT_LABELS = {
    "Source",
    "Notice",
    "Notice type",
    "Publication date",
    "Notice date",
    "CPV",
    "Place of performance (NUTS)",
    "Procedure type",
    "Contract nature",
    "Total value",
    "Result value",
    "Estimated value",
    "Tender deadline",
    "Official language",
    "Procurement group",
    "Procurement method",
    "Submission deadline",
    "Country",
    "Buyer city",
    "Procedure identifier",
    "Project",
    "Contact organization",
    "Bid reference",
}
ABBREVIATIONS = (
    "ca",
    "z.B",
    "bzw",
    "Nr",
    "inkl",
    "ggf",
    "u.a",
    "d.h",
    "St",
    "Str",
    "gem",
    "lfd",
    "Abs",
    "evtl",
    "max",
    "min",
    "No",
    "Rs",
    "approx",
    "etc",
    "vs",
    "Pvt",
    "Ltd",
    "Dist",
    "Govt",
    "Deptt",
    "M/s",
    "Sh",
    "Km",
    "km",
    "ha",
    "Co",
)
SENTENCE_END = re.compile(r"(?<=[.!?;])\s+(?=[\"(A-ZÄÖÜ0-9])")
BULLET = re.compile(r"\s(?:-|\*|•|·)\s")
LEADING_MARKER = re.compile(r"^(?:[-*•·;:,]\s*)+")
BANNED = re.compile(r"\.\.\.|…|\[|\]")


@dataclass
class Unit:
    text: str
    order: int
    field: str


def _sentences(text: str) -> list[str]:
    parts: list[str] = []
    buf = ""
    for piece in SENTENCE_END.split(text):
        buf = f"{buf} {piece}".strip() if buf else piece
        last = buf.rsplit(" ", 1)[-1].rstrip(".")
        if buf.endswith(".") and (last in ABBREVIATIONS or re.fullmatch(r"\d{1,2}", last)):
            continue
        parts.append(buf)
        buf = ""
    if buf:
        parts.append(buf)
    return parts


def _windows(sentence: str) -> list[str]:
    words = sentence.split(" ")
    if len(words) <= MAX_WORDS:
        return [sentence]
    pieces = [p.strip() for p in BULLET.split(sentence) if p.strip()]
    if len(pieces) > 1:
        out: list[str] = []
        for p in pieces:
            out += _windows(p)
        return out
    return _pack_clauses(sentence)


def _pack_clauses(sentence: str) -> list[str]:
    """Pack clauses (split after commas and colons) into contiguous chunks of at most WINDOW_WORDS words."""
    clauses = re.split(r"(?<=[,:])\s+", sentence)
    chunks: list[str] = []
    current: list[str] = []
    for clause in clauses:
        words = clause.split(" ")
        if len(words) > WINDOW_WORDS:
            if current:
                chunks.append(" ".join(current))
                current = []
            chunks += [" ".join(words[i : i + WINDOW_WORDS]) for i in range(0, len(words), WINDOW_WORDS)]
            continue
        if len(current) + len(words) > WINDOW_WORDS and current:
            chunks.append(" ".join(current))
            current = []
        current += words
    if current:
        chunks.append(" ".join(current))
    return chunks


def segment(snapshot_text: str) -> list[Unit]:
    """Split snapshot text into candidate quote units; every unit is a contiguous substring after normalisation."""
    units: list[Unit] = []
    field = "body"
    for raw_line in snapshot_text.split("\n"):
        line = normalize(raw_line)
        if not line:
            continue
        m = LABEL_LINE.match(line)
        if m and m.group(1) in NON_TEXT_LABELS:
            continue
        if m and len(m.group(1).split()) <= 6:
            field = m.group(1)
            line = m.group(2).strip()
            if not line:
                continue
        for sentence in _sentences(line):
            for piece in _windows(sentence):
                piece = LEADING_MARKER.sub("", piece).strip()
                if piece:
                    units.append(Unit(piece, len(units), field))
    return units


def quote_ok(text: str) -> bool:
    n = len(text.split())
    return MIN_WORDS <= n <= MAX_WORDS and not BANNED.search(text) and not contains_pii(text)


def unit_frequencies(snapshots: list[str]) -> Counter[str]:
    counts: Counter[str] = Counter()
    for text in snapshots:
        counts.update({u.text for u in segment(text)})
    return counts


def _family_matches(text: str, families: dict[str, Any], exclusions: tuple[str, ...]) -> list[Match]:
    found: list[Match] = []
    for name, fam in families.items():
        found += find_terms(text, name, fam["terms"], exclusions)
    return found


def extract(
    snapshot_text: str, scoring: dict[str, Any], lang: str, frequencies: Counter[str] | None = None
) -> dict:
    """Return ``fact_quote`` and ``evidence_spans`` for one notice (offsets are filled in by the gate)."""
    families = scoring["relevance"]["witness_keyword"]["families"]
    weights = {name: fam["weight"] for name, fam in families.items()}
    exclusions = tuple(scoring["matching"]["exclude_overlaps"])
    freq = frequencies or Counter()
    candidates = [u for u in segment(snapshot_text) if quote_ok(u.text)]

    def rank(u: Unit, family: str | None = None) -> tuple:
        matches = _family_matches(u.text, families, exclusions)
        if family:
            matches = [m for m in matches if m.family == family]
        best = max((weights[m.family] for m in matches), default=0.0)
        boilerplate = freq.get(u.text, 1) > 1
        return (-best, boilerplate, u.order)

    quote = min(candidates, key=rank) if candidates else None
    spans: list[dict] = []
    for family in sorted(families, key=lambda f: -weights[f]):
        with_family = [
            u
            for u in candidates
            if any(m.family == family for m in _family_matches(u.text, families, exclusions))
        ]
        if not with_family:
            continue
        best = min(with_family, key=lambda u: rank(u, family))
        term = next(m.term for m in _family_matches(best.text, families, exclusions) if m.family == family)
        spans.append({"id": len(spans) + 1, "text": best.text, "supports": f"keyword:{family}:{term}"})
        if len(spans) == 3:
            break
    segment_span = _segment_span(candidates, quote, spans, freq)
    if segment_span:
        spans.append({"id": len(spans) + 1, **segment_span})
    return {
        "fact_quote": {"text": quote.text, "lang": lang} if quote else None,
        "evidence_spans": spans,
    }


def _segment_span(
    candidates: list[Unit], quote: Unit | None, spans: list[dict], freq: Counter[str]
) -> dict | None:
    """One verified span naming the project type, used for the segment when title and quote do not name it."""
    from opportunity_radar.derive import SEGMENT_TERMS

    known = [quote.text] if quote else []
    known += [s["text"] for s in spans]
    for label, terms in SEGMENT_TERMS:
        if any(find_terms(t, label, terms) for t in known):
            return None
    for label, terms in SEGMENT_TERMS:
        hits = [(u, find_terms(u.text, label, terms)) for u in candidates]
        hits = [(u, h) for u, h in hits if h]
        if hits:
            unit, matches = min(hits, key=lambda x: (freq.get(x[0].text, 1) > 1, x[0].order))
            return {"text": unit.text, "supports": f"segment:{label}:{matches[0].term}"}
    return None
