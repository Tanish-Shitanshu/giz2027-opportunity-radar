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

The interface is one continuous console with two themes: **Console** (dark, the default) and **Drawing** (warm paper, for bright projectors and print), switched with the sun/moon button in the header and remembered per browser. Every page opens with a drawing-sheet title block (section number, purpose, config version, hash, as-of date and verification status).

| Page | What it shows |
|---|---|
| 01 Overview | The radar scope (every blip is one of the 50 records; hovering draws a callout), a live scan log that adds a line each time the sweep crosses a real record, headline numbers with proof links, a scroll-driven replay of how the top record earned its place, the pipeline from every fetched notice to the 25 + 25 selected, and one card per market |
| 02 Radar | Market pulse (both markets on one 0-100 axis, re-flowing with every filter), filters with live counts and saved views, a sortable grid with expandable evidence rows, row selection with bulk status changes, and Table, Scope and Compare views; CSV and JSON export of exactly what is on screen |
| 03 Dossier (record view) | Ten gate checks replayed by a scanning line, the source text with the quote and evidence spans marked at their offsets plus a minimap, the relevance waterfall, the opportunity gauge with its timing and size-fit curves, and the formula with this record's numbers |
| 04 Gate Lab | Edit a quote or launch one of the ten red-team attacks and watch the gate decide next to a fuzzy matcher; **Run all attacks** fires all ten on the selected record and keeps score against the same fuzzy baseline as the red-team report |
| 05 Method | A short technical paper: noisy-OR and product-vs-sum playgrounds, the v1.0.0 to v1.1.0 histogram that morphs between versions, every one of the 1,000-run sensitivity values, ablation, a preview-only what-if, and the highlighted configuration |
| 06 Data & audit | Source health, the pipeline with exact counts on every stage, a record-by-record verification run, gate rejections by reason code, privacy exclusions and the review log |

Verified facts are drawn with solid green lines, model output with dashed amber lines and a hatch, deterministic rules in teal, everywhere. Press **Ctrl K** (or **⌘K**) for the command palette (records, pages and actions), **Tour** for a seven-stop walkthrough that follows `docs/demo_script.md`, and **Reduce motion** to turn every animation into an instant change (the operating system's reduced-motion setting is respected too). On the Radar, `/` focuses search, `j` and `k` move between rows, `Space` expands the evidence preview, `x` selects a row, `Enter` opens it, `s` cycles its status and `?` lists every shortcut; in the dossier `j` and `k` move to the next or previous record. Old links such as `/?market=DE` redirect to `/radar?market=DE`.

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
