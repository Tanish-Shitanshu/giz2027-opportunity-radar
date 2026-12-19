"""Keyword matching rules shared by evidence extraction and scoring.

German terms match as case-insensitive substrings so that compounds (Schalungsarbeiten, Stahlbetonbau) are
found. English terms match as whole words or phrases so that short terms such as RCC or dam do not fire inside
other words. Overlaps with configured exclusion words (for example Verschalung, which means cladding) are ignored.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache


@dataclass(frozen=True)
class Match:
    family: str
    term: str
    start: int
    end: int


@lru_cache(maxsize=4096)
def _en_pattern(term: str) -> re.Pattern[str]:
    return re.compile(r"(?<![\w])" + re.escape(term) + r"(?![\w])", re.IGNORECASE)


def _excluded(lowered: str, start: int, end: int, exclusions: tuple[str, ...]) -> bool:
    for word in exclusions:
        idx = lowered.find(word)
        while idx != -1:
            if idx <= start and end <= idx + len(word):
                return True
            idx = lowered.find(word, idx + 1)
    return False


def find_terms(
    text: str, family: str, terms: dict[str, list[str]], exclusions: tuple[str, ...] = ()
) -> list[Match]:
    lowered = text.lower()
    found: list[Match] = []
    for term in terms.get("de", []):
        t = term.lower()
        idx = lowered.find(t)
        while idx != -1:
            if not _excluded(lowered, idx, idx + len(t), exclusions):
                found.append(Match(family, term, idx, idx + len(t)))
                break
            idx = lowered.find(t, idx + 1)
    for term in terms.get("en", []):
        for m in _en_pattern(term).finditer(text):
            if not _excluded(lowered, m.start(), m.end(), exclusions):
                found.append(Match(family, term, m.start(), m.end()))
                break
    return sorted(found, key=lambda m: m.start)


def term_in(text: str, term: str, exclusions: tuple[str, ...] = ()) -> bool:
    """True if ``term`` matches ``text`` under either the German or the English rule."""
    de = find_terms(text, "_", {"de": [term]}, exclusions)
    en = find_terms(text, "_", {"en": [term]}, exclusions)
    return bool(de or en)
