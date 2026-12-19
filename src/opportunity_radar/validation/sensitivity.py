"""Weight sensitivity (Monte Carlo) and ablation on the deduplicated eligible candidate pool."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

import numpy as np
from scipy.stats import kendalltau

from opportunity_radar.pipeline import CANDIDATES_PATH, RECORDS_JSON
from opportunity_radar.scoring.score import score

POOL_CODES = {"SELECTED", "BELOW_TOP_25", "BUYER_CAP"}


def load_pool() -> list[dict[str, Any]]:
    """Gate-passed, scored, relevance >= threshold, one notice per procedure: the set selection ranks."""
    pool = []
    with CANDIDATES_PATH.open(encoding="utf-8") as fh:
        for line in fh:
            c = json.loads(line)
            if c.get("selection", {}).get("code") in POOL_CODES:
                pool.append(c)
    return pool


def selected_ids() -> set[str]:
    return {r["id"] for r in json.loads(RECORDS_JSON.read_text(encoding="utf-8"))["records"]}


def _category_rows(codes: list[str], group: str | None, cfg: dict[str, Any]) -> list[str]:
    rows = cfg["cpv_weights"]
    out = []
    for code in codes:
        best, name = -1, "non_construction"
        for row_name, row in rows.items():
            for prefix in row["prefixes"]:
                if code.startswith(prefix) and len(prefix) > best:
                    best, name = len(prefix), row_name
        out.append(name)
    if not codes and group == "CW":
        out.append("wb_works")
    return out


@dataclass
class Features:
    ids: list[str]
    markets: np.ndarray
    cat_rows: list[list[str]]
    kw_families: list[list[str]]
    m: np.ndarray
    pen_family: list[str | None]
    size_fit: np.ndarray
    stage: list[str]
    age: np.ndarray
    contact: list[str]
    access: list[str]


def features(pool: list[dict[str, Any]], scoring: dict[str, Any]) -> Features:
    sem = scoring["relevance"]["witness_semantic"]
    out = Features([], np.array([]), [], [], np.array([]), [], np.array([]), [], np.array([]), [], [])
    markets, m, size, age = [], [], [], []
    for c in pool:
        b = c["assessment"]["breakdown"]
        out.ids.append(c["id"])
        markets.append(c["market"])
        out.cat_rows.append(
            _category_rows(
                c["facts"].get("cpv_codes") or [],
                c["facts"].get("procurement_group"),
                scoring["relevance"]["witness_category"],
            )
        )
        out.kw_families.append(
            sorted(
                {
                    s["supports"].split(":")[1]
                    for s in c["facts"]["evidence_spans"]
                    if s["supports"].startswith("keyword:")
                }
            )
        )
        s = b.get("semantic_similarity")
        m.append(
            0.0 if s is None else min(max((s - sem["s_low"]) / (sem["s_high"] - sem["s_low"]), 0.0), 1.0)
        )
        basis = b.get("penalty_basis")
        out.pen_family.append(
            basis.split(":")[-1]
            if basis and basis.startswith("cpv:")
            else basis.split(":")[1]
            if basis
            else None
        )
        size.append(b["factors"]["size_fit"])
        out.stage.append(c["derived"]["stage"])
        age.append(c["derived"]["age_days"])
        out.contact.append(
            "winner" if c["facts"].get("winners") else "buyer" if c["facts"].get("buyer") else "none"
        )
        out.access.append(c["derived"]["procurement_access"])
    out.markets, out.m, out.size_fit, out.age = (
        np.array(markets),
        np.array(m),
        np.array(size),
        np.array(age, dtype=float),
    )
    return out


def weights_from(scoring: dict[str, Any]) -> dict[str, float]:
    r, o = scoring["relevance"], scoring["opportunity"]
    w: dict[str, float] = {}
    for name, row in r["witness_category"]["cpv_weights"].items():
        w[f"cat.{name}"] = row["weight"]
    w["cat.wb_works"] = r["witness_category"]["wb_works_weight"]
    for name, fam in r["witness_keyword"]["families"].items():
        w[f"kw.{name}"] = fam["weight"]
    w["sem.cap"] = r["witness_semantic"]["cap"]
    for name, row in r["penalties"].items():
        w[f"pen.{name}"] = row["weight"]
    for name, e in o["exponents"].items():
        w[f"exp.{name}"] = e
    for name, row in o["timing"]["stages"].items():
        w[f"stage.{name}"] = row["weight"]
    for name, v in o["actionability"]["contact"].items():
        w[f"contact.{name}"] = v
    for name, v in o["actionability"]["access"].items():
        w[f"access.{name}"] = v
    return w


def opportunity_scores(f: Features, w: dict[str, float], scoring: dict[str, Any]) -> np.ndarray:
    stages = scoring["opportunity"]["timing"]["stages"]
    w1 = np.array([max([w.get(f"cat.{r}", 0.0) for r in rows], default=0.0) for rows in f.cat_rows])
    w2 = np.array([max([w[f"kw.{k}"] for k in fams], default=0.0) for fams in f.kw_families])
    w3 = w["sem.cap"] * f.m
    p = np.array([w[f"pen.{k}"] if k else 0.0 for k in f.pen_family])
    r = (1 - (1 - w1) * (1 - w2) * (1 - w3)) * (1 - p)
    t = np.array(
        [w[f"stage.{s}"] * 0.5 ** (a / stages[s]["half_life"]) for s, a in zip(f.stage, f.age, strict=True)]
    )
    a = np.array([w[f"contact.{c}"] * w[f"access.{x}"] for c, x in zip(f.contact, f.access, strict=True)])
    exps = np.array([w["exp.relevance"], w["exp.size_fit"], w["exp.timing"], w["exp.actionability"]])
    exps = exps / exps.sum()
    floor = scoring["opportunity"]["floor"]
    factors = np.vstack([r, f.size_fit, t, a]).T
    o = 100 * np.prod(np.maximum(factors, floor) ** exps, axis=1)
    return np.where(r <= 0, 0.0, o)


def _top(ids: np.ndarray, scores: np.ndarray, k: int) -> set[str]:
    order = np.lexsort((ids, -scores))
    return set(ids[order[:k]])


def run_sensitivity(
    scoring: dict[str, Any], runs: int = 1000, seed: int = 42, low: float = 0.8, high: float = 1.2
) -> dict[str, Any]:
    pool = load_pool()
    f = features(pool, scoring)
    base_w = weights_from(scoring)
    base = opportunity_scores(f, base_w, scoring)
    stored = np.array([c["assessment"]["opportunity"] for c in pool])
    max_dev = float(np.max(np.abs(np.round(base, 1) - stored)))
    ids = np.array(f.ids)
    rng = np.random.default_rng(seed)
    chosen = selected_ids()
    taus: dict[str, list[float]] = {"DE": [], "IN": []}
    retention: dict[str, list[int]] = {"DE": [], "IN": []}
    sel_overlap: dict[str, list[float]] = {"DE": [], "IN": []}
    for _ in range(runs):
        w = {
            k: min(v * rng.uniform(low, high), 1.0)
            if not k.startswith("exp.")
            else v * rng.uniform(low, high)
            for k, v in base_w.items()
        }
        pert = opportunity_scores(f, w, scoring)
        for market in ("DE", "IN"):
            mask = f.markets == market
            taus[market].append(float(kendalltau(base[mask], pert[mask]).statistic))
            top_base = _top(ids[mask], base[mask], 10)
            retention[market].append(len(top_base & _top(ids[mask], pert[mask], 10)))
            sel_market = {i for i in chosen if i.startswith(market)}
            sel_overlap[market].append(len(sel_market & _top(ids[mask], pert[mask], 25)) / 25)
    all_tau = np.array(taus["DE"] + taus["IN"])
    all_ret = np.array(retention["DE"] + retention["IN"])
    hist = {str(k): int((all_ret == k).sum()) for k in range(11)}
    return {
        "runs": runs,
        "seed": seed,
        "perturbation": f"every weight, exponent and constant multiplied by U({low}, {high}), weights capped at 1, exponents renormalised to sum to 1",
        "pool_size": {m: int((f.markets == m).sum()) for m in ("DE", "IN")},
        "baseline_reproduction_max_abs_error": round(max_dev, 3),
        "kendall_tau": {
            "mean": round(float(all_tau.mean()), 4),
            "p5": round(float(np.percentile(all_tau, 5)), 4),
            "p50": round(float(np.percentile(all_tau, 50)), 4),
            "p95": round(float(np.percentile(all_tau, 95)), 4),
        },
        "top10_retention": {"mean": round(float(all_ret.mean()), 3), "histogram": hist},
        "per_market": {
            m: {
                "kendall_tau_mean": round(float(np.mean(taus[m])), 4),
                "top10_retention_mean": round(float(np.mean(retention[m])), 3),
                "selection_overlap_mean": round(float(np.mean(sel_overlap[m])), 3),
            }
            for m in ("DE", "IN")
        },
    }


ABLATIONS = [
    ("no_semantic", "Relevance without the AI semantic witness", frozenset({"semantic"})),
    ("no_size_fit", "Opportunity without size fit", frozenset({"size_fit"})),
    ("no_timing", "Opportunity without timing", frozenset({"timing"})),
]


def run_ablation(scoring: dict[str, Any], semantic: dict[str, float]) -> dict[str, Any]:
    pool = load_pool()
    chosen = selected_ids()
    min_r = scoring["selection"]["min_relevance"]
    base = {c["id"]: c["assessment"]["opportunity"] for c in pool}
    titles = {c["id"]: c["facts"]["title_original"] for c in pool}

    def ranks(scores: dict[str, float]) -> dict[str, int]:
        out: dict[str, int] = {}
        for market in ("DE", "IN"):
            ordered = sorted((i for i in scores if i.startswith(market)), key=lambda i: (-scores[i], i))
            out.update({i: n + 1 for n, i in enumerate(ordered)})
        return out

    base_rank = ranks(base)
    variants = []
    for name, label, disable in ABLATIONS:
        scores, below = {}, 0
        for c in pool:
            a = score(c["facts"], c["derived"], semantic.get(c["id"]), scoring, "ablation", disable=disable)
            scores[c["id"]] = a["opportunity"]
            below += int(a["relevance"] < min_r)
        var_rank = ranks(scores)
        taus, top10, sel = [], [], []
        for market in ("DE", "IN"):
            ids = [i for i in base if i.startswith(market)]
            taus.append(float(kendalltau([base[i] for i in ids], [scores[i] for i in ids]).statistic))
            b10 = {i for i in ids if base_rank[i] <= 10}
            v10 = {i for i in ids if var_rank[i] <= 10}
            top10.append(len(b10 & v10))
            v25 = {i for i in ids if var_rank[i] <= 25}
            sel.append(len({i for i in chosen if i.startswith(market)} & v25) / 25)
        shifts = sorted(((abs(var_rank[i] - base_rank[i]), i) for i in chosen if i in var_rank), reverse=True)
        variants.append(
            {
                "name": name,
                "label": label,
                "kendall_tau": round(float(np.mean(taus)), 4),
                "top10_overlap": round(float(np.mean(top10)), 1),
                "selection_overlap": round(float(np.mean(sel)), 3),
                "mean_abs_rank_shift": round(
                    float(np.mean([abs(var_rank[i] - base_rank[i]) for i in chosen if i in var_rank])), 2
                ),
                "falls_below_min_relevance": below,
                "biggest_movers": [
                    {"id": i, "title": titles[i], "from_rank": base_rank[i], "to_rank": var_rank[i]}
                    for _, i in shifts[:5]
                ],
            }
        )
    return {"pool_size": len(pool), "config_version": str(scoring["version"]), "variants": variants}


def sensitivity_markdown(rep: dict[str, Any]) -> str:
    k, t = rep["kendall_tau"], rep["top10_retention"]
    lines = [
        "# Weight sensitivity (Monte Carlo)",
        "",
        f"{rep['runs']} runs, seed {rep['seed']}: {rep['perturbation']}. Pool: deduplicated, gate-passed candidates with relevance "
        f"at least 40 ({rep['pool_size']['DE']} DE, {rep['pool_size']['IN']} IN). Baseline reproduced to within "
        f"{rep['baseline_reproduction_max_abs_error']} points.",
        "",
        f"- Mean Kendall tau against the baseline ranking: **{k['mean']:.3f}** (5th to 95th percentile {k['p5']:.3f} to {k['p95']:.3f}).",
        f"- Mean top-10 retention: **{t['mean']:.2f} of 10** per market.",
        "",
        "| Market | Kendall tau (mean) | Top-10 retention (mean) | Share of the selected 25 still in the top 25 |",
        "|---|---:|---:|---:|",
    ]
    for m, v in rep["per_market"].items():
        lines.append(
            f"| {m} | {v['kendall_tau_mean']:.3f} | {v['top10_retention_mean']:.2f} | {v['selection_overlap_mean'] * 100:.1f}% |"
        )
    lines += [
        "",
        "Top-10 retention distribution (market-runs):",
        "",
        "| Retained | " + " | ".join(t["histogram"]) + " |",
        "|---|" + "---:|" * 11,
    ]
    lines.append("| Count | " + " | ".join(str(v) for v in t["histogram"].values()) + " |")
    return "\n".join(lines) + "\n"


def ablation_markdown(rep: dict[str, Any]) -> str:
    lines = [
        "# Ablation",
        "",
        f"Each variant switches off one component and re-scores the {rep['pool_size']} candidates in the eligible pool.",
        "",
        "| Variant | Kendall tau | Top-10 overlap | Selected 25 still in top 25 | Mean rank shift of the 50 | Would fall below relevance 40 |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for v in rep["variants"]:
        lines.append(
            f"| {v['label']} | {v['kendall_tau']:.3f} | {v['top10_overlap']:.1f} | {v['selection_overlap'] * 100:.0f}% | {v['mean_abs_rank_shift']:.1f} | {v['falls_below_min_relevance']} |"
        )
    lines += ["", "## Biggest movers among the 50 selected records", ""]
    for v in rep["variants"]:
        lines.append(f"**{v['label']}**")
        lines.append("")
        for mv in v["biggest_movers"]:
            lines.append(f"- {mv['id']} ({mv['title'][:70]}): rank {mv['from_rank']} to {mv['to_rank']}")
        lines.append("")
    return "\n".join(lines)
