"""Compare two scoring configuration versions on the same facts, candidates and semantic scores."""

from __future__ import annotations

import json
from typing import Any

import numpy as np
from scipy.stats import kendalltau, spearmanr

from opportunity_radar.pipeline import CANDIDATES_PATH, RECORDS_JSON, scored_at
from opportunity_radar.scoring.config import load_scoring
from opportunity_radar.scoring.embed import load_scores
from opportunity_radar.scoring.score import score
from opportunity_radar.settings import DATA_DIR, REPORTS_DIR


def _flatten(node: Any, prefix: str = "") -> dict[str, Any]:
    out: dict[str, Any] = {}
    if isinstance(node, dict):
        for k, v in node.items():
            if str(k).startswith("_"):
                continue
            out.update(_flatten(v, f"{prefix}.{k}" if prefix else str(k)))
    else:
        out[prefix] = node
    return out


def config_diff(a: dict[str, Any], b: dict[str, Any]) -> list[dict[str, Any]]:
    fa, fb = _flatten(a), _flatten(b)
    return [
        {"key": k, "from": fa.get(k), "to": fb.get(k)}
        for k in sorted(set(fa) | set(fb))
        if fa.get(k) != fb.get(k)
    ]


def _ranks(ids: list[str], values: dict[str, float]) -> dict[str, int]:
    out: dict[str, int] = {}
    for market in ("DE", "IN"):
        ordered = sorted((i for i in ids if i.startswith(market)), key=lambda i: (-values[i], i))
        out.update({i: n + 1 for n, i in enumerate(ordered)})
    return out


def _witness_stats(w3: np.ndarray, cap: float) -> dict[str, float]:
    return {
        "median": round(float(np.median(w3)), 3),
        "p10": round(float(np.percentile(w3, 10)), 3),
        "p90": round(float(np.percentile(w3, 90)), 3),
        "iqr": round(float(np.percentile(w3, 75) - np.percentile(w3, 25)), 3),
        "share_near_cap": round(float((w3 >= 0.95 * cap).mean()), 3),
        "share_near_zero": round(float((w3 <= 0.05 * cap).mean()), 3),
    }


