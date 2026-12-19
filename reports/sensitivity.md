# Weight sensitivity (Monte Carlo)

1000 runs, seed 42: every weight, exponent and constant multiplied by U(0.8, 1.2), weights capped at 1, exponents renormalised to sum to 1. Pool: deduplicated, gate-passed candidates with relevance at least 40 (1773 DE, 222 IN). Baseline reproduced to within 0.1 points.

- Mean Kendall tau against the baseline ranking: **0.941** (5th to 95th percentile 0.901 to 0.970).
- Mean top-10 retention: **8.96 of 10** per market.

| Market | Kendall tau (mean) | Top-10 retention (mean) | Share of the selected 25 still in the top 25 |
|---|---:|---:|---:|
| DE | 0.943 | 8.81 | 91.0% |
| IN | 0.939 | 9.11 | 68.9% |

Top-10 retention distribution (market-runs):

| Retained | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Count | 0 | 0 | 0 | 0 | 1 | 8 | 19 | 178 | 162 | 1099 | 533 |
