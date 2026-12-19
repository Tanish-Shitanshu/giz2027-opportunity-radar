# Scoring configuration changelog

Released versions are pinned by SHA-256 in `LOCK.json`. A released file is never edited: any change to a weight,
list or constant is published as a new version file with a new entry here.

## 1.1.0 (2026-12-19)

- Recalibrated the semantic witness mapping from the observed corpus instead of fixed guesses: `s_low` 0.20 -> 0.3602
  and `s_high` 0.60 -> 0.5908, the 10th and 90th percentiles of cosine similarity over all 4,633 candidates in
  `data/semantic_scores.json`.
- Why: in v1.0.0, 80 % of candidates had a similarity between 0.36 and 0.59, so the witness was compressed into the
  upper part of its range (0.16 to 0.39 of the 0.40 cap, median 0.27) and the bottom of the scale was almost unused.
  The AI signal therefore lifted almost every construction notice by a similar amount and separated them poorly.
  With percentile anchors, the witness spans the full 0 to 0.40 range across the corpus.
- Unchanged: the 0.40 cap, the embedding model and revision, the prototype texts, and every other weight, list and
  constant. v1.0.0 stays released and locked; its results are archived in `data/archive/v1.0.0/` and
  `reports/archive/v1.0.0/`, and the comparison is in `reports/config_comparison.md`.

## 1.0.0 (2026-12-19)

- First release, implementing the frozen scoring specification: noisy-OR relevance over category, keyword and
  semantic witnesses (semantic capped at 0.40), weighted-product opportunity (exponents 0.35 / 0.20 / 0.30 / 0.15),
  confidence = coverage x agreement.
- CPV category rows mapped to codes verified against the EU Vocabularies CPV 2008 scheme. No formwork code exists,
  so the direct row has no codes.
- Penalties match in the title or on the main CPV code; "-only" exclusions apply only when the title has no
  construction-activity term.
- FX: ECB reference rates of 2026-12-18. Embedding model pinned to revision e8f8c211.
