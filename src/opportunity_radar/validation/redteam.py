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


def run_redteam(
    records: list[dict[str, Any]], scoring: dict[str, Any], fuzzy_threshold: float = 90.0
) -> dict[str, Any]:
    """Apply every operator to every record's fact quote and run the full gate offline."""
    from opportunity_radar.gate import run_gate
    from opportunity_radar.settings import ROOT

    per_op: dict[str, dict[str, Any]] = {
        op.code: {"applicable": 0, "rejected": 0, "fuzzy_accepted": 0, "caught_by": {}, "example": None}
        for op in OPERATORS
    }
    genuine_rejected: list[str] = []
    not_hallucinations = 0
    quotes = [r["facts"]["fact_quote"]["text"] for r in records]
    for r in records:
        snapshot = (ROOT / r["source"]["snapshot_path"]).read_text(encoding="utf-8")
        norm = normalize(snapshot)
        quote = r["facts"]["fact_quote"]["text"]
        if not run_gate(r, snapshot, scoring, mode="offline").passed:
            genuine_rejected.append(r["id"])
        ctx = {
            "lang": r["facts"]["fact_quote"]["lang"],
            "snapshot": snapshot,
            "other_quotes": [q for q in quotes if q != quote],
        }
        for op in OPERATORS:
            mutated = op.apply(quote, ctx)
            if mutated is None:
                continue
            if normalize(mutated) in norm:
                not_hallucinations += 1
                continue
            stats = per_op[op.code]
            stats["applicable"] += 1
            result = run_gate(r, snapshot, scoring, mode="offline", quote_override=mutated)
            failed = result.failed_codes
            if not result.passed:
                stats["rejected"] += 1
            for code in failed:
                stats["caught_by"][code] = stats["caught_by"].get(code, 0) + 1
            accepted, fscore = fuzzy_accepts(mutated, norm, fuzzy_threshold)
            stats["fuzzy_accepted"] += int(accepted)
            if stats["example"] is None or (accepted and not stats["example"]["fuzzy_accepts"]):
                stats["example"] = {
                    "record_id": r["id"],
                    "original": quote,
                    "mutated": mutated,
                    "gate_failed": failed,
                    "fuzzy_score": fscore,
                    "fuzzy_accepts": accepted,
                }
    operators = []
    for op in OPERATORS:
        s = per_op[op.code]
        operators.append(
            {
                "code": op.code,
                "label": op.label,
                "applicable": s["applicable"],
                "rejected": s["rejected"],
                "rejection_rate": round(s["rejected"] / s["applicable"], 4) if s["applicable"] else None,
                "fuzzy_accepted": s["fuzzy_accepted"],
                "caught_by": dict(sorted(s["caught_by"].items())),
                "example": s["example"],
            }
        )
    mutations = sum(o["applicable"] for o in operators)
    rejected = sum(o["rejected"] for o in operators)
    fuzzy = sum(o["fuzzy_accepted"] for o in operators)
    return {
        "records": len(records),
        "config_version": str(scoring["version"]),
        "config_sha256": scoring["_sha256"],
        "fuzzy_threshold": fuzzy_threshold,
        "fuzzy_method": "rapidfuzz partial_ratio between the normalised quote and the normalised snapshot",
        "operators": operators,
        "skipped_not_hallucination": not_hallucinations,
        "totals": {
            "mutations": mutations,
            "rejected": rejected,
            "rejection_rate": round(rejected / mutations, 4) if mutations else 0.0,
            "genuine": len(records),
            "false_rejections": len(genuine_rejected),
            "false_rejection_rate": round(len(genuine_rejected) / len(records), 4) if records else 0.0,
            "false_rejected_ids": genuine_rejected,
            "fuzzy_accepted": fuzzy,
            "fuzzy_acceptance_rate": round(fuzzy / mutations, 4) if mutations else 0.0,
        },
    }


def redteam_markdown(rep: dict[str, Any]) -> str:
    t = rep["totals"]
    lines = [
        "# Red-team report: citation hallucination rejection",
        "",
        f"Config v{rep['config_version']} (sha256 {rep['config_sha256'][:12]}), {rep['records']} shipped records, "
        f"{t['mutations']} hallucinated quotes generated by {len(rep['operators'])} mutation operators.",
        "",
        "## Confusion matrix",
        "",
        "| | Gate accepts | Gate rejects | Fuzzy baseline accepts | Fuzzy baseline rejects |",
        "|---|---:|---:|---:|---:|",
        f"| Genuine quotes ({t['genuine']}) | {t['genuine'] - t['false_rejections']} | {t['false_rejections']} | - | - |",
        f"| Hallucinated quotes ({t['mutations']}) | {t['mutations'] - t['rejected']} | {t['rejected']} | {t['fuzzy_accepted']} | {t['mutations'] - t['fuzzy_accepted']} |",
        "",
        f"Gate rejection rate on hallucinations: **{t['rejection_rate'] * 100:.1f}%**. "
        f"False-rejection rate on genuine quotes: **{t['false_rejection_rate'] * 100:.1f}%**. "
        f"A fuzzy matcher ({rep['fuzzy_method']}, threshold {rep['fuzzy_threshold']:.0f}) would have accepted "
        f"**{t['fuzzy_acceptance_rate'] * 100:.1f}%** of the hallucinated quotes.",
        "",
        "## By operator",
        "",
        "| Operator | Applicable | Rejected by gate | Rate | Accepted by fuzzy baseline | Checks that caught it |",
        "|---|---:|---:|---:|---:|---|",
    ]
    for o in rep["operators"]:
        rate = "-" if o["rejection_rate"] is None else f"{o['rejection_rate'] * 100:.1f}%"
        caught = ", ".join(f"{k.split('_')[0]} {v}" for k, v in o["caught_by"].items())
        lines.append(
            f"| {o['label']} | {o['applicable']} | {o['rejected']} | {rate} | {o['fuzzy_accepted']} | {caught} |"
        )
    lines += [
        "",
        f"Operators apply only where they make sense (for example, number alteration needs a digit in the quote). "
        f"{rep['skipped_not_hallucination']} mutations that happened to produce text genuinely present in the source were "
        "not counted as hallucinations.",
        "",
        "## Examples",
        "",
    ]
    for o in rep["operators"]:
        ex = o["example"]
        if not ex:
            continue
        lines += [
            f"**{o['label']}** ({ex['record_id']}): gate failed {', '.join(ex['gate_failed']) or 'nothing'}; fuzzy score {ex['fuzzy_score']}.",
            "",
            f"- Genuine: {ex['original']}",
            f"- Mutated: {ex['mutated']}",
            "",
        ]
    return "\n".join(lines) + "\n"
