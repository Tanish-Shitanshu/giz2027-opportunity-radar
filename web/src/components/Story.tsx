import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CHECK_LABEL, score } from "../format";
import { CheckCardPopover, useCheckCards } from "./CheckCard";
import type { RecordDetail } from "../types";
import { Gauge } from "./charts/Small";

const clamp = (x: number) => Math.max(0, Math.min(1, x));

function useScrollProgress(ref: React.RefObject<HTMLElement>): number {
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      setP(clamp(total > 0 ? -r.top / total : 0));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [ref]);
  return p;
}

/** Scroll-driven story on the real top record: the proposer picks a sentence, the gate inspects it, the formula assembles the score. Reverses on scroll-up. */
export default function Story({ detail }: { detail: RecordDetail }) {
  const ref = useRef<HTMLElement>(null);
  const p = useScrollProgress(ref);
  const r = detail.record;
  const a = r.assessment!;
  const b = a.breakdown;
  const ctx = detail.quote_context;
  const act = p < 0.34 ? 0 : p < 0.67 ? 1 : 2;
  const pa = clamp(p / 0.3);
  const pb = clamp((p - 0.34) / 0.3);
  const pc = clamp((p - 0.67) / 0.3);
  const checks = r.gate.checks;
  const cards = useCheckCards();
  const lit = Math.floor(pb * (checks.length + 1));
  const stamped = pb > 0.92;
  const w = b.witnesses;
  const steps = [
    { label: "start", v: 1, k: "" },
    { label: `category × (1 − ${w.category.toFixed(2)})`, v: 1 - w.category, k: "fact" },
    { label: `keyword × (1 − ${w.keyword.toFixed(2)})`, v: (1 - w.category) * (1 - w.keyword), k: "fact" },
    { label: `semantic × (1 − ${w.semantic.toFixed(2)})`, v: (1 - w.category) * (1 - w.keyword) * (1 - w.semantic), k: "model" },
  ];
  const applied = Math.min(steps.length - 1, Math.floor(clamp(pc / 0.55) * steps.length));
  const rNow = 100 * (1 - steps[applied].v) * (1 - b.penalty);
  const oProg = clamp((pc - 0.55) / 0.4);
  const f = b.factors;
  const e = b.exponents;
  const before = ctx ? (ctx.before.length > 110 ? "…" + ctx.before.slice(-110).replace(/^\S*\s/, "") : ctx.before) : "";
  const after = ctx ? (ctx.after.length > 90 ? ctx.after.slice(0, 90).replace(/\s\S*$/, "") + "…" : ctx.after) : "";

  return (
    <section className="story" ref={ref} data-testid="how-it-works" aria-label="How a lead earns its place">
      <div className="story-stage">
        <div className="story-progress" aria-hidden="true">
          <i style={{ transform: `scaleX(${p})` }} />
        </div>
        <ol className="story-steps" aria-label="Acts">
          {["The proposer picks a sentence", "The gate verifies it", "The formula decides"].map((t, i) => (
            <li key={t} className={act === i ? "on" : act > i ? "done" : ""}>
              <span className="mono">0{i + 1}</span> {t}
            </li>
          ))}
        </ol>
        <div className="story-grid">
          <article className={`story-act doc ${act === 0 ? "on" : ""}`} style={{ transform: `translateX(${(1 - pa) * -24}px)` }}>
            <header>
              <span className="label-xs">Source notice · {r.source.name}</span>
              <span className="tag model">proposed · dashed</span>
            </header>
            <div className="doc-meta mono">
              {r.source.notice_id} · published {r.facts.publication_date}
            </div>
            <h3 className="doc-title">{r.facts.title_original}</h3>
            <p className="doc-text">
              {before}
              <span className="doc-hl" style={{ backgroundSize: `${pa * 100}% 100%` }}>
                {ctx?.match}
              </span>
              {after}
            </p>
            <p className="story-note">The deterministic extractor proposes a candidate sentence (an optional LLM can too). Nothing is trusted yet.</p>
          </article>

          <article className={`story-act gate ${act === 1 ? "on" : ""}`}>
            <header>
              <span className="label-xs">Citation gate · rule</span>
              <span className="tag rule">deterministic</span>
            </header>
            <div className="scan-quote">
              <span className="quote-text">“{r.facts.fact_quote?.text}”</span>
              <span className="scan-bar" style={{ left: `${pb * 100}%`, opacity: pb > 0 && pb < 1 ? 1 : 0 }} aria-hidden="true" />
            </div>
            <ol className="tick-grid" aria-label="Citation gate checks">
              {checks.map((c, i) => {
                const on = i < lit;
                return (
                  <li key={c.code} className={on ? (c.passed ? "pass" : "fail") : ""}>
                    <button type="button" className="tick-cell" {...cards.cellProps(c.code)} aria-label={`${c.code.split("_")[0]} ${CHECK_LABEL[c.code] ?? c.code}: ${c.passed ? "passed" : "failed"}. Open the check card`}>
                      <span className="mono">{c.code.split("_")[0]}</span>
                      <svg viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M3 8.5l3.2 3L13 4.5" />
                      </svg>
                    </button>
                  </li>
                );
              })}
            </ol>
            <CheckCardPopover checks={checks} detail={detail} quote={r.facts.fact_quote?.text ?? ""} state={cards} />
            <div className={`stamp ${stamped ? "landed" : ""}`} style={{ opacity: stamped ? 1 : 0 }}>
              {r.gate.passed ? "Verified" : "Rejected"}
              <small className="mono">
                {checks.filter((c) => c.passed).length}/{checks.length} · exact substring at {r.facts.fact_quote?.char_start}-{r.facts.fact_quote?.char_end}
              </small>
            </div>
          </article>

          <article className={`story-act formula ${act === 2 ? "on" : ""}`}>
            <header>
              <span className="label-xs">Formula · config v{a.config_version}</span>
              <span className="tag model">model output</span>
            </header>
            <div className="label-xs" style={{ marginTop: 4 }}>
              Chance every witness is wrong (noisy-OR)
            </div>
            <div className="waterfall">
              {steps.map((s, i) => (
                <div key={s.label} className={`wf-step ${s.k} ${i <= applied && pc > 0 ? "on" : ""}`}>
                  <span className="wf-label mono">{s.label}</span>
                  <span className="wf-track">
                    <i style={{ transform: `scaleX(${i <= applied && pc > 0 ? s.v : 1})` }} />
                  </span>
                  <span className="wf-v mono">{s.v.toFixed(3)}</span>
                </div>
              ))}
            </div>
            <div className="story-result">
              <span className="label-xs">R</span> <b className="num">{pc > 0 ? rNow.toFixed(1) : "–"}</b>
              <span className="mono muted">{applied === steps.length - 1 && pc > 0 ? `= ${score(a.relevance)}` : ""}</span>
            </div>
            <div className="story-o">
              <div className="factor-list">
                {(
                  [
                    ["r", f.relevance, e.relevance],
                    ["S", f.size_fit, e.size_fit],
                    ["T", f.timing, e.timing],
                    ["A", f.actionability, e.actionability],
                  ] as const
                ).map(([k, v, x]) => (
                  <div key={k} className="factor">
                    <span className="mono">
                      {k}
                      <sup>{x}</sup>
                    </span>
                    <span className="wf-track model">
                      <i style={{ transform: `scaleX(${v * oProg})` }} />
                    </span>
                    <span className="mono">{v.toFixed(3)}</span>
                  </div>
                ))}
              </div>
              <Gauge value={a.opportunity * oProg} display={oProg >= 1 ? score(a.opportunity) : (a.opportunity * oProg).toFixed(1)} label="Opportunity" size={150} play />
            </div>
            <p className="story-note">
              Weighted product for opportunity: O {score(a.opportunity)}. <Link to={`/records/${encodeURIComponent(r.id)}`}>Open {r.id}</Link>
            </p>
          </article>
        </div>
        <div className="story-hint mono">scroll to play · scroll back to reverse</div>
      </div>
    </section>
  );
}
