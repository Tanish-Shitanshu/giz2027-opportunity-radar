# Methodology

## 1. Pipeline

1. **Fetch** from the official APIs, at most 2 requests per second per host, with exponential backoff on 429 and 5xx responses and an on-disk cache.
   - TED: German notices with CPV 45* published in the window, split into a keyword pool (formwork and in-situ concrete terms in the full text) and an unfiltered control sample per notice type.
   - World Bank: Indian civil-works notices, paged newest first. The 12-month window is enforced in code, because the API ignores its date parameters.
2. **Snapshot.** Each API record is rendered into a plain-text snapshot (structured fields plus the notice text) and hashed with SHA-256. Raw snapshots stay local.
3. **Redact.** Contact fields are dropped. Contact names, emails and phone numbers are removed by value and by pattern, losing bidders and bidder addresses are stripped, and honorific-plus-name patterns are removed (company names such as "Dr. X GmbH" are kept). World Bank awards whose winner carries no legal-entity marker are excluded before any text is stored.
4. **Extract** the fact quote and evidence spans deterministically (section 3).
5. **Gate** every candidate (section 4). Rejected candidates are kept with their reason codes.
6. **Derive** stage, demand type, access, segment and EUR value by rules.
7. **Score** relevance, opportunity and confidence with the versioned configuration.
8. **Select**: gate-passed candidates with relevance of at least 40, deduplicated by procedure (the later stage wins), ranked by opportunity, at most three per buyer. Each shortlisted record gets a live URL check (G10) and a full re-gate, until each market has 25.
9. **Export** JSON and CSV, and serve through the API and UI.

## 2. Normalisation

Applied identically to snapshots and quotes:
- Strip markup and decode HTML entities.
- Apply Unicode NFKC.
- Remove soft hyphens and zero-width characters.
- Unify quote, apostrophe and dash variants.
- Collapse whitespace runs to a single space, then trim.

Matching stays case-sensitive, with no stemming and no fuzzy matching. The red-team report shows why: a fuzzy matcher accepts most small edits, including altered numbers.

## 3. Evidence extraction

The snapshot is split into candidate units: one per line, then per sentence (with German and English abbreviation handling). Long sentences are split at list markers, then packed into clause-aligned chunks of at most 40 words. Every unit is therefore a contiguous substring of the normalised snapshot.

A unit is a quote candidate only if it passes the same length, edit-marker and personal-data rules as the gate. The fact quote is the candidate with the strongest keyword family. Ties are broken by preferring a sentence that occurs in only one notice of the corpus, so boilerplate cannot serve as proof, and then by earliest position.

Up to three evidence spans are chosen, one per matched keyword family. A fourth span naming the project type (segment) is added when neither the title nor the quote names it.

Matching rules: German terms are case-insensitive substrings (so they catch compounds such as Schalungsarbeiten), and English terms are whole words or phrases. Overlaps with exclusion words are ignored: Verschalung means cladding, not formwork, and a weigh bridge is not a bridge.

An optional LLM proposer can replace this step. Its proposals go through the same gate, and the pipeline runs fully without it.

## 4. The citation gate (G1 to G10)

| Check | Rule |
|---|---|
| G1 Source allowlist | HTTPS and a host listed for that source in `config/sources.yaml` |
| G2 Snapshot integrity | Recomputed SHA-256 of the shipped snapshot equals the recorded hash |
| G3 Quote present | The normalised quote is an exact substring of the normalised snapshot; the offsets are recorded, and a failure reports the first divergent character |
| G4 Quote length | 8 to 60 words |
| G5 Quote unedited | No ellipsis and no square brackets |
| G6 No personal data | No email, phone or honorific-name pattern, and no redaction token |
| G7 Date in window | The publication date lies in [as-of minus 365 days, as-of] and appears in the snapshot |
| G8 Field grounding | Every fact value appears in the snapshot. Numbers are compared as decimals; dates are accepted in the source's own formats |
| G9 Evidence binding | Every evidence span passes G3 to G6 and contains the term it claims to support |
| G10 URL reachable | The canonical URL was requested and the notice was confirmed through the official API. Offline, the recorded check is used, with a warning (not a failure) once it is older than 72 hours, so evaluators can verify at any later date |

