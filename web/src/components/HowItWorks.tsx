import { motion } from "motion/react";
import { useRef } from "react";
import { Link } from "react-router-dom";
import { CHECK_LABEL, score } from "../format";
import { CheckCardPopover, useCheckCards } from "./CheckCard";
import { useMotionOK, useSeen } from "../hooks/motion";
import type { RecordDetail } from "../types";
import { FactorBar } from "./charts/Small";

function trimContext(before: string, after: string) {
  const b = before.length > 90 ? "…" + before.slice(-90).replace(/^\S*\s/, "") : before;
  const a = after.length > 70 ? after.slice(0, 70).replace(/\s\S*$/, "") + "…" : after;
  return { b, a };
}

/** Three steps on one real record: the proposer picks a sentence, the gate inspects it, the formula scores it. */
export default function HowItWorks({ detail }: { detail: RecordDetail }) {
  const ok = useMotionOK();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref);
  const play = !ok || seen;
  const r = detail.record;
  const cards = useCheckCards();
  const a = r.assessment!;
  const b = a.breakdown;
  const ctx = detail.quote_context;
  const { b: before, a: after } = ctx ? trimContext(ctx.before, ctx.after) : { b: "", a: "" };
  const t = (s: number) => (ok ? s : 0);
  const kwTerm = b.witness_basis.keyword?.split(":").pop();

  return (
    <div className="how" ref={ref} data-testid="how-it-works">
      <motion.section className="how-step model-step" initial={ok ? { opacity: 0, x: -16 } : false} animate={play ? { opacity: 1, x: 0 } : {}} transition={{ duration: 0.4 }}>
        <header>
          <span className="step-no">1</span>
          <h3>The proposer picks a sentence</h3>
          <span className="tag model">model · dashed</span>
        </header>
        <div className="notice-card">
          <div className="notice-meta mono">
            {r.source.name} {r.source.notice_id} · {r.facts.publication_date}
          </div>
          <div className="notice-title">{r.facts.title_original}</div>
          <p className="notice-text">
            {before}
            <motion.mark
              className="sweep-mark"
              initial={ok ? { backgroundSize: "0% 100%" } : false}
              animate={play ? { backgroundSize: "100% 100%" } : {}}
              transition={{ duration: 0.7, delay: t(0.45), ease: "easeOut" }}
            >
              {ctx?.match}
            </motion.mark>
            {after}
          </p>
        </div>
        <p className="how-note">The deterministic extractor proposes a candidate sentence (an optional LLM can too). Nothing is trusted yet.</p>
      </motion.section>

      <motion.section className="how-step rule-step" initial={ok ? { opacity: 0, x: -16 } : false} animate={play ? { opacity: 1, x: 0 } : {}} transition={{ duration: 0.4, delay: t(0.25) }}>
        <header>
          <span className="step-no">2</span>
          <h3>The gate verifies it</h3>
          <span className="tag rule">rule</span>
        </header>
        <ol className="tick-grid" aria-label="Citation gate checks">
          {r.gate.checks.map((c, i) => (
            <motion.li
              key={c.code}
              className={c.passed ? "pass" : "fail"}
              initial={ok ? { opacity: 0.25, scale: 0.85 } : false}
              animate={play ? { opacity: 1, scale: 1 } : {}}
              transition={{ duration: 0.18, delay: t(0.9 + i * 0.09) }}
            >
              <button type="button" className="tick-cell" {...cards.cellProps(c.code)} aria-label={`${c.code.split("_")[0]} ${CHECK_LABEL[c.code] ?? c.code}: ${c.passed ? "passed" : "failed"}. Open the check card`}>
                <span className="mono">{c.code.split("_")[0]}</span>
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3 8.5l3.2 3L13 4.5" />
                </svg>
              </button>
            </motion.li>
          ))}
        </ol>
        <CheckCardPopover checks={r.gate.checks} detail={detail} quote={r.facts.fact_quote?.text ?? ""} state={cards} />
        <motion.div
          className="stamp"
          initial={ok ? { opacity: 0, scale: 1.6, rotate: -14 } : false}
          animate={play ? { opacity: 1, scale: 1, rotate: -6 } : {}}
          transition={{ type: "spring", stiffness: 420, damping: 18, delay: t(1.9) }}
        >
          {r.gate.passed ? "Verified" : "Rejected"}
          <small className="mono">{r.gate.checks.filter((c) => c.passed).length}/10 · exact substring at {r.facts.fact_quote?.char_start}-{r.facts.fact_quote?.char_end}</small>
        </motion.div>
        <p className="how-note">Ten deterministic checks: host, hash, exact quote, length, no edits, no personal data, date, every fact, evidence, live URL.</p>
      </motion.section>

      <motion.section className="how-step fact-step" initial={ok ? { opacity: 0, x: -16 } : false} animate={play ? { opacity: 1, x: 0 } : {}} transition={{ duration: 0.4, delay: t(0.5) }}>
        <header>
          <span className="step-no">3</span>
          <h3>The formula decides</h3>
          <span className="tag">config v{a.config_version}</span>
        </header>
        <div className="how-scores">
          <div className="how-col">
            <FactorBar label="category" value={b.witnesses.category} play={play} delay={t(2.2)} kind="fact" />
            <FactorBar label={<>keyword <span className="mono">{kwTerm}</span></>} value={b.witnesses.keyword} play={play} delay={t(2.3)} kind="fact" />
            <FactorBar label="semantic (AI)" value={b.witnesses.semantic} play={play} delay={t(2.4)} kind="model" />
            <motion.div className="how-result" initial={ok ? { opacity: 0 } : false} animate={play ? { opacity: 1 } : {}} transition={{ delay: t(2.8) }}>
              R <b className="num">{score(a.relevance)}</b>
            </motion.div>
          </div>
          <div className="how-col">
            <FactorBar label="r" value={b.factors.relevance} play={play} delay={t(3.0)} digits={3} />
            <FactorBar label="S size" value={b.factors.size_fit} play={play} delay={t(3.1)} digits={3} />
            <FactorBar label="T timing" value={b.factors.timing} play={play} delay={t(3.2)} digits={3} />
            <FactorBar label="A access" value={b.factors.actionability} play={play} delay={t(3.3)} digits={3} />
            <motion.div className="how-result" initial={ok ? { opacity: 0 } : false} animate={play ? { opacity: 1 } : {}} transition={{ delay: t(3.7) }}>
              O <b className="num">{score(a.opportunity)}</b>
            </motion.div>
          </div>
        </div>
        <p className="how-note">
          Noisy-OR for relevance, weighted product for opportunity. <Link to={`/records/${encodeURIComponent(r.id)}`}>Open {r.id}</Link>
        </p>
      </motion.section>
    </div>
  );
}
