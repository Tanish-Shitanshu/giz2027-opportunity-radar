# Scoring configuration changelog

Released versions are pinned by SHA-256 in `LOCK.json`. A released file is never edited: any change to a weight,
list or constant is published as a new version file with a new entry here.

## 1.0.0 (2026-12-19)

- First release, implementing the frozen scoring specification: noisy-OR relevance over category, keyword and
  semantic witnesses (semantic capped at 0.40), weighted-product opportunity (exponents 0.35 / 0.20 / 0.30 / 0.15),
  confidence = coverage x agreement.
- CPV category rows mapped to codes verified against the EU Vocabularies CPV 2008 scheme. No formwork code exists,
  so the direct row has no codes.
- Penalties match in the title or on the main CPV code; "-only" exclusions apply only when the title has no
  construction-activity term.
- FX: ECB reference rates of 2026-12-18. Embedding model pinned to revision e8f8c211.
