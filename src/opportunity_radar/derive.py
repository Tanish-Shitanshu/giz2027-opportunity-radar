"""Deterministic rules that turn verified facts into stage, demand type, access, segment and EUR value."""

from __future__ import annotations

from datetime import date
from typing import Any

from opportunity_radar.keywords import find_terms

TED_OPEN_PROCEDURES = {"open", "restricted", "neg-w-call", "comp-dial", "innovation", "comp-tend"}
UNKNOWN_DEADLINE_OPEN_DAYS = 45

SEGMENT_CPV = [
    ("Bridges & tunnels", ["45221"]),
    ("Water & wastewater", ["45247", "45252", "45232", "4524"]),
    ("Transport infrastructure (road/rail/metro)", ["45233", "45234", "45235", "45236"]),
    ("Residential buildings", ["45211"]),
    ("Energy & industrial", ["45251", "45255", "45213250", "45213251", "45213252"]),
    ("Non-residential buildings", ["45212", "45213", "45214", "45215", "45216", "452233"]),
]
SEGMENT_TERMS = [
    ("Bridges & tunnels", {"de": ["Brücke", "Tunnel", "Unterführung", "Überführung"], "en": ["bridge", "bridges", "tunnel", "flyover", "viaduct", "underpass", "culvert"]}),
    ("Water & wastewater", {"de": ["Kläranlage", "Abwasser", "Wasserwerk", "Hochbehälter", "Regenrückhaltebecken", "Talsperre"], "en": ["water supply", "water treatment", "water harvesting", "sewer", "sewage", "sewerage", "drainage", "reservoir", "dam", "check dam", "canal", "irrigation", "overhead tank", "intake well"]}),
    ("Transport infrastructure (road/rail/metro)", {"de": ["Straßenbau", "Strassenbau", "Fahrbahn", "Bahnstrecke", "Gleis", "Radweg", "Kreisverkehr", "Bahnsteig"], "en": ["road", "roads", "highway", "railway", "metro", "rail"]}),
    ("Residential buildings", {"de": ["Wohnungsbau", "Wohngebäude", "Wohnungen", "Wohnanlage"], "en": ["residential", "housing", "staff quarters", "dwelling"]}),
    ("Energy & industrial", {"de": ["Kraftwerk", "Umspannwerk", "Industrie", "Energiezentrale"], "en": ["power plant", "substation", "industrial", "solar"]}),
    ("Non-residential buildings", {"de": ["Schule", "Kita", "Krankenhaus", "Klinik", "Sporthalle", "Turnhalle", "Verwaltungsgebäude", "Feuerwehr", "Rathaus", "Hochschule", "Universität", "Museum"], "en": ["school", "hospital", "college", "university", "office building", "health centre", "health center", "building", "hostel", "market"]}),
]  # fmt: skip


def _prefix_match(code: str, prefixes: list[str]) -> bool:
    return any(code.startswith(p) for p in prefixes)


def segment_for(facts: dict[str, Any], texts: list[str], direct: bool) -> dict[str, Any]:
    if direct:
        return {"label": "Formwork supply/hire (direct)", "derived_from": ["demand_type:direct"]}
    for code in facts.get("cpv_codes") or []:
        for label, prefixes in SEGMENT_CPV:
            if _prefix_match(code, prefixes):
                return {"label": label, "derived_from": [f"cpv:{code}"]}
    for i, text in enumerate(texts):
        for label, terms in SEGMENT_TERMS:
            hits = find_terms(text, label, terms, ("weigh bridge", "weighbridge"))
            if hits:
                origin = "title" if i == 0 else "quote" if i == 1 else f"span:{i - 1}"
                return {"label": label, "derived_from": [f"{origin}:{hits[0].term}"]}
    return {"label": "Unclassified", "derived_from": []}


def derive(candidate: dict[str, Any], scoring: dict[str, Any]) -> dict[str, Any]:
    facts = candidate["facts"]
    hints = candidate.get("hints", {})
    source = candidate["source"]["name"]
    as_of = date.fromisoformat(str(scoring["as_of"]))
    pub = date.fromisoformat(facts["publication_date"])
    age = (as_of - pub).days
    deadline = date.fromisoformat(facts["deadline"]) if facts.get("deadline") else None
    deadline_passed = None if deadline is None else deadline < as_of
    rules: dict[str, str] = {}

    families = scoring["relevance"]["witness_keyword"]["families"]
    exclusions = tuple(scoring["matching"]["exclude_overlaps"])
    formwork_terms = families["formwork"]["terms"]
    span_texts = [s["text"] for s in facts.get("evidence_spans") or []]
    formwork_hit = any(
        find_terms(t, "formwork", formwork_terms, exclusions) for t in [facts["title_original"], *span_texts]
    )
    nature = (facts.get("contract_nature") or hints.get("contract_nature") or "").lower()
    direct = formwork_hit and nature in {"supplies", "services"}
    rules["demand_type"] = (
        "direct: formwork term in verified text of a supplies/services contract"
        if direct
        else "indirect: works contract or no formwork supply term; the winning contractor is the formwork customer"
    )

    notice_type = facts["notice_type"]
    if source == "TED":
        kind = (
            "award"
            if notice_type.startswith("can")
            else "planning"
            if notice_type.startswith("pin")
            else "tender"
        )
    else:
        kind = {"Contract Award": "award", "Invitation for Bids": "tender"}.get(notice_type, "planning")
    if kind == "award":
        stage = "award"
        rules["stage"] = f"award: notice type {notice_type}"
    elif kind == "planning":
        stage = "planning"
        rules["stage"] = f"planning: notice type {notice_type}"
    else:
        if deadline_passed is None:
            still_open = age <= UNKNOWN_DEADLINE_OPEN_DAYS
            reason = (
                f"no deadline published; treated as {'open' if still_open else 'expired'} at {age} days old"
            )
        else:
            still_open = not deadline_passed
            reason = f"deadline {deadline} {'not passed' if still_open else 'passed'} at as-of {as_of}"
        stage = ("direct_open" if direct else "tender_open") if still_open else "tender_expired"
        rules["stage"] = f"{stage}: {reason}"

    if source == "TED":
        access = "open" if (facts.get("procurement_method") or "") in TED_OPEN_PROCEDURES else "unknown"
        rules["procurement_access"] = (
            f"{access}: EU-wide TED procedure type {facts.get('procurement_method')}"
        )
    else:
        access = hints.get("access") or "unknown"
        rules["procurement_access"] = (
            f"{access}: World Bank method {facts.get('procurement_method')} and notice wording"
        )

    value = facts.get("value") or {}
    units = scoring["fx"]["units_per_eur"]
    value_eur = fx_rate = None
    if value.get("amount") is not None and value.get("currency") in units:
        fx_rate = float(units[value["currency"]])
        value_eur = round(float(value["amount"]) / fx_rate, 2)
        rules["value_eur"] = (
            f"{value['amount']} {value['currency']} / {fx_rate} (ECB {scoring['fx']['date']})"
        )

    return {
        "stage": stage,
        "demand_type": "direct" if direct else "indirect",
        "procurement_access": access,
        "segment": segment_for(
            facts,
            [facts["title_original"], (facts.get("fact_quote") or {}).get("text", ""), *span_texts],
            direct,
        ),
        "value_eur": value_eur,
        "fx_rate": fx_rate,
        "age_days": age,
        "deadline_passed": deadline_passed,
        "rules": rules,
    }
