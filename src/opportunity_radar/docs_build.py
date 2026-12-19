"""Build the technical report, slides and demo script. Every number is computed here from reports/ and data/."""

from __future__ import annotations

import json
import statistics
from collections import Counter
from string import Template
from typing import Any

import yaml

from opportunity_radar.pipeline import CANDIDATES_PATH, RECORDS_JSON
from opportunity_radar.scoring.config import load_scoring
from opportunity_radar.settings import DATA_DIR, DOCS_DIR, REPORTS_DIR, ROOT
from opportunity_radar.testcounts import junit_counts

TEMPLATES = DOCS_DIR / "templates"
STAGE_NAMES = {
    "award": "contract awards",
    "tender_open": "open tenders",
    "tender_expired": "tenders past deadline",
    "planning": "prior information notices",
    "direct_open": "open direct tenders",
}


def _pct(x: float, digits: int = 1) -> str:
    return f"{x * 100:.{digits}f}%"


def numbers() -> dict[str, Any]:
    scoring = load_scoring()
    records = json.loads(RECORDS_JSON.read_text(encoding="utf-8"))["records"]
    candidates = [
        json.loads(line) for line in CANDIDATES_PATH.read_text(encoding="utf-8").splitlines() if line.strip()
    ]
    excluded = [
        json.loads(line)
        for line in (DATA_DIR / "excluded_notices.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    red = json.loads((REPORTS_DIR / "redteam.json").read_text(encoding="utf-8"))
    sens = json.loads((REPORTS_DIR / "sensitivity.json").read_text(encoding="utf-8"))
    abl = json.loads((REPORTS_DIR / "ablation.json").read_text(encoding="utf-8"))
    cites = yaml.safe_load((DOCS_DIR / "citations.yaml").read_text(encoding="utf-8"))
    n: dict[str, Any] = {}

    n["config_version"] = str(scoring["version"])
    n["config_sha"] = scoring["_sha256"][:12]
    n["as_of"] = str(scoring["as_of"])
    n["fx_date"] = scoring["fx"]["date"]
    n["fx_usd"] = scoring["fx"]["units_per_eur"]["USD"]
    n["fx_inr"] = scoring["fx"]["units_per_eur"]["INR"]
    n["model"] = scoring["relevance"]["witness_semantic"]["model"].split("/")[-1]
    n["model_rev"] = scoring["relevance"]["witness_semantic"]["revision"][:8]
    for k, v in scoring["opportunity"]["exponents"].items():
        n[f"exp_{k}"] = v

    for m in ("DE", "IN"):
        rs = [r for r in records if r["market"] == m]
        cs = [c for c in candidates if c["market"] == m]
        o = [r["assessment"]["opportunity"] for r in rs]
        rel = [r["assessment"]["relevance"] for r in rs]
        n[f"{m}_records"] = len(rs)
        n[f"{m}_candidates"] = len(cs)
        n[f"{m}_gate_passed"] = sum(c["gate"]["passed"] for c in cs)
        n[f"{m}_gate_rejected"] = sum(not c["gate"]["passed"] for c in cs)
        n[f"{m}_o_min"], n[f"{m}_o_max"], n[f"{m}_o_med"] = min(o), max(o), statistics.median(o)
        n[f"{m}_r_med"] = statistics.median(rel)
        n[f"{m}_high"] = sum(r["assessment"]["confidence_band"] == "high" for r in rs)
        n[f"{m}_no_value"] = sum(r["derived"]["value_eur"] is None for r in rs)
        n[f"{m}_date_min"] = min(r["facts"]["publication_date"] for r in rs)
        n[f"{m}_date_max"] = max(r["facts"]["publication_date"] for r in rs)
        stages = Counter(r["derived"]["stage"] for r in rs)
        n[f"{m}_stages"] = ", ".join(f"{v} {STAGE_NAMES[k]}" for k, v in stages.most_common())
        sel = Counter(c["selection"]["code"] for c in cs)
        n[f"{m}_low_relevance"] = sel.get("LOW_RELEVANCE", 0)
        n[f"{m}_superseded"] = sel.get("SUPERSEDED", 0)
        values = [r["derived"]["value_eur"] for r in rs if r["derived"]["value_eur"] is not None]
        n[f"{m}_value_med"] = f"EUR {statistics.median(values) / 1e6:.1f}M" if values else "n/a"
        n[f"{m}_segments"] = ", ".join(
            f"{k} {v}" for k, v in Counter(r["derived"]["segment"]["label"] for r in rs).most_common(3)
        )

    n["records"] = len(records)
    n["candidates"] = len(candidates)
    n["excluded_privacy"] = sum(e["reason"] == "X_PERSONAL_DATA_WINNER" for e in excluded)
    n["excluded_other"] = sum(e["reason"] != "X_PERSONAL_DATA_WINNER" for e in excluded)
    n["fetched"] = len(candidates) + len(excluded)
    n["fetched_in"] = n["IN_candidates"] + len(excluded)
    n["high_total"] = n["DE_high"] + n["IN_high"]
    n["direct_total"] = sum(r["derived"]["demand_type"] == "direct" for r in records)
    n["url_status_ted"] = Counter(
        r["source"]["url_check"]["status"] for r in records if r["source"]["name"] == "TED"
    ).most_common(1)[0][0]
    n["url_checked"] = sum(bool(r["source"]["url_check"].get("content_confirmed")) for r in records)
    rejections = Counter(ch["code"] for c in candidates for ch in c["gate"]["checks"] if not ch["passed"])
    reasons = {
        "G3_QUOTE_PRESENT": "no sentence in the notice could serve as a verifiable quote",
        "G8_FIELD_GROUNDING": "a fact value was not found in the source after redaction",
    }
    n["rejections"] = (
        "; ".join(
            f"{v} failed {k.split('_')[0]} ({reasons.get(k, k)})" for k, v in sorted(rejections.items())
        )
        or "none"
    )
    n["rejected_total"] = sum(not c["gate"]["passed"] for c in candidates)
    n["gate_passed"] = n["candidates"] - n["rejected_total"]

    sims = [
        c["assessment"]["breakdown"]["semantic_similarity"]
        for c in candidates
        if c.get("assessment") and c["assessment"]["breakdown"].get("semantic_similarity") is not None
    ]
    sims.sort()
    n["sem_p10"], n["sem_med"], n["sem_p90"] = (
        f"{sims[len(sims) // 10]:.2f}",
        f"{statistics.median(sims):.2f}",
        f"{sims[9 * len(sims) // 10]:.2f}",
    )
    w3 = [r["assessment"]["breakdown"]["witnesses"]["semantic"] for r in records]
    n["sem_w3_med"] = f"{statistics.median(w3):.2f}"

    t = red["totals"]
    n["rt_mutations"], n["rt_rejected"], n["rt_rate"] = (
        t["mutations"],
        t["rejected"],
        _pct(t["rejection_rate"]),
    )
    n["rt_genuine"], n["rt_false"], n["rt_false_rate"] = (
        t["genuine"],
        t["false_rejections"],
        _pct(t["false_rejection_rate"]),
    )
    n["rt_fuzzy"], n["rt_fuzzy_rate"] = t["fuzzy_accepted"], _pct(t["fuzzy_acceptance_rate"])
    n["rt_fuzzy_threshold"] = f"{red['fuzzy_threshold']:.0f}"
    n["rt_operators"] = len(red["operators"])
    ops = {o["code"]: o for o in red["operators"]}
    for code in (
        "char_substitution",
        "number_alteration",
        "word_swap",
        "negation",
        "entity_substitution",
        "borrowed",
        "invented_sentence",
    ):
        n[f"rt_{code}_fuzzy"] = ops[code]["fuzzy_accepted"]
        n[f"rt_{code}_n"] = ops[code]["applicable"]
    rows = []
    for o in red["operators"]:
        rows.append(
            f"<tr><td>{o['label']}</td><td class=n>{o['applicable']}</td><td class=n>{o['rejected']}</td><td class=n>{o['fuzzy_accepted']}</td></tr>"
        )
    n["rt_table_rows"] = "\n".join(rows)

    k = sens["kendall_tau"]
    n["sens_runs"], n["sens_seed"] = sens["runs"], sens["seed"]
    n["sens_tau"], n["sens_tau_p5"], n["sens_tau_p95"] = (
        f"{k['mean']:.3f}",
        f"{k['p5']:.3f}",
        f"{k['p95']:.3f}",
    )
    n["sens_ret"] = f"{sens['top10_retention']['mean']:.2f}"
    n["sens_pool_de"], n["sens_pool_in"] = sens["pool_size"]["DE"], sens["pool_size"]["IN"]
    n["sens_sel_de"] = _pct(sens["per_market"]["DE"]["selection_overlap_mean"], 0)
    n["sens_sel_in"] = _pct(sens["per_market"]["IN"]["selection_overlap_mean"], 0)
    hist = sens["top10_retention"]["histogram"]
    total = sum(hist.values())
    n["sens_ret_8plus"] = _pct(sum(v for kk, v in hist.items() if int(kk) >= 8) / total, 0)

    for v in abl["variants"]:
        key = v["name"]
        n[f"abl_{key}_tau"] = f"{v['kendall_tau']:.3f}"
        n[f"abl_{key}_sel"] = _pct(v["selection_overlap"], 0)
        n[f"abl_{key}_top10"] = f"{v['top10_overlap']:.1f}"
        n[f"abl_{key}_shift"] = f"{v['mean_abs_rank_shift']:.1f}"
        n[f"abl_{key}_below"] = v["falls_below_min_relevance"]
    n["abl_pool"] = abl["pool_size"]

    sem_cfg = scoring["relevance"]["witness_semantic"]
    n["s_low"], n["s_high"], n["sem_cap"] = sem_cfg["s_low"], sem_cfg["s_high"], f"{sem_cfg['cap']:.2f}"
    n["s_span"] = f"{sem_cfg['s_high'] - sem_cfg['s_low']:.4f}"
    cmp = json.loads((REPORTS_DIR / "config_comparison.json").read_text(encoding="utf-8"))
    base_cfg = load_scoring(cmp["base_version"])
    n["cmp_base"], n["cmp_new"] = cmp["base_version"], cmp["new_version"]
    n["cmp_base_sha"] = cmp["base_sha256"][:12]
    n["base_s_low"] = base_cfg["relevance"]["witness_semantic"]["s_low"]
    n["base_s_high"] = base_cfg["relevance"]["witness_semantic"]["s_high"]
    for side in ("base", "new"):
        w = cmp["semantic_witness"][side]
        n[f"cmp_{side}_w_med"], n[f"cmp_{side}_w_iqr"] = w["median"], w["iqr"]
        n[f"cmp_{side}_w_p10"], n[f"cmp_{side}_w_p90"] = w["p10"], w["p90"]
        n[f"cmp_{side}_w_zero"] = _pct(w["share_near_zero"])
        ab = cmp["ai_ablation"][side]
        n[f"cmp_{side}_abl_sel"] = _pct(ab["selection_overlap"], 0)
        n[f"cmp_{side}_abl_tau"] = f"{ab['kendall_tau']:.3f}"
        n[f"cmp_{side}_abl_shift"] = f"{ab['mean_abs_rank_shift']:.1f}"
        n[f"cmp_{side}_abl_below"] = ab["falls_below_min_relevance"]
    n["cmp_rank_agree"] = cmp["semantic_rank_agreement"]
    n["cmp_r_mean"] = cmp["relevance"]["mean_change"]
    n["cmp_fell"], n["cmp_rose"] = (
        cmp["relevance"]["fell_below_threshold"],
        cmp["relevance"]["rose_above_threshold"],
    )
    n["cmp_tau_de"], n["cmp_tau_in"] = (
        cmp["opportunity_kendall_tau"]["DE"],
        cmp["opportunity_kendall_tau"]["IN"],
    )
    for m in ("DE", "IN"):
        sel = cmp["selection"][m]
        n[f"cmp_{m}_kept"], n[f"cmp_{m}_entered"], n[f"cmp_{m}_left"] = (
            sel["kept"],
            len(sel["entered"]),
            len(sel["left"]),
        )
    n["cmp_kept_total"] = cmp["selection"]["DE"]["kept"] + cmp["selection"]["IN"]["kept"]
    n["cmp_shift_mean"] = cmp["rank_shift_of_kept"]["mean_abs"]
    n["cmp_unchanged"] = cmp["rank_shift_of_kept"]["unchanged"]

    # Gate Lab arena on the top record: the same per-record computation the interface shows (sums to the report)
    from opportunity_radar.validation.redteam_record import record_attacks

    top = records[0]
    quotes = [r["facts"]["fact_quote"]["text"] for r in records]
    snapshot = (ROOT / top["source"]["snapshot_path"]).read_text(encoding="utf-8")
    hits = [
        a
        for a in record_attacks(
            top, snapshot, scoring, [q for q in quotes if q != top["facts"]["fact_quote"]["text"]]
        )
        if a["status"] == "attacked"
    ]
    n["arena_attacked"] = len(hits)
    n["arena_caught"] = sum(1 for a in hits if not a["gate_passed"])
    n["arena_fuzzy"] = sum(1 for a in hits if a["fuzzy_accepts"])

    tc = junit_counts()
    n["tests_unit"] = tc["suites"].get("unit", {}).get("counted", 0)
    n["tests_e2e"] = tc["suites"].get("e2e", {}).get("counted", 0)
    n["tests_total"], n["tests_failed"] = tc["total"], tc["failed"]

    for key, c in cites.items():
        n[f"cite_{key}_value"] = c["value"]
        n[f"cite_{key}_claim"] = c["claim"]
        n[f"cite_{key}_source"] = c["source"]
        n[f"cite_{key}_url"] = c["url"]
        n[f"cite_{key}_note"] = c.get("note", "")

    top = {
        m: max((r for r in records if r["market"] == m), key=lambda r: r["assessment"]["opportunity"])
        for m in ("DE", "IN")
    }
    for m, r in top.items():
        b = r["assessment"]["breakdown"]
        n[f"top_{m}_id"] = r["id"]
        n[f"top_{m}_title"] = r["facts"]["title_original"].replace("\n", " ")
        n[f"top_{m}_o"], n[f"top_{m}_r"], n[f"top_{m}_c"] = (
            r["assessment"]["opportunity"],
            r["assessment"]["relevance"],
            r["assessment"]["confidence"],
        )
        n[f"top_{m}_quote"] = r["facts"]["fact_quote"]["text"]
        n[f"top_{m}_w1"], n[f"top_{m}_w2"], n[f"top_{m}_w3"] = (
            b["witnesses"]["category"],
            b["witnesses"]["keyword"],
            b["witnesses"]["semantic"],
        )
        n[f"top_{m}_kw"] = (b["witness_basis"]["keyword"] or "").split(":")[-1]
        n[f"top_{m}_value"] = (
            f"EUR {r['derived']['value_eur'] / 1e6:.1f}M" if r["derived"]["value_eur"] else "not published"
        )
    return n


def render(name: str, n: dict[str, Any]) -> str:
    return Template((TEMPLATES / name).read_text(encoding="utf-8")).substitute({k: v for k, v in n.items()})


def html_to_pdf(
    html_path, pdf_path, page_format: str | None = "A4", width: str | None = None, height: str | None = None
) -> int:
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        page.goto(html_path.resolve().as_uri())
        page.wait_for_load_state("networkidle")
        kwargs: dict[str, Any] = {
            "path": str(pdf_path),
            "print_background": True,
            "prefer_css_page_size": True,
        }
        if page_format:
            kwargs["format"] = page_format
        if width and height:
            kwargs.update(width=width, height=height)
        page.pdf(**kwargs)
        browser.close()
    from pypdf import PdfReader

    return len(PdfReader(str(pdf_path)).pages)


def build_all() -> dict[str, Any]:
    n = numbers()
    (DOCS_DIR / "technical_report.html").write_text(render("technical_report.html", n), encoding="utf-8")
    (DOCS_DIR / "slides.html").write_text(render("slides.html", n), encoding="utf-8")
    (DOCS_DIR / "demo_script.md").write_text(render("demo_script.md", n), encoding="utf-8")
    report_pages = html_to_pdf(DOCS_DIR / "technical_report.html", DOCS_DIR / "technical_report.pdf")
    slide_pages = html_to_pdf(
        DOCS_DIR / "slides.html", DOCS_DIR / "slides.pdf", page_format=None, width="13.333in", height="7.5in"
    )
    return {
        "report_pages": report_pages,
        "slides": slide_pages,
        "tests_total": n["tests_total"],
        "tests_failed": n["tests_failed"],
    }
