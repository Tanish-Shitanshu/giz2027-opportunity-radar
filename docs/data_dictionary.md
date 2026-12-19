# Data dictionary

Each record in `data/records_50.json` (and each line of `data/candidates.jsonl`) has the structure below. The machine-readable schema is `docs/schema.json`. The CSV export is a flattened view of the same fields.

## Top level

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Record id: market, source and notice id, for example `DE-TED-872708-2026` or `IN-WB-OP00484378` |
| `market` | `DE` or `IN` | Pilot market |
| `source` | object | Where the record comes from and how it was checked |
| `facts` | object | Values that appear in the source notice. Every one is verified by the citation gate |
| `derived` | object | Deterministic rule outputs computed from the facts (no model) |
| `gate` | object | Result of the ten citation-gate checks |
| `assessment` | object | Scores computed by the formula, including the capped AI witness |
| `workflow` | object | Review status and history (in exports, the current status from the app database) |
| `selection` | object | Candidates only: whether and why the notice was or was not selected |

## `source`

| Field | Meaning |
|---|---|
| `name` | `TED` or `WB` |
| `notice_id` | Notice id at the source (TED publication number, World Bank notice id) |
| `url` | Canonical human-readable notice page |
| `licence`, `licence_url`, `attribution` | Reuse terms and the required attribution |
| `retrieved_at` | When the notice was fetched from the API (UTC) |
| `url_check` | Last live check: HTTP `status` of the canonical URL, `checked_at`, `content_confirmed` (the notice was returned by the official API), `note` |
| `snapshot_sha256_raw` | SHA-256 of the source text before redaction (the raw text is kept locally and not shipped) |
| `snapshot_sha256_redacted` | SHA-256 of the shipped, redacted snapshot. Check G2 recomputes it |
| `snapshot_path` | Path of the shipped snapshot, for example `data/snapshots/<id>.txt` |

## `facts` (source-grounded)

| Field | Meaning |
|---|---|
| `publication_date` | Publication date (ISO). Must lie in the 12-month window (G7) |
| `notice_type` | Source notice type, for example `can-standard` (contract award notice), `cn-standard` (contract notice), `Contract Award`, `Invitation for Bids` |
| `title_original` | Title in the original language (TED procedure title; World Bank bid description) |
| `title_en` | English title only if the source itself provides one (TED multilingual notice title), with its provenance. No machine translation |
| `buyer` | Contracting authority, if published (World Bank awards often do not name one) |
| `winners` | Named winning companies (awards only). Awards to individuals are excluded from the dataset |
| `location` | `country` and NUTS `region` (TED) |
| `value` | `amount`, `currency` and `basis` (awarded, estimated, signed contract price, evaluated bid price) as published |
| `deadline` | Tender submission deadline, if published |
| `cpv_codes` | CPV 2008 codes (TED) |
| `procurement_method` | Procedure type as published |
| `reference` | Procedure identifier or bid reference number |
| `project`, `contract_nature`, `procurement_group` | Further source fields (World Bank project; TED contract nature; World Bank procurement group) |
| `fact_quote` | `text` of the verbatim quote, `lang`, and `char_start`/`char_end` offsets in the normalised snapshot |
| `evidence_spans` | Up to four verified spans, each with `supports` (`keyword:<family>:<term>` or `segment:<label>:<term>`) and offsets |
| `related_notices` | Other notices of the same procedure (for example the contract notice behind an award) |

## `derived` (deterministic rules)

| Field | Meaning |
|---|---|
| `stage` | `award`, `tender_open`, `tender_expired`, `direct_open` or `planning` |
| `demand_type` | `direct` (formwork supply or hire) or `indirect` (works whose contractor needs formwork) |
| `procurement_access` | `open` (EU-wide or international competition), `domestic` or `unknown` |
| `segment` | `label` from the segment taxonomy and `derived_from` (CPV code or verified span) |
| `value_eur`, `fx_rate` | Value converted with the ECB reference rate fixed in the config |
| `age_days` | Days between publication and the as-of date |
| `deadline_passed` | Whether the deadline lies before the as-of date |
| `rules` | One plain sentence per rule explaining the outcome |

## `gate`

| Field | Meaning |
|---|---|
| `passed` | True only if every check passed |
| `mode` | `ingest`, `offline` or `live` |
| `checks` | List of `{code, passed, detail, warning, skipped}` for G1 to G10 |

## `assessment` (model output)

| Field | Meaning |
|---|---|
| `relevance` | R, 0 to 100: does the project need formwork? |
| `opportunity` | O, 0 to 100: is it worth chasing now? |
| `confidence`, `confidence_band` | C, 0 to 1, and its band (high at 0.75 or above, medium at 0.50 or above, low below) |
| `breakdown` | Score receipt: witness values and their basis, semantic similarity, penalty and its basis, the four factors with exponents, inputs present, coverage and agreement |
| `config_version`, `config_sha256` | Scoring configuration that produced the scores |
| `models.embedding` | Embedding model id and pinned revision used for the semantic witness |
| `scored_at` | Fixed to the as-of date, so rebuilds are byte-identical |
