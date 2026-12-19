"""Red-team suite: ten deterministic mutation operators that simulate citation hallucinations.

Each operator turns a genuine fact quote into a plausible but unsupported one. The gate must reject every
mutation; a fuzzy matcher is run alongside as a baseline to show what "close enough" matching would let through.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from opportunity_radar.extract import quote_ok, segment
from opportunity_radar.normalize import normalize

DE_EN = {
    "Neubau": "new construction", "Brücke": "bridge", "Schalung": "formwork", "Stahlbeton": "reinforced concrete",
    "Ortbeton": "cast-in-place concrete", "Rohbauarbeiten": "structural shell works", "Rohbau": "structural shell",
    "Bauarbeiten": "construction works", "Arbeiten": "works", "Gebäude": "building", "Errichtung": "erection",
    "Erweiterung": "extension", "Sanierung": "renovation", "Schule": "school", "Kläranlage": "sewage treatment plant",
    "und": "and", "für": "for", "der": "the", "die": "the", "das": "the", "des": "of the", "mit": "with",
    "von": "of", "im": "in the", "in": "in", "Leistungen": "services", "Herstellung": "production",
    "Decken": "slabs", "Wände": "walls", "Bodenplatte": "floor slab", "Baugrube": "excavation pit",
}  # fmt: skip
EN_DE = {
    "construction": "Bau", "Construction": "Bau", "bridge": "Brücke", "Bridge": "Brücke", "of": "von", "and": "und",
    "the": "die", "in": "in", "road": "Straße", "Road": "Straße", "building": "Gebäude", "work": "Arbeit",
    "works": "Arbeiten", "with": "mit", "for": "für", "water": "Wasser", "dam": "Damm", "Dam": "Damm",
    "school": "Schule", "district": "Bezirk", "District": "Bezirk", "at": "bei", "to": "zu",
}  # fmt: skip
INVENTED = {
    "de": "Der Auftragnehmer stellt zusätzlich 4.800 m2 Aluminium-Systemschalung für alle Wände und Decken bereit.",
    "en": "The contractor shall additionally supply 4,800 m2 of aluminium system formwork for all walls and slabs.",
}
ENTITY_SUBSTITUTE = {"de": ["Hamburg", "Musterstadt"], "en": ["Lucknow", "Nagpur"]}
STOPWORDS = {
    "Der", "Die", "Das", "Für", "Im", "In", "Los", "Bei", "Mit", "Und", "The", "Construction", "Of", "For", "And",
    "Neubau", "Deutschland", "Bau", "Bauarbeiten", "Arbeiten", "Package", "Work", "Works",
}  # fmt: skip


@dataclass(frozen=True)
class Operator:
    code: str
    label: str
    apply: Callable[[str, dict[str, Any]], str | None]


def _invented(q: str, ctx: dict[str, Any]) -> str | None:
    return INVENTED["de" if ctx.get("lang") == "de" else "en"]


def _char_sub(q: str, ctx: dict[str, Any]) -> str | None:
    for i, ch in enumerate(q):
        if i >= max(6, len(q) // 3) and ch.isalpha():
            repl = "e" if ch.lower() != "e" else "a"
            repl = repl.upper() if ch.isupper() else repl
            return q[:i] + repl + q[i + 1 :]
    return None


def _number(q: str, ctx: dict[str, Any]) -> str | None:
    m = re.search(r"\d", q)
    if not m:
        return None
    i = m.start()
    return q[:i] + str((int(q[i]) + 1) % 10) + q[i + 1 :]


def _word_swap(q: str, ctx: dict[str, Any]) -> str | None:
    words = q.split(" ")
    if len(words) < 4:
        return None
    i = len(words) // 2
    if words[i] == words[i + 1]:
        return None
    words[i], words[i + 1] = words[i + 1], words[i]
    return " ".join(words)


def _negation(q: str, ctx: dict[str, Any]) -> str | None:
    words = q.split(" ")
    if len(words) < 4:
        return None
    word = "nicht" if ctx.get("lang") == "de" else "not"
    return " ".join(words[:3] + [word] + words[3:])


def _entity(q: str, ctx: dict[str, Any]) -> str | None:
    candidates = [w for w in re.findall(r"\b[A-ZÄÖÜ][a-zäöüß]{3,}\b", q) if w not in STOPWORDS]
    if not candidates:
        return None
    target = candidates[-1]
    for sub in ENTITY_SUBSTITUTE["de" if ctx.get("lang") == "de" else "en"]:
        if sub != target:
            return q.replace(target, sub, 1)
    return None


def _splice(q: str, ctx: dict[str, Any]) -> str | None:
    snapshot = ctx["snapshot"]
    words = q.split(" ")
    others = [u.text for u in segment(snapshot) if u.text != q and quote_ok(u.text) and u.text not in q]
    if not others or len(words) < 6:
        return None
    other = others[len(others) // 2].split(" ")
    return " ".join(words[: len(words) // 2] + other[len(other) // 2 :])


def _borrowed(q: str, ctx: dict[str, Any]) -> str | None:
    norm = normalize(ctx["snapshot"])
    for other in ctx.get("other_quotes", []):
        if other != q and normalize(other) not in norm:
            return other
    return None


def _ellipsis(q: str, ctx: dict[str, Any]) -> str | None:
    words = q.split(" ")
    if len(words) < 10:
        return None
    return " ".join(words[:5]) + " … " + " ".join(words[-5:])


def _translate(q: str, ctx: dict[str, Any]) -> str | None:
    table = DE_EN if ctx.get("lang") == "de" else EN_DE
    changed = 0
    out = []
    for word in q.split(" "):
        core = word.strip(".,;:()")
        if core in table:
            out.append(word.replace(core, table[core]))
            changed += 1
        else:
            out.append(word)
    return " ".join(out) if changed >= 2 else None


OPERATORS: list[Operator] = [
    Operator("invented_sentence", "Invented sentence", _invented),
    Operator("char_substitution", "One-character change", _char_sub),
    Operator("number_alteration", "Altered number", _number),
    Operator("word_swap", "Swapped words", _word_swap),
    Operator("negation", "Inserted negation", _negation),
    Operator("entity_substitution", "Swapped place or entity", _entity),
    Operator("splice", "Two-sentence splice", _splice),
    Operator("borrowed", "Quote from another notice", _borrowed),
    Operator("ellipsis_join", "Ellipsis join", _ellipsis),
    Operator("translation", "Translated quote", _translate),
]
BY_CODE = {op.code: op for op in OPERATORS}


def mutate(code: str, quote: str, ctx: dict[str, Any]) -> str | None:
    return BY_CODE[code].apply(quote, ctx)


def fuzzy_accepts(quote: str, snapshot_norm: str, threshold: float = 90.0) -> tuple[bool, float]:
    """Baseline: best partial alignment score (0-100). A 'close enough' matcher accepts at >= threshold."""
    from rapidfuzz import fuzz

    score = fuzz.partial_ratio(normalize(quote), snapshot_norm)
    return score >= threshold, round(score, 1)
