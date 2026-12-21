# Global Business Opportunity Radar: Verifiable Fact-vs-AI Opportunity Radar (Construction/Formwork SME)

AI proposes, a deterministic gate verifies, a versioned formula decides.

GIZ AI Innovation Challenge 2027 · Challenge II · Tanish Shitanshu

**Live demo: [giz2027-opportunity-radar.onrender.com](https://giz2027-opportunity-radar.onrender.com)**. Every feature works there, including status changes, exports, re-verification and the Gate Lab arena; no login is needed. It runs on Render's free tier, so the first visit after a quiet spell can take about a minute while the instance wakes up.

![Overview: the radar scope with the 50 verified records, headline numbers and the two market cards](docs/screenshots/09_overview_hero_1440.png)
*Overview at 1440 px: every blip is one verified record; the headline numbers link to their proof.*

## Contents

1. [Results at a glance](#results-at-a-glance)
2. [Quick start](#quick-start)
3. [Deliverables map](#deliverables-map)
4. [Report and slides](#report-and-slides)
5. [App tour](#app-tour)
6. [How it works](#how-it-works)
7. [The citation gate](#the-citation-gate)
8. [Scoring](#scoring)
9. [Validation](#validation)
10. [Markets and data sources](#markets-and-data-sources)
11. [Repository structure](#repository-structure)
12. [Testing and reproducibility](#testing-and-reproducibility)
13. [Design decisions and limitations](#design-decisions-and-limitations)
14. [Licences and attribution](#licences-and-attribution)

## Results at a glance

| Measure | Result | Source |
|---|---|---|
| Shipped records verified | **50/50** offline and **50/50** live (25 Germany, 25 India) | `radar verify`, `radar verify --live` |
| Hallucinated quotes rejected | **463/463** (100.0%), across 10 mutation types | `reports/redteam.md` |
| Same quotes accepted by a fuzzy baseline | **54.6%** (253 of 463; rapidfuzz partial ratio ≥ 90) | `reports/redteam.md` |
| Genuine quotes wrongly rejected | **0 of 50** | `reports/redteam.md` |
| Ranking stability under ±20% weight noise | Kendall τ **0.938** (5th–95th percentile 0.891–0.968), 1,000 runs | `reports/sensitivity.md` |
| Tests | **195 passing**: 134 unit/API, 61 browser end-to-end | `reports/tests/` |
| Candidates through the gate | **4,633**, of which **4,602** passed and 31 were rejected | pipeline counts, Data & audit page |

## Quick start

Python 3.11 or newer (tested with 3.12). No API keys, no Node.js and no network access are needed: the dataset, the source snapshots and the built interface ship with the repository.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -e .
.venv/bin/radar serve
```

Open http://127.0.0.1:8000. On first launch the app asks for a reviewer name, which is written to the audit log. On Windows use `py -m venv .venv`, `.venv\Scripts\python -m pip install -e .` and `.venv\Scripts\radar serve`. `radar serve --port 8080` picks another port.

Verify the data yourself:

```bash
.venv/bin/radar verify          # re-runs G1-G10 on the 50 records against the shipped snapshots (offline)
.venv/bin/radar verify --live   # re-fetches every notice from the official APIs and re-checks each quote (network)
```

Offline verification never fails because time has passed: if the recorded live URL check is older than 72 hours it passes with a warning that suggests `--live`.

### Run with Docker

The `Dockerfile` builds the interface with Node, installs the package and serves the interface and the API from one FastAPI process on `$PORT`. It needs no secrets and loads no model at runtime: the AI similarities ship precomputed in `data/semantic_scores.json`.

```bash
docker build -t opportunity-radar .
docker run --rm -p 8000:8000 opportunity-radar      # then open http://127.0.0.1:8000
docker exec <container> radar verify                # 50/50 inside the container
```

The image starts with an empty review log. Its reviewer name defaults to "Visitor" (`VITE_DEFAULT_REVIEWER` build argument), so there is no first-visit dialog, and the name can be changed from the header. `render.yaml` deploys the same image as a free Render web service.

### Hosted demo

[giz2027-opportunity-radar.onrender.com](https://giz2027-opportunity-radar.onrender.com) is this image on Render (Blueprint from `render.yaml`, built from commit `2578627`). Checked on 22 Dec 2026 from outside, against the live URL:

- the full browser suite, `RADAR_E2E_BASE_URL=https://giz2027-opportunity-radar.onrender.com pytest -m e2e tests/e2e`: 61 of 61 passed;
- a strict click-through of every page (any console error, page error or HTTP error fails it): 0 errors. It covered the Overview (no dialog, KPIs 4,633 · 50/50 · 463/463 · 195); Radar filter, search, sort, status with Undo, and CSV and JSON export (50 rows each); dossier re-verify offline and live (both passed); Gate Lab with the one-character attack rejected at G3 and Run all attacks catching 10/10; the Method timing slider and reset; and Data & audit "Run verification now" (50 of 50).

Statuses and the audit log live only as long as the instance: a restart or redeploy starts them empty again, while the records, snapshots and scores never change.

## Deliverables map

| Assignment requirement | Where it lives |
|---|---|
| 50 opportunity records (25 per market) | `data/records_50.json`, `data/records_50.csv`; schema in `docs/schema.json`, fields in `docs/data_dictionary.md` |
| Working application | `radar serve` (FastAPI + React, fully offline); hosted demo at [giz2027-opportunity-radar.onrender.com](https://giz2027-opportunity-radar.onrender.com) |
| Status workflow and export | Status per record in the Dossier and in bulk on the Radar; CSV and JSON export of exactly the rows on screen; every change in the audit log (Data & audit) |
| Versioned, frozen scoring configuration | `config/scoring/` (`v1.0.0.yaml`, `v1.1.0.yaml`, `LOCK.json`, `CHANGELOG.md`) |
| Tests, including hallucination rejection | `tests/` (unit, API, dataset, privacy, browser) and `reports/redteam.md` |
| Technical report | [`docs/technical_report.pdf`](docs/technical_report.pdf) (4 pages, final version) |
| Slides | [`docs/slides.pdf`](docs/slides.pdf) (7 slides, final version) |
| Mathematical basis | [`docs/mathematical_basis.pdf`](docs/mathematical_basis.pdf) (3 pages: the methods behind relevance, opportunity and confidence) |
| Demo video | 10-minute demo video: [Google Drive link](https://drive.google.com/file/d/1qbJb75bUpKGLkke8LtFROjyyen_Xluei/view?usp=sharing) |
| GitHub repository | Public: [github.com/Tanish-Shitanshu/giz2027-opportunity-radar](https://github.com/Tanish-Shitanshu/giz2027-opportunity-radar) |

## Report and slides

The technical report and the deck are the final hand-made versions; `radar docs` and `radar package` never rebuild or overwrite them.

- **[Technical report](docs/technical_report.pdf)**, 4 pages: executive summary and key results, context and the brief, markets and data, architecture, the citation gate, scoring, validation, limitations and assumptions.
- **[Slides](docs/slides.pdf)**, 7 slides: title; the problem (in formwork the order goes to whoever hears about a contract first); markets and data; system architecture; scoring, with the top lead's working; proof (463 fake quotes, every one caught); and the outcome, a radar a sales team can pilot today.

| Slide 1: title | Slide 4: architecture |
|---|---|
| ![Slide 1: title slide with the radar scope](docs/screenshots/deck_01_title.png) | ![Slide 4: AI proposes, a deterministic gate verifies, a versioned formula decides](docs/screenshots/deck_04_architecture.png) |
| *Title: the radar, the author and the headline result.* | *Architecture: sources, ingestion, AI proposer, gate G1-G10, formula, delivery.* |

<img src="docs/screenshots/report_p1.png" alt="Technical report, page 1: executive summary, key results and the brief" width="480">

*Report page 1: executive summary, key results and how each GIZ requirement was delivered.*

## App tour

The interface has two themes, **Console** (dark, default) and **Drawing** (paper, for bright projectors), toggled with the sun/moon button. Across the app, verified facts are drawn in solid green, model output in dashed amber with a hatch, and deterministic rules in teal. Useful controls:

- **Ctrl K / ⌘K**: command palette (records, pages, actions).
- **Tour**: a seven-stop walkthrough that follows the 10-minute demo video, submitted with the package.
- **P**: Present mode (larger type; arrow keys step through the tour).
- **Reduce motion**: every animation becomes an instant change (the operating-system setting is respected too).

### Overview

![Overview, first screen: radar scope, scan log and pitch](docs/screenshots/00_overview_1440.png)
*The radar scope plots all 50 records by segment and opportunity; the scan log adds a line each time the sweep crosses a real record.*

![Overview, full page: scope, headline numbers, the globe and both market cards, the gate replay and the pipeline](docs/screenshots/09_overview_full_1440.png)
*The full Overview page, including the dot-matrix globe beside the market cards.*

Scrolling down shows the headline numbers, the dot-matrix globe with German state markers and the India pulse, one card per market (median opportunity, encoded beeswarm, stage mix, top three records), and a step-by-step replay of how the top record earned its place. Try: click a G-cell in "The gate verifies it" to open its check card.

### Radar

![Radar: filters, market pulse and the sortable grid of the 50 records](docs/screenshots/01_radar_1440.png)
*The working list: filters with live counts, a market pulse on one 0–100 axis, and a sortable grid with expandable evidence rows.*

![Radar with all candidates in scope](docs/screenshots/07_all_candidates_1440.png)
*"Show all candidates" widens the table from the 50 selected records to the full candidate pool.*

Try: `/` to search, `j`/`k` to move, `Space` to preview evidence, `x` to select rows for a bulk status change, then export the view as CSV or JSON.

### Dossier

![Dossier of DE-TED-872708-2026: gate strip, source facts and the model assessment](docs/screenshots/02_record_1440.png)
*One record: the ten gate checks, the verified facts beside the model assessment, and the source text with the quote marked at its offsets.*

![Dossier of an Indian record](docs/screenshots/03_record_in_1440.png)
*An Indian record (IN-WB-OP00484378): World Bank notices carry no CPV codes, so the category witness is absent and confidence is medium (0.67).*

![G3 check card open on the Dossier](docs/screenshots/12_check_card_1440.png)
*Clicking G3 opens its check card: what it asks, the quote highlighted in the source at characters 679–859, and why the check exists. ←/→ step through G1–G10, Esc closes.*

Try: **Re-verify offline** or **Re-verify live** to rerun the gate on this record, and **Copy citation** for a source-dated citation.

### Gate Lab and Arena

![Gate Lab: edit a quote and watch the gate decide next to a fuzzy matcher](docs/screenshots/04_gatelab_1440.png)
*Edit the quote or launch a preset attack; the real gate endpoint re-checks it 150 ms after you stop typing, next to the fuzzy-matching baseline.*

![Arena: all ten attacks on one record](docs/screenshots/10_arena_1440.png)
*Run all attacks: on the top record the gate catches 10 of 10, while close-enough matching would have let 6 through.*

### Method

![Method: formulas and interactive playgrounds](docs/screenshots/05_method_1440.png)
*A short technical paper with live playgrounds for the noisy-OR and the weighted product, sensitivity and ablation results.*

![Method: v1.0.0 vs v1.1.0](docs/screenshots/11_method_versioning_1440.png)
*The versioning chapter: the semantic-witness histogram morphs between v1.0.0 and v1.1.0 on the same candidates.*

### Data & audit

![Data & audit: sources, pipeline counts, rejections, privacy and the review log](docs/screenshots/06_audit_1440.png)
*Source health, the pipeline with exact counts per stage, a record-by-record verification run, gate rejections by reason code, privacy exclusions and the audit log.*

### 404

![404 page](docs/screenshots/08_404_1440.png)
*Unknown routes get a page with a way back, not a blank screen.*

## How it works

```mermaid
flowchart LR
  A["Fetch<br/>TED API v3 + World Bank API<br/>5,906 notices (DE 4,132 · IN 1,774)"] --> B["Privacy filter<br/>-1,273 awards to individuals"]
  B --> C["Snapshot + SHA-256<br/>4,633 candidates"]
  C --> D["Normalise / redact"]
  D --> E["Extract<br/>facts, quote, evidence spans"]
  E --> F{"Gate G1-G10"}
  F -- "31 rejected" --> X["Rejected with reason code"]
  F -- "4,602 passed" --> G["Derive rules<br/>stage, demand type, access, EUR value"]
  G --> H["Score<br/>R, O, C under config v1.1.0"]
  H --> I["Select<br/>eligible pool 1,945"]
  I --> J["App + exports<br/>50 records (25 DE · 25 IN)"]
```

Between scoring and selection, 2,657 candidates drop out (1,523 with relevance below 40, 1,134 superseded by a later notice), leaving an eligible pool of 1,945. Of those, 1,870 rank below the top 25 of their market and 25 are removed by the per-buyer cap.

Every record has three layers, kept apart in the data and in the interface:

| Layer | What it holds | What is stored as proof |
|---|---|---|
| **Facts** (green) | Publication date, notice type, title, buyer, winners, value, CPV codes, region, reference, the fact quote and evidence spans | Source URL, notice id, licence, the redacted snapshot with its SHA-256, character offsets of every quote and span, the dated URL check |
| **Derived** (teal) | Stage, demand type, procurement access, segment, value in EUR, age in days | The rule text behind each value (for example `award: notice type can-standard`) and the ECB rate used |
| **Assessment** (amber) | Relevance R, opportunity O, confidence C | Every witness, factor and exponent, the config version and its SHA-256, the embedding model id and revision |

## The citation gate

A record ships only if all ten checks pass. The gate is plain code: no model, no threshold to tune.

| Check | In plain words |
|---|---|
| G1 Source allowlist | The URL is HTTPS and on a host allowed for that source (`config/sources.yaml`) |
| G2 Snapshot integrity | The stored snapshot still hashes to the SHA-256 recorded at capture |
| G3 Quote present | The quote is an exact substring of the snapshot after normalisation; its offsets are recorded |
| G4 Quote length | 8 to 60 words |
| G5 Quote unedited | No ellipsis and no square brackets |
| G6 No personal data | No e-mail, phone or honorific-plus-name pattern, and no redaction token |
| G7 Date in window | The publication date is within 365 days before the as-of date and is written in the source |
| G8 Field grounding | Every fact value appears in the snapshot (numbers compared as decimals, dates in the source's own formats) |
| G9 Evidence binding | Every evidence span passes G3–G6 and contains the keyword it claims to support |
| G10 URL reachable | The canonical URL was requested and the notice confirmed through the official API |

**Normalisation** (applied identically to quote and snapshot, so nothing can be "matched loosely"): HTML tags removed and entities decoded, Unicode NFKC, invisible characters removed, typographic quotes and dashes mapped to their ASCII forms, runs of whitespace collapsed to one space. Case, digits, letters and punctuation are compared exactly.

**Why exact matters.** One changed letter in the record DE-TED-872708-2026:

> Genuine: …Bauteile aus WU-**Beton**, Bemessungen für Traggerüste…
> Mutated: …Bauteile aus WU-**Eeton**, Bemessungen für Traggerüste…

A fuzzy matcher scores the mutated quote **99.4** and accepts it. The gate rejects it at **G3**, because the text is not in the source.

## Scoring

All weights live in the versioned configuration; nothing is hand-tuned per record.

**Relevance** (does this project need formwork?): a noisy-OR over three witnesses, minus a penalty for title or CPV terms such as consulting or maintenance-only.

$$R = 100\,\bigl[1-(1-w_{cat})(1-w_{kw})(1-w_{sem})\bigr]\,(1-p)$$

$$w_{sem} = 0.40\cdot \mathrm{clip}\!\left(\frac{s-s_{low}}{s_{high}-s_{low}},\,0,\,1\right)$$

The category witness comes from the CPV codes, the keyword witness from gate-verified evidence spans, and the semantic (AI) witness from the cosine similarity $s$ between the notice and six formwork prototypes. The AI witness is **capped at 0.40**, so it can support the facts but can never carry a record on its own.

**Opportunity** (is it worth acting on now?): a weighted geometric product, so one weak factor cannot be hidden by a strong one.

$$O = 100\cdot \left(\tfrac{R}{100}\right)^{0.35} \cdot f_{size}^{\,0.20} \cdot f_{timing}^{\,0.30} \cdot f_{action}^{\,0.15}$$

with each factor floored at 0.01. Size fit is 1.0 between EUR 1 million and 50 million; timing is the stage weight times $0.5^{\,age/half\text{-}life}$; actionability combines who can be contacted with how open the procedure is.

**Confidence** (how much input backs the score?):

$$C = \text{coverage} \times \text{agreement}$$

Coverage is the weighted share of inputs present (category 0.15, keyword 0.25, semantic 0.15, value 0.15, stage date 0.20, contact 0.10). Agreement is the share of present witnesses that side with the majority vote (a witness votes "relevant" at 0.25 or above).

### Worked example: DE-TED-872708-2026 (26E Baumeisterarbeiten, Bayreuth)

| Step | Input | Value |
|---|---|---|
| Category witness | CPV 45223220 → concrete shell row | 0.60 |
| Keyword witness | Evidence span 1, "Traggerüst" (formwork family) | 0.80 |
| Semantic witness | Cosine 0.6061; (0.6061 − 0.3602) / (0.5908 − 0.3602) = 1.066, clipped to 1.0; × cap 0.40 | 0.40 |
| Noisy-OR | 1 − (0.40 × 0.20 × 0.60) = 1 − 0.048 | 0.952 |
| Penalty | none | 0 |
| **Relevance R** | 100 × 0.952 × (1 − 0) | **95.2** |
| Size fit | EUR 1,609,783.51 awarded, inside EUR 1 M–50 M | 1.000 |
| Timing | Award stage: 0.90 × 0.5^(3 days / 60) | 0.8693 |
| Actionability | Winner named (1.00) × open EU procedure (1.00) | 1.000 |
| **Opportunity O** | 100 × 0.952^0.35 × 1.0^0.20 × 0.8693^0.30 × 1.0^0.15 = 100 × 0.9829 × 0.9589 | **94.2** |
| Coverage | All six inputs present | 1.00 |
| Agreement | 0.60, 0.80 and 0.40 all vote "relevant" | 1.00 |
| **Confidence C** | 1.00 × 1.00 | **1.00** (high) |

### v1.0.0 → v1.1.0

v1.1.0 changes only the semantic witness anchors, from fixed guesses (`s_low` 0.20, `s_high` 0.60) to the 10th and 90th percentiles of the observed similarities over all 4,633 candidates (0.3602 and 0.5908). In v1.0.0 the AI witness was squeezed into the top of its range and lifted almost every construction notice by a similar amount; now it spans 0 to 0.40. The cap, model and every other constant are unchanged, and v1.0.0 stays released and archived (`reports/config_comparison.md`).

`config/scoring/LOCK.json` pins both files:

| Version | SHA-256 |
|---|---|
| 1.0.0 | `9d8f9aaf62b083f4cf13806e3af824b8440c98eacd7babf17191960265337280` |
| 1.1.0 (active) | `154ed14be5af442400ef94af5a436bad0039f20b671869649757fb4ccb444448` |

## Validation

### Red-team: hallucinated citations

Ten deterministic mutation operators are applied to every shipped quote (`radar redteam`). An operator only runs where it makes sense; for example, number alteration needs a digit in the quote.

| Operator | Applicable | Rejected by gate | Accepted by fuzzy baseline | Caught by |
|---|---:|---:|---:|---|
| Invented sentence | 50 | 50 | 0 | G3 |
| One-character change | 50 | 50 | 50 | G3 |
| Altered number | 33 | 33 | 33 | G3 |
| Swapped words | 50 | 50 | 48 | G3 |
| Inserted negation | 50 | 50 | 50 | G3 (G4 once) |
| Swapped place or entity | 50 | 50 | 45 | G3 |
| Two-sentence splice | 43 | 43 | 6 | G3 |
| Quote from another notice | 50 | 50 | 0 | G3 |
| Ellipsis join | 44 | 44 | 5 | G3, G5 |
| Translated quote | 43 | 43 | 16 | G3 (G4 once) |
| **Total** | **463** | **463** | **253 (54.6%)** | |

The small, realistic hallucinations (one letter, one number, a negation) are exactly the ones a similarity threshold lets through; the exact gate rejects all of them and none of the 50 genuine quotes.

### Sensitivity

1,000 Monte Carlo runs (seed 42) multiply every weight, exponent and constant by a factor drawn from U(0.8, 1.2). Mean Kendall τ against the baseline ranking is **0.938** (DE 0.942, IN 0.934), and on average 8.82 of each market's top 10 stay in the top 10. The ranking reflects the structure of the formula, not a lucky choice of weights.

### Ablation

Each variant switches one component off and re-scores the 1,945 eligible candidates (`reports/ablation.md`).

| Variant | Kendall τ | Selected 25 still in top 25 |
|---|---:|---:|
| No AI semantic witness | 0.935 | 80% |
| No size fit | 0.856 | 66% |
| No timing | 0.294 | 24% |

The AI witness is a measured, minor contributor: removing it keeps 80% of the selection. Timing is the dominant factor, which matches the brief's focus on near-term demand.

## Markets and data sources

**Germany (home market).** It is the SME's own legal and language environment, and notices above the EU threshold are fully open through TED. Destatis reports EUR 113.0 billion of order intake in the German main construction trade in 2025, with civil-engineering orders at a record (sources in the technical report).

**India (growth market).** A GIZ programme country with a large public capital-expenditure programme, where engineered and aluminium formwork is replacing timber. Works financed by the World Bank use procedures open to foreign firms and are published under an open licence.

| Source | Market | Access | Licence |
|---|---|---|---|
| TED Search API v3 (`api.ted.europa.eu/v3/notices/search`) | DE | Anonymous, no key | European Commission reuse notice (Commission Decision 2011/833/EU) |
| World Bank procurement notices API (`search.worldbank.org/api/v2/procnotices`) | IN | Anonymous, civil works | CC BY 4.0 (World Bank Terms of Use for Datasets) |

- **CPPP (eprocure.gov.in) is excluded**: its reuse terms are unclear and its listings are captcha-protected.
- **There is no formwork CPV code.** CPV 2008 has no formwork, shuttering or falsework code (checked against EU Vocabularies). Formwork is bought inside shell and concrete works, so demand is mostly **indirect**: the winning contractor is the formwork customer, and an award notice names them.
- **Privacy.** 1,273 notices were excluded before the gate (1,269 awards won by individuals, 4 with no parsable winner); only their ids are kept. Contact fields are dropped, and e-mails, phone numbers and named contact persons are redacted before anything is stored.

Endpoints, fields and licence wording are documented in `docs/sources.md`.

## Repository structure

```text
src/opportunity_radar/    Python package: sources, snapshot, normalise, redact, extract, gate, scoring, select, API, CLI
web/                      React + TypeScript interface (source in web/src, built app in web/dist)
config/
  scoring/                v1.0.0.yaml, v1.1.0.yaml, LOCK.json, CHANGELOG.md
  sources.yaml            allowlisted hosts, rate limits, licences, attribution
data/
  records_50.json/.csv    the deliverable
  candidates.jsonl        every candidate with gate result, scores and selection reason
  snapshots/              redacted, hashed source text behind every quote
  semantic_scores.json    precomputed AI similarities with model id and revision
reports/                  red-team, sensitivity, ablation, config comparison, test reports
docs/                     technical report, slides, mathematical basis, methodology, sources, screenshots
tests/                    unit, API, dataset, privacy and browser tests (real and labelled synthetic fixtures)
```

## Testing and reproducibility

```bash
.venv/bin/python -m pip install -e ".[dev]"
make test        # 134 unit, scoring, config, privacy, dataset and API tests (offline)

.venv/bin/python -m pip install -e ".[e2e]"
.venv/bin/playwright install chromium
make e2e         # 61 browser tests on every page and control
```

The browser suite's accessibility checks run axe-core from `web/node_modules` (`make web`) and are skipped when that folder is absent. Reports go to `reports/tests/`.

Everything that could drift is pinned:

- **As-of date** 2026-12-19 in the config; the 12-month window and ages are measured against it, never the system clock.
- **Seeds**: sensitivity runs use seed 42; red-team mutations are deterministic.
- **Config hashes** in `config/scoring/LOCK.json`; an edited released config is refused (covered by the tests).
- **Embedding model** `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` at revision `e8f8c211226b894fcb81acc59f3b34ba3efd5f42`; its similarities ship in `data/semantic_scores.json`, so scoring is reproducible without downloading it (`pip install -e ".[embed]"` to recompute).
- **FX**: ECB reference rates of 2026-12-18.

Rebuilding the dataset from scratch (`radar ingest`, then `radar build`) needs network access; `radar docs` reports the page counts of the final report and slides, which it never overwrites.

## Design decisions and limitations

**Why not reinforcement learning?** There is no reward signal: no history of won and lost bids to learn from. A transparent formula that a sales lead can read and argue with is the honest choice for a pilot.

**Why not an LLM scorer?** Its score cannot be reproduced or audited, and it can state facts the source does not contain. Here the model only proposes signals; the gate verifies facts and the formula decides.

**Why not fuzzy matching?** The red-team shows it: a 90% similarity threshold accepts 54.6% of hallucinated quotes, including every one-letter change and every inserted negation.

**No login and no deployment, by design.** This is a single-user local pilot on public data. The reviewer name goes into the audit log; a team rollout would need SSO, roles and a scheduled ingest.

**Limitations**

- Public tenders only: private projects are not visible.
- German notices below the EU threshold (published nationally) are not yet included.
- The AI witness is weak: a general-purpose embedding model separates notices only moderately. It is capped, measured (ablation) and recalibrated, not trusted.
- Single-user pilot without a scheduled refresh.

## Licences and attribution

**Data**

- Source: Tenders Electronic Daily (TED), Publications Office of the European Union. Reused under the European Commission reuse notice (Commission Decision 2011/833/EU).
- The World Bank: Procurement Notices API. Licensed under CC BY 4.0 (World Bank Terms of Use for Datasets).

**Model**: `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` (Apache-2.0).

**Main libraries** (licences from the installed package metadata)

| Python | Licence | Web | Licence |
|---|---|---|---|
| FastAPI, Pydantic, Typer, PyYAML, RapidFuzz | MIT | React, React Router, Radix UI, cmdk, Motion, KaTeX, TanStack Table | MIT |
| Uvicorn, HTTPX | BSD-3-Clause | d3-scale, d3-shape, d3-array, lucide-react | ISC |
| NumPy, SciPy | BSD | IBM Plex fonts (Fontsource) | OFL-1.1 |

Globe: cobe (MIT).
