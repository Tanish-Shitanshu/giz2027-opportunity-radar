# Scoring config v1.0.0 vs v1.1.0

Same facts, same 4602 gate-passed candidates, same stored semantic similarities; only the configuration differs.

## What changed

| Key | v1.0.0 | v1.1.0 |
|---|---:|---:|
| `relevance.witness_semantic.s_high` | 0.6 | 0.5908 |
| `relevance.witness_semantic.s_low` | 0.2 | 0.3602 |
| `version` | 1.0.0 | 1.1.0 |

## Semantic (AI) witness across candidates

| | v1.0.0 | v1.1.0 |
|---|---:|---:|
| Median | 0.275 | 0.198 |
| 10th to 90th percentile | 0.16 to 0.391 | 0.0 to 0.4 |
| Interquartile range | 0.121 | 0.21 |
| Share at 95 % of the cap or more | 12.4% | 12.6% |
| Share at 5 % of the cap or less | 0.4% | 12.7% |

The recalibration is a monotone rescaling: the rank agreement of the witness between versions is 0.9993 (it differs from 1 only through clipping), so the model prefers the same notices. What changes is how much the AI signal moves relevance relative to the rule-based witnesses.

## Effect on scores and selection

- Relevance changed by -1.57 points on average (median -1.0); 60 candidates fell below relevance 40 and 1 rose above it.
- Kendall tau of opportunity between versions: DE 0.9787, IN 0.9582.
- DE: 25 of 25 records kept, 0 entered, 0 left.
- IN: 23 of 25 records kept, 2 entered, 2 left.
  - entered at rank 11: IN-WB-OP00469451 (Dam Rehabilitation and Basic Facilities Civil Works-Package -1 of Perc)
  - entered at rank 25: IN-WB-OP00485911 (ACTIVITY 143 (JAWALI))
  - left (was rank 14): IN-WB-OP00479206 (Rehabilitation of Approach Road and Improvement of Basic Facilities at)
  - left (was rank 24): IN-WB-OP00463649 (comprehensive Restoration and Conservation of Pallikaranai Marshland b)
- Rank within market of the 48 kept records: mean absolute shift 1.08, 21 unchanged.
  - IN-WB-OP00468665 (Package 8 - Construction of additional 5 classrooms in 2 sec): rank 9 to 14
  - DE-TED-883086-2026 (Umleiter Lübeck-Büchen - Bahnsteigverlängerung Bahnhof Mölln): rank 3 to 7
  - DE-TED-859074-2026 (HWSM Schwarze Pockau in Pockau - Los 5, Los 7.1 u. Lückensch): rank 21 to 25
  - IN-WB-OP00463279 (Package 34- Construction of additional 5 Nos. of classrooms ): rank 17 to 20
  - DE-TED-868113-2026 (Ertüchtigung / Erweiterung Kläranlage, Bauliche Anlagen): rank 6 to 3
  - IN-WB-OP00487586 (Construction of Fire Fighting Tank for RRF): rank 11 to 13

## AI ablation under each version (relevance without the semantic witness)

| | v1.0.0 | v1.1.0 |
|---|---:|---:|
| Kendall tau vs full model | 0.9383 | 0.9353 |
| Top-10 overlap | 9.0 | 9.0 |
| Selected 25 still in top 25 | 80% | 80% |
| Mean rank shift of the 50 | 3.92 | 5.18 |
| Pool candidates falling below relevance 40 | 107 | 57 |
