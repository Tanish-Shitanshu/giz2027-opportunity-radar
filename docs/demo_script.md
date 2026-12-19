# Demo script (10 minutes, fully offline)

**Before the call**
- Run `radar serve` and open http://127.0.0.1:8000 in Chrome, full screen at 1440×900 or larger.
- Go to Data & audit, click "Reset statuses for demo", and confirm.
- Set the reviewer name with "change" in the header.
- Turn Wi-Fi off once, to prove everything runs offline, then turn it back on if you want to show live re-verification.
- Keep `docs/slides.pdf` open in a second window.

| Time | Segment | What to do and say |
|---|---|---|
| 0:00-1:00 | The problem | Slide 1. "A formwork SME needs to know which projects will need formwork next. AI can read thousands of notices, but it also invents details. Here every fact is proven against the official notice, and every score is labelled as a model score." |
| 1:00-3:00 | The radar | Radar view. Point at the strip at the top: 25 German and 25 Indian records, as of 2026-12-19. Click **DE**, then **IN**: Germany is fresh awards (median opportunity 89.9); India is smaller, older World Bank works (median 52.1). Pick a segment, type "Brücke" or "bridge" in search (press `/`), and show the highlight. Mention that the filters live in the URL: press Back, then Forward. Tick **Show all candidates**: 4633 candidates, including the rejected ones, which shows the model discriminates rather than cherry-picks. Untick it. |
| 3:00-5:00 | Proof and receipt | Open the top German record, DE-TED-872708-2026 ("26E Baumeisterarbeiten"). Left panel, Source facts: every value ticked, and the quote highlighted inside the stored source text with offsets and the snapshot hash. Right panel, Model assessment (amber, dashed): R 95.2, O 94.2, C 1.0. Walk through the witnesses (category 0.6, keyword 0.8 from "Traggerüst", AI 0.4, capped) and the four factors with exponents. Point out the config version and hash. Click **Next** once, then press **Esc**. |
| 5:00-6:30 | Gate Lab | Gate Lab. Change one digit in the quote and watch G3 turn red. Note the fuzzy baseline: "a close-enough matcher would accept this." Click **Invented sentence**, then **Quote from another notice**: both rejected. Click "Reset to genuine quote": all green. Scroll down to the red-team table: 463 of 463 rejected, 0 false rejections, and a fuzzy matcher would accept 54.6%. |
| 6:30-7:30 | Workflow and export | Back on the Radar, set one record to **Reviewed** inline, click **Undo** in the toast, then set it again. Filter to IN and click **Export CSV** and **Export JSON**. Open the CSV: same rows, same order, config version in every row. |
| 7:30-9:00 | Method and audit | Method: the formulas, config v1.1.0 and its hash, and the sensitivity chart (tau 0.938; on average 8.82 of the top 10 kept). The ablation shows timing matters most and the AI witness least. Point to the **Config v1.0.0 vs v1.1.0** panel: v1.1.0 recalibrated only the AI mapping to the corpus percentiles; 48 of 50 records stayed selected, and the candidates that need AI to qualify fell from 107 to 57. Move the **timing** slider: ranks change, labelled "preview only, not saved". Data & audit (20 seconds): gate rejections by reason code on real notices, 1269 awards excluded for privacy, the audit log showing your status change, and **Run verification now** giving 50 of 50. |
| 9:00-10:00 | Value and close | Slide 6. "Fifty ranked, source-proven leads that a sales team can act on and an auditor can re-check offline in seconds. Next: more sources, a tuned model behind the same gate, and multi-user access." |

**Fallbacks**
- If the browser misbehaves: run `radar verify` in a terminal (50/50 offline), then show `reports/redteam.md` and the screenshots in `docs/screenshots/`.
- If live re-verification fails without network: say so, and show offline re-verification, which is the designed default.
- If a question comes up about the scores: open `config/scoring/v1.1.0.yaml` (and `CHANGELOG.md`) and the score receipt in the record view.

**Likely questions**
- *Why not fuzzy matching?* It accepted 54.6% of hallucinated quotes in the red-team, including 33 of 33 altered numbers.
- *Where is the AI?* The semantic witness (embedding similarity, capped at 0.40) and the proposer interface. The gate and the formula decide. The ablation shows that removing the AI witness keeps 80% of the selection.
- *Why so few direct tenders?* CPV 2008 has no formwork code, and buyers procure formwork inside shell and concrete works lots. The contractor who wins is the customer, so all 50 leads are indirect.
- *Why a v1.1.0?* The v1.0.0 AI mapping used guessed anchors (0.2 to 0.6). Most notices sit between 0.36 and 0.59, so the AI lifted nearly everything by a similar amount. v1.1.0 uses the observed 10th and 90th percentiles (0.3602 to 0.5908) and keeps the cap and every other weight. v1.0.0 is still locked and archived, and the comparison is in `reports/config_comparison.md`.
- *Personal data?* Contact fields are dropped, emails, phones and names are redacted, and 1269 awards to individuals are excluded entirely.
