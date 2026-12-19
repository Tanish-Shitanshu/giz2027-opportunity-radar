"""Relevance R (0-100): does this project need formwork? Noisy-OR over three witnesses, minus a penalty."""

from __future__ import annotations

from typing import Any

from opportunity_radar.keywords import find_terms


def category_witness(
    cpv_codes: list[str], procurement_group: str | None, cfg: dict[str, Any]
) -> tuple[float, str | None, bool]:
    """Return (weight, basis, present). Each code takes its longest matching prefix; the witness takes the max."""
    rows = cfg["cpv_weights"]
    best, basis = 0.0, None
    for code in cpv_codes:
        match_len, weight, name = -1, cfg["non_construction_weight"], "non_construction"
        for row_name, row in rows.items():
            for prefix in row["prefixes"]:
                if code.startswith(prefix) and len(prefix) > match_len:
                    match_len, weight, name = len(prefix), row["weight"], row_name
        if basis is None or weight > best:
            best, basis = weight, f"cpv:{code}->{name}"
    if cpv_codes:
        return best, basis, True
    if procurement_group == "CW":
        return cfg["wb_works_weight"], "wb:procurement_group=CW", True
    return 0.0, None, False


def keyword_witness(
    evidence_spans: list[dict[str, Any]], families: dict[str, Any]
) -> tuple[float, str | None]:
    best, basis = 0.0, None
    for span in evidence_spans:
        kind, family, term = span["supports"].split(":", 2)
        if kind != "keyword":
            continue
        weight = families[family]["weight"]
        if weight > best:
            best, basis = weight, f"span:{span['id']}:{family}:{term}"
    return best, basis


def semantic_witness(similarity: float | None, cfg: dict[str, Any]) -> tuple[float, float | None]:
    """Map cosine similarity to [0, cap]. Returns (witness, m) or (0, None) when no score is available."""
    if similarity is None:
        return 0.0, None
    m = min(max((similarity - cfg["s_low"]) / (cfg["s_high"] - cfg["s_low"]), 0.0), 1.0)
    return cfg["cap"] * m, m


def penalty(title: str, cpv_codes: list[str], scoring: dict[str, Any]) -> tuple[float, str | None]:
    pen_cfg = scoring["relevance"]["penalties"]
    families = scoring["relevance"]["witness_keyword"]["families"]
    exclusions = tuple(scoring["matching"]["exclude_overlaps"])
    best, basis = 0.0, None
    for name, row in pen_cfg.items():
        positive = row.get("positive_title_families", list(families))
        positive_title = any(find_terms(title, f, families[f]["terms"], exclusions) for f in positive)
        if row.get("only_if_no_positive_title_signal") and positive_title:
            title_hits = []
        else:
            title_hits = find_terms(title, name, row["terms"], exclusions)
        if title_hits and row["weight"] > best:
            best, basis = row["weight"], f"title:{name}:{title_hits[0].term}"
    main = cpv_codes[0] if cpv_codes else ""
    cpv_row, cpv_len = None, -1
    for name, row in pen_cfg.items():
        for prefix in row.get("cpv_prefixes", []):
            if main.startswith(prefix) and len(prefix) > cpv_len:
                cpv_row, cpv_len = name, len(prefix)
    if cpv_row and pen_cfg[cpv_row]["weight"] > best:
        best, basis = pen_cfg[cpv_row]["weight"], f"cpv:{main}:{cpv_row}"
    return best, basis


def noisy_or(witnesses: list[float]) -> float:
    product = 1.0
    for w in witnesses:
        product *= 1.0 - w
    return 1.0 - product


def relevance(w1: float, w2: float, w3: float, p: float) -> float:
    return 100.0 * noisy_or([w1, w2, w3]) * (1.0 - p)
