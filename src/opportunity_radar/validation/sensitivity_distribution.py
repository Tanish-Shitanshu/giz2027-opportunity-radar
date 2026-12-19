"""Full per-run Kendall tau distribution of the sensitivity analysis (reports/sensitivity_distribution.json).

Re-runs the Monte Carlo of run_sensitivity with the same building blocks, the same seed and the same order
of random draws, and keeps every per-run value instead of only the summary statistics. A unit test checks
that the summary of this distribution equals reports/sensitivity.json exactly.

    python -m opportunity_radar.validation.sensitivity_distribution
"""

from __future__ import annotations

import json
from typing import Any

import numpy as np
from scipy.stats import kendalltau

from opportunity_radar.scoring.config import load_scoring
from opportunity_radar.settings import REPORTS_DIR
from opportunity_radar.validation.sensitivity import features, load_pool, opportunity_scores, weights_from

OUT = REPORTS_DIR / "sensitivity_distribution.json"


def run_distribution(
    scoring: dict[str, Any], runs: int = 1000, seed: int = 42, low: float = 0.8, high: float = 1.2
) -> dict[str, Any]:
    pool = load_pool()
    f = features(pool, scoring)
    base_w = weights_from(scoring)
    base = opportunity_scores(f, base_w, scoring)
    rng = np.random.default_rng(seed)
    taus: dict[str, list[float]] = {"DE": [], "IN": []}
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
    all_tau = np.array(taus["DE"] + taus["IN"])
    return {
        "runs": runs,
        "seed": seed,
        "config_version": str(scoring["version"]),
        "config_sha256": scoring["_sha256"],
        "note": "one Kendall tau per market and run, in run order; summary equals reports/sensitivity.json",
        "kendall_tau": {m: [round(t, 6) for t in v] for m, v in taus.items()},
        "summary": {
            "mean": round(float(all_tau.mean()), 4),
            "p5": round(float(np.percentile(all_tau, 5)), 4),
            "p50": round(float(np.percentile(all_tau, 50)), 4),
            "p95": round(float(np.percentile(all_tau, 95)), 4),
        },
    }


def main() -> None:
    payload = run_distribution(load_scoring())
    OUT.write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(payload["summary"]))


if __name__ == "__main__":
    main()