A record ships only if all ten checks pass. The window in G7 is measured against the configured as-of date, never the system clock.

## 5. Scoring decisions not fixed by the specification

These choices are documented here and in the configuration comments. No frozen weight was changed to make them.

- **CPV mapping.** Each code takes its longest matching prefix, and the category witness takes the maximum over codes. CPV 2008 has no formwork code, so the 0.90 "direct" row maps to no codes. Scaffolding codes are deliberately not mapped to it: on TED they are used almost entirely for facade scaffolding.
- **Penalties.** Penalties match only in the title (a grounded fact) or on the main CPV code, again using the longest prefix. "-only" exclusions such as maintenance-only or consulting-only apply only when the title contains no construction-activity term (formwork, in-situ concrete or new-construction families). Structure nouns such as dam or bridge do not count, because titles often use them to name a location.
- **Witness presence.** A witness is present when its input exists. A notice with text but no keyword match has a present keyword witness that votes "not relevant". A 1–1 split gives an agreement of 0.5.
- **Stage precedence.** Award, then direct open tender, then open tender, then expired tender, then planning. A tender with no published deadline counts as open for 45 days after publication, then as expired. Age is measured from publication to the as-of date.
- **Demand type.** "Direct" requires a formwork term in verified text of a supplies or services contract. Everything else is indirect.
- **Access.** TED procedures published EU-wide with competition count as open. World Bank notices count as open only if the text says "international competitive", and as domestic if it says "national competitive" or the method is Request for Quotations. Otherwise access is unknown.
- **Buyer cap.** It uses the buyer name, or the World Bank project when an award names no buyer.

## 6. Validation

- **Red-team** (`radar redteam`). Ten deterministic mutation operators are applied to every shipped quote:
  - invented sentence
  - one-character change
  - altered number
  - swapped adjacent words
  - inserted negation
  - swapped place or entity
  - two-sentence splice
  - quote from another notice
  - ellipsis join
  - glossary translation

  An operator counts only where it applies, for example only for quotes that contain a digit. Mutations that happen to produce genuine source text are not counted as hallucinations. A fuzzy matcher (rapidfuzz partial ratio of at least 90) is reported as a baseline.
- **Sensitivity** (`radar sensitivity`). 1,000 Monte Carlo runs with seed 42. Every weight, exponent and constant is multiplied by U(0.8, 1.2) and capped at 1, and the exponents are renormalised. The ranking is recomputed on the deduplicated eligible pool. The report gives Kendall tau against the baseline, top-10 retention and selection overlap.
- **Ablation** (`radar ablation`). The pool is re-scored without the semantic witness, without size fit, and without timing.

- **Config comparison** (`radar compare`). Every gate-passed candidate is re-scored under two versions from identical facts and stored similarities. The report gives the spread of the semantic witness, relevance-threshold crossings, opportunity rank agreement, selection changes, rank shifts of the kept records, and the AI ablation under each version.

## 7. Configuration versions

- **v1.0.0** implemented the frozen specification. Its semantic mapping anchors (0.20 and 0.60) were set before any data existed.
- **v1.1.0** changes only those two anchors, to the 10th and 90th percentiles of cosine similarity over all candidates (0.3602 and 0.5908). The aim is for the AI witness to use its full 0 to 0.40 range instead of lifting almost every construction notice by a similar amount. Being a monotone rescaling, it changes how much the AI witness weighs, not which notices it prefers.
- The worked-example test still runs on v1.0.0. Both versions stay locked, and the v1.0.0 outputs are archived.

## 8. Reproducibility

- The configuration is pinned by hash and the embedding model by revision.
- The as-of date is fixed, and `scored_at` is fixed to it.
- Randomness is seeded.
- The semantic scores are stored, so rebuilding from the shipped snapshots reproduces every score byte for byte; a test asserts this.
