# Demo script (10 minutes, fully offline)

**Before the call**
- Run `radar serve` and open http://127.0.0.1:8000 in Chrome, full screen at 1440×900 or larger.
- Go to Data & audit, click "Reset statuses for demo", and confirm.
- Set the reviewer name with "change" in the header.
- Turn Wi-Fi off once, to prove everything runs offline, then turn it back on if you want to show live re-verification.
- Keep `docs/slides.pdf` open in a second window.
- On a slow projector, press **Reduce motion** in the header: every animation becomes an instant state change and the radar sweep freezes.
- The **Tour** button in the header walks the same seven stops as this script (arrow keys to move, Esc to leave). Use it to rehearse, or as a fallback if you lose your place.

| Time | Segment | What to do and say |
|---|---|---|
| 0:00-1:00 | The problem | Slide 1. "A formwork SME needs to know which projects will need formwork next. AI can read thousands of notices, but it also invents details. Here every fact is proven against the official notice, and every score is labelled as a model score." |
| 1:00-2:00 | Overview | The app opens on the Overview. The radar scope: every blip is one of the 50 verified records, Germany on the left, India on the right, nearer the centre means a higher opportunity score. Hover a blip for its scores, then point at the headline strip (463 of 463 fake quotes rejected, sensitivity tau 0.938) and scroll once: "How a lead earns its place" plays the proposer, the ten gate checks and the formula on the top record. The funnel shows 4633 candidates through the gate and 1269 awards excluded for privacy. |
| 2:00-3:30 | The radar | Click **Open the radar**. 25 German and 25 Indian records, as of 2026-12-19. Click **DE**, then **IN**: Germany is fresh awards (median opportunity 89.9); India is smaller, older World Bank works (median 52.1). Click the **Relevance** header: the rows slide to their new places. Type "Brücke" or "bridge" in search (press `/`) and show the highlight; hover a row to preview its verified quote. Filters live in the URL: press Back, then Forward. Switch to **Scope** to see the filter on the radar, then back to **Table**. |
| 3:30-5:00 | Proof and receipt | Open the top German record, DE-TED-872708-2026 ("26E Baumeisterarbeiten"). The inspection strip replays G1 to G10 and stamps it verified; click G3 to see what it compared. Left, Source facts (solid green): every value ticked, the quote highlighted inside the stored source text with offsets and the snapshot hash. Right, Assessment (amber, dashed): hover the keyword witness ("Traggerüst") and its evidence span lights up on the left. The chance that every witness is wrong shrinks with each witness (category 0.6, keyword 0.8, AI 0.4, capped) to R 95.2; the four factors fill the gauge to O 94.2; C 1.0. Point out the timing curve, the config version and hash. Press **Esc**. |
| 5:00-6:30 | Gate Lab | From the Overview, click **Watch the gate work**: the one-character attack types itself into the quote (WU-Beton becomes WU-Eeton). The character diff boxes the single changed letter, G3 turns red, and the meters show the contrast: the fuzzy matcher would accept, the gate rejects. Click **Invented sentence**, then **Quote from another notice**: both rejected. Click "Reset to genuine quote": all ten green. Scroll to the red-team results: 463 of 463 rejected, 0 false rejections, and a fuzzy matcher would accept 54.6%. |
| 6:30-7:30 | Workflow and export | Back on the Radar, set one record to **Reviewed** inline, click **Undo** in the toast, then set it again. Filter to IN and click **Export CSV** and **Export JSON**. Open the CSV: same rows, same order, config version in every row. |
| 7:30-9:00 | Method and audit | Method: the formulas with config v1.1.0 and its hash. Drag a witness in the noisy-OR playground and tick "Compare with a naive sum" to show why relevance cannot pass 100. Point to the **Config v1.0.0 vs v1.1.0** panel: the AI-witness histogram spreads out, and the slope chart shows which ranks moved; 48 of 50 records stayed selected, and the candidates that need AI to qualify fell from 107 to 57. Sensitivity: tau 0.938, on average 8.82 of the top 10 kept. The ablation shows timing matters most and the AI witness least. Move the **timing** slider: the 50 records re-rank live, labelled "preview only, not saved"; click **Reset to v1.1.0**. Data & audit (20 seconds): **Run verification now** fills the 50-cell grid to 50 of 50, gate rejections by reason code on real notices, 1269 awards excluded for privacy, and the audit log showing your status change. |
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