def run_compare(base_version: str = "1.0.0", new_version: str = "1.1.0") -> dict[str, Any]:
    base, new = load_scoring(base_version), load_scoring(new_version)
    semantic = load_scores(new["relevance"]["witness_semantic"])
    candidates = [
        json.loads(line) for line in CANDIDATES_PATH.read_text(encoding="utf-8").splitlines() if line.strip()
    ]
    scored = [c for c in candidates if c.get("assessment") and c["gate"]["passed"]]
    min_r = new["selection"]["min_relevance"]

    a_base = {
        c["id"]: score(c["facts"], c["derived"], semantic.get(c["id"]), base, scored_at(base)) for c in scored
    }
    a_new = {
        c["id"]: score(c["facts"], c["derived"], semantic.get(c["id"]), new, scored_at(new)) for c in scored
    }
    ids = sorted(a_base)
    cap = new["relevance"]["witness_semantic"]["cap"]
    w3_base = np.array([a_base[i]["breakdown"]["witnesses"]["semantic"] for i in ids])
    w3_new = np.array([a_new[i]["breakdown"]["witnesses"]["semantic"] for i in ids])
    r_base = np.array([a_base[i]["relevance"] for i in ids])
    r_new = np.array([a_new[i]["relevance"] for i in ids])
    kw = np.array([a_new[i]["breakdown"]["witnesses"]["keyword"] for i in ids])

    o_base = {i: a_base[i]["opportunity"] for i in ids}
    o_new = {i: a_new[i]["opportunity"] for i in ids}
    taus = {}
    for market in ("DE", "IN"):
        m_ids = [i for i in ids if i.startswith(market)]
        taus[market] = round(
            float(kendalltau([o_base[i] for i in m_ids], [o_new[i] for i in m_ids]).statistic), 4
        )

    old_records = json.loads(
        (DATA_DIR / "archive" / f"v{base_version}" / "records_50.json").read_text(encoding="utf-8")
    )["records"]
    new_records = json.loads(RECORDS_JSON.read_text(encoding="utf-8"))["records"]
    titles = {r["id"]: r["facts"]["title_original"].replace("\n", " ") for r in old_records + new_records}
    old_rank = {}
    new_rank = {}
    for market in ("DE", "IN"):
        old_rank.update(
            {r["id"]: n + 1 for n, r in enumerate(r for r in old_records if r["market"] == market)}
        )
        new_rank.update(
            {r["id"]: n + 1 for n, r in enumerate(r for r in new_records if r["market"] == market)}
        )
    selection = {}
    for market in ("DE", "IN"):
        o = {i for i in old_rank if i.startswith(market)}
        n = {i for i in new_rank if i.startswith(market)}
        selection[market] = {
            "kept": len(o & n),
            "entered": [
                {"id": i, "title": titles[i], "rank": new_rank[i]} for i in sorted(n - o, key=new_rank.get)
            ],
            "left": [
                {"id": i, "title": titles[i], "rank_v1_0": old_rank[i]}
                for i in sorted(o - n, key=old_rank.get)
            ],
        }
    kept = [i for i in new_rank if i in old_rank]
    shifts = sorted(((abs(new_rank[i] - old_rank[i]), i) for i in kept), reverse=True)

    def ablation(path) -> dict[str, Any] | None:
        if not path.exists():
            return None
        rep = json.loads(path.read_text(encoding="utf-8"))
        v = next(x for x in rep["variants"] if x["name"] == "no_semantic")
        return {
            k: v[k]
            for k in (
                "kendall_tau",
                "top10_overlap",
                "selection_overlap",
                "mean_abs_rank_shift",
                "falls_below_min_relevance",
            )
        }

    return {
        "base_version": base_version,
        "new_version": new_version,
        "base_sha256": base["_sha256"],
        "new_sha256": new["_sha256"],
        "config_changes": config_diff(base, new),
        "candidates_compared": len(ids),
        "semantic_witness": {"base": _witness_stats(w3_base, cap), "new": _witness_stats(w3_new, cap)},
        "semantic_rank_agreement": round(float(spearmanr(w3_base, w3_new).statistic), 4),
        "semantic_vs_keyword_spearman": {
            "base": round(float(spearmanr(w3_base, kw).statistic), 4),
            "new": round(float(spearmanr(w3_new, kw).statistic), 4),
        },
        "relevance": {
            "mean_change": round(float((r_new - r_base).mean()), 2),
            "median_change": round(float(np.median(r_new - r_base)), 2),
            "fell_below_threshold": int(((r_base >= min_r) & (r_new < min_r)).sum()),
            "rose_above_threshold": int(((r_base < min_r) & (r_new >= min_r)).sum()),
        },
        "opportunity_kendall_tau": taus,
        "selection": selection,
        "rank_shift_of_kept": {
            "kept": len(kept),
            "mean_abs": round(float(np.mean([s for s, _ in shifts])), 2) if shifts else 0.0,
            "unchanged": sum(1 for s, _ in shifts if s == 0),
            "biggest": [
                {"id": i, "title": titles[i], "rank_v1_0": old_rank[i], "rank_v1_1": new_rank[i]}
                for s, i in shifts[:6]
                if s > 0
            ],
        },
        "ai_ablation": {
            "base": ablation(REPORTS_DIR / "archive" / f"v{base_version}" / "ablation.json"),
            "new": ablation(REPORTS_DIR / "ablation.json"),
        },
    }


