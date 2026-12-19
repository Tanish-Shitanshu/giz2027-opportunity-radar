# Global Business Opportunity Radar

Verifiable Fact-vs-AI Opportunity Radar for a construction and formwork SME, covering Germany and India.
The radar finds near-term formwork demand in official procurement notices (TED for Germany, World Bank for India), proves every fact word for word against the source with a deterministic citation gate, and ranks leads with a versioned, hash-locked scoring formula in which AI can support the facts but never replace them.

## Quick start

Requires Python 3.11 or newer. No API keys, no Node.js and no network access are needed to run the app: the dataset, the snapshots and the built interface are included.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -e .
.venv/bin/radar serve
```

Then open http://127.0.0.1:8000. The commands call the virtual environment's programs directly, so they work even if your shell aliases `python` or `pip` to another installation. On Windows use `py -m venv .venv`, `.venv\Scripts\python -m pip install -e .` and `.venv\Scripts\radar serve`. On first launch the app asks for a reviewer name, which is recorded in the audit log. There is no login: this is a single-user local pilot with public data only. Use `radar serve --port 8080` to choose another port.

## Using the interface

The app opens on the **Overview**: a radar scope where every blip is one of the 50 verified records, the headline numbers, a three-step replay of how the top record earned its place, and the pipeline funnel from every fetched notice to the 25 + 25 selected. From there:

| Page | What it shows |
|---|---|
| Overview | Radar scope, headline numbers with links to their evidence, the gate story on the top record, the pipeline funnel, one card per market |
| Radar | The 50 records as a sortable, filterable table (or as a scope, or DE and IN side by side), with CSV and JSON export of exactly what is on screen |
| Record view | The ten gate checks replayed in sequence, the source text with the quote and evidence spans marked at their offsets, and the score assembled step by step from its receipt |
| Gate Lab | Edit a quote or launch one of the ten red-team attacks and watch the gate decide, next to a fuzzy matcher |
| Method | Formulas with the live constants, noisy-OR and product-vs-sum playgrounds, v1.0.0 vs v1.1.0, sensitivity, ablation and a preview-only what-if |
| Data & audit | Source health, a record-by-record verification run, gate rejections by reason code, privacy exclusions and the review log |

Verified facts are drawn with solid lines and model output with dashed lines and a hatch, everywhere. Press **Ctrl K** (or **⌘K**) to search records and pages, **Tour** for a seven-stop walkthrough that follows `docs/demo_script.md`, and **Reduce motion** to turn every animation into an instant change (the operating system's reduced-motion setting is respected too). On the Radar, `/` focuses search, `j` and `k` move between rows, `Enter` opens a record and `s` cycles its status. Old links such as `/?market=DE` redirect to `/radar?market=DE`.

## Verify the data yourself

```bash
.venv/bin/radar verify          # re-runs all ten gate checks on the 50 records against the shipped snapshots (offline)
.venv/bin/radar verify --live   # re-fetches every notice from the official APIs and re-checks each quote (needs network)
```

The live URL checks are dated. If more than 72 hours have passed since the last live check, offline verification still passes but prints a warning suggesting `--live`.

## Run the tests

```bash
.venv/bin/python -m pip install -e ".[dev]"
make test             # unit, scoring, config, privacy, dataset and API tests (offline)
```

The browser end-to-end suite needs Playwright: `.venv/bin/python -m pip install -e ".[e2e]"`, then `.venv/bin/playwright install chromium` and `make e2e`. Its accessibility check runs axe-core from `web/node_modules` (installed by `make web`) and is skipped when that folder is absent.
Test reports are written to `reports/tests/`.

## What is inside

| Path | Contents |
|---|---|
| `data/records_50.json`, `data/records_50.csv` | The deliverable: 25 German and 25 Indian opportunity records |
| `data/candidates.jsonl` | Every candidate notice with its gate result, scores and the reason it was or was not selected |
| `data/snapshots/` | Redacted source text of every candidate, hashed; the evidence behind every quote |
| `data/excluded_notices.jsonl` | Notice ids excluded before the gate for privacy (awards to individuals); no text is stored |
| `config/scoring/v1.1.0.yaml` | The active scoring configuration (semantic witness recalibrated to corpus percentiles) |
| `config/scoring/v1.0.0.yaml` | The first release, kept unchanged; `LOCK.json` pins the SHA-256 of both, and `CHANGELOG.md` explains the change |
| `data/archive/v1.0.0/`, `reports/archive/v1.0.0/` | Records and validation reports produced under v1.0.0, for comparison |
| `config/sources.yaml` | Allowlisted hosts, rate limits, licences and attribution |
| `reports/` | Red-team, sensitivity, ablation and config comparison results (JSON and Markdown), and test reports |
| `docs/` | Technical report, slides, demo script, methodology, sources, assumptions, data dictionary, JSON schema, screenshots |
| `src/opportunity_radar/` | Python package: ingestion, normalisation, redaction, extraction, gate, scoring, selection, API |
| `web/` | React interface (source in `web/src`, built files in `web/dist`) |
| `tests/` | Unit, API, dataset and browser tests; real and clearly labelled synthetic fixtures |

## Command reference

| Command | What it does |
|---|---|
| `radar serve` | Start the web app and API |
| `radar verify [--live]` | Re-run the citation gate on the 50 records |
| `radar ingest` | Fetch notices from the TED and World Bank APIs, snapshot, redact, extract and gate them (network) |
| `radar build [--offline]` | Score all candidates, select 25 per market, run live URL checks on the shortlist, export |
| `radar redteam` | Measure gate rejection of ten hallucination types, with a fuzzy-matching baseline |
| `radar sensitivity` | Monte Carlo weight sensitivity (1,000 runs, seed 42) |
| `radar ablation` | Ranking changes without the AI witness, size fit or timing |
| `radar compare` | v1.0.0 vs v1.1.0 on the same candidates: AI witness spread, rank shifts, selection changes, AI ablation |
| `radar docs` | Rebuild the report, slides and demo script from `reports/` and `data/` |

Rebuilding the dataset from scratch (`radar ingest` then `radar build`) needs network access. Re-computing the semantic witness needs the optional embedding model: `.venv/bin/python -m pip install -e ".[embed]"`. Precomputed semantic scores ship in `data/semantic_scores.json`, together with the model id and revision.

## Data sources, licences and attribution

- **TED, Tenders Electronic Daily.** Source: Tenders Electronic Daily (TED), Publications Office of the European Union. Reused under the European Commission reuse notice (Commission Decision 2011/833/EU), as listed for the TED dataset on data.europa.eu.
- **World Bank procurement notices.** The World Bank: Procurement Notices: World Bank procurement notices API. Licensed under CC BY 4.0 (World Bank Terms of Use for Datasets).

Details, endpoints and field names are in `docs/sources.md`. Personal data is removed before anything is stored for shipping: contact fields are dropped, emails, phone numbers and named contact persons are redacted, and awards won by individuals are excluded.