def compare_markdown(c: dict[str, Any]) -> str:
    b, n = c["base_version"], c["new_version"]
    sw = c["semantic_witness"]
    rel = c["relevance"]
    lines = [
        f"# Scoring config v{b} vs v{n}",
        "",
        f"Same facts, same {c['candidates_compared']} gate-passed candidates, same stored semantic similarities; only the configuration differs.",
        "",
        "## What changed",
        "",
        "| Key | v" + b + " | v" + n + " |",
        "|---|---:|---:|",
    ]
    for d in c["config_changes"]:
        lines.append(f"| `{d['key']}` | {d['from']} | {d['to']} |")
    lines += [
        "",
        "## Semantic (AI) witness across candidates",
        "",
        f"| | v{b} | v{n} |",
        "|---|---:|---:|",
        f"| Median | {sw['base']['median']} | {sw['new']['median']} |",
        f"| 10th to 90th percentile | {sw['base']['p10']} to {sw['base']['p90']} | {sw['new']['p10']} to {sw['new']['p90']} |",
        f"| Interquartile range | {sw['base']['iqr']} | {sw['new']['iqr']} |",
        f"| Share at 95 % of the cap or more | {sw['base']['share_near_cap'] * 100:.1f}% | {sw['new']['share_near_cap'] * 100:.1f}% |",
        f"| Share at 5 % of the cap or less | {sw['base']['share_near_zero'] * 100:.1f}% | {sw['new']['share_near_zero'] * 100:.1f}% |",
        "",
        f"The recalibration is a monotone rescaling: the rank agreement of the witness between versions is {c['semantic_rank_agreement']} "
        "(it differs from 1 only through clipping), so the model prefers the same notices. What changes is how much the AI "
        "signal moves relevance relative to the rule-based witnesses.",
        "",
        "## Effect on scores and selection",
        "",
        f"- Relevance changed by {rel['mean_change']} points on average (median {rel['median_change']}); "
        f"{rel['fell_below_threshold']} candidates fell below relevance 40 and {rel['rose_above_threshold']} rose above it.",
        f"- Kendall tau of opportunity between versions: DE {c['opportunity_kendall_tau']['DE']}, IN {c['opportunity_kendall_tau']['IN']}.",
    ]
    for market, s in c["selection"].items():
        lines.append(
            f"- {market}: {s['kept']} of 25 records kept, {len(s['entered'])} entered, {len(s['left'])} left."
        )
        for e in s["entered"]:
            lines.append(f"  - entered at rank {e['rank']}: {e['id']} ({e['title'][:70]})")
        for e in s["left"]:
            lines.append(f"  - left (was rank {e['rank_v1_0']}): {e['id']} ({e['title'][:70]})")
    rs = c["rank_shift_of_kept"]
    lines += [
        f"- Rank within market of the {rs['kept']} kept records: mean absolute shift {rs['mean_abs']}, {rs['unchanged']} unchanged."
    ]
    for m in rs["biggest"]:
        lines.append(f"  - {m['id']} ({m['title'][:60]}): rank {m['rank_v1_0']} to {m['rank_v1_1']}")
    ab = c["ai_ablation"]
    if ab["base"] and ab["new"]:
        lines += [
            "",
            "## AI ablation under each version (relevance without the semantic witness)",
            "",
            f"| | v{b} | v{n} |",
            "|---|---:|---:|",
            f"| Kendall tau vs full model | {ab['base']['kendall_tau']} | {ab['new']['kendall_tau']} |",
            f"| Top-10 overlap | {ab['base']['top10_overlap']} | {ab['new']['top10_overlap']} |",
            f"| Selected 25 still in top 25 | {ab['base']['selection_overlap'] * 100:.0f}% | {ab['new']['selection_overlap'] * 100:.0f}% |",
            f"| Mean rank shift of the 50 | {ab['base']['mean_abs_rank_shift']} | {ab['new']['mean_abs_rank_shift']} |",
            f"| Pool candidates falling below relevance 40 | {ab['base']['falls_below_min_relevance']} | {ab['new']['falls_below_min_relevance']} |",
        ]
    return "\n".join(lines) + "\n"
