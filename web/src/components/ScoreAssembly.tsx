import { CheckSquare, Square } from "lucide-react";
import { motion } from "motion/react";
import { Suspense, lazy, useRef } from "react";
import { score } from "../format";
import { useMotionOK, useSeen } from "../hooks/motion";
import type { Curves, RecordFull } from "../types";
import { SizeFitCurve, TimingCurve } from "./charts/Curves";
import { FactorBar, Gauge } from "./charts/Small";

const Tex = lazy(() => import("./Tex"));

const COVERAGE_LABEL: Record<string, string> = {
  category: "category code",
  keyword: "keyword evidence",
  semantic: "semantic score",
  value: "contract value",
  stage_date: "stage and date",
  contact: "named contact",
};

function parseKeyword(basis: string | null): { span: number | null; family: string; term: string } | null {
  if (!basis) return null;
  const [kind, span, family, ...rest] = basis.split(":");
  if (kind !== "span") return null;
  return { span: Number(span), family, term: rest.join(":") };
}

function categoryNote(basis: string | null): string {
  if (!basis) return "no category code";
  if (basis.startsWith("cpv:")) {
    const [code, row] = basis.slice(4).split("->");
    return `CPV ${code} → ${row.replace(/_/g, " ")}`;
  }
  if (basis.startsWith("wb:")) return "World Bank civil works";
  return basis;
}

/** Relevance and opportunity assembled step by step from the stored score receipt. */
export default function ScoreAssembly({ record, curves, onWitness, litSpan }: { record: RecordFull; curves: Curves | null; onWitness: (span: number | null) => void; litSpan: number | null }) {
  const ok = useMotionOK();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref, "0px");
  const play = !ok || seen;
  const a = record.assessment!;
  const b = a.breakdown;
  const d = record.derived;
  const w = b.witnesses;
  const kw = parseKeyword(b.witness_basis.keyword);
  const t = (s: number) => (ok ? s : 0);

  // chance that every witness is wrong, applied one witness at a time (noisy-OR)
  const steps = [
    { label: "start", v: 1 },
    { label: `× (1 − ${w.category.toFixed(2)}) category`, v: 1 - w.category },
    { label: `× (1 − ${w.keyword.toFixed(2)}) keyword`, v: (1 - w.category) * (1 - w.keyword) },
    { label: `× (1 − ${w.semantic.toFixed(2)}) semantic`, v: (1 - w.category) * (1 - w.keyword) * (1 - w.semantic) },
  ];
  const allWrong = steps[steps.length - 1].v;
  const e = b.exponents;
  const f = b.factors;

  return (
    <div className="assembly" ref={ref}>
      <div className="subhead" style={{ marginTop: 0 }}>
        <abbr title="Relevance R, 0-100: does this project need formwork?">Relevance</abbr> assembly
      </div>
      <div data-tour="relevance" className="stack" style={{ gap: 6 }}>
        <FactorBar label="Category witness" value={w.category} note={categoryNote(b.witness_basis.category)} kind="fact" play={play} delay={t(0.1)} />
        <div data-testid="witness-keyword" tabIndex={kw?.span ? 0 : -1} onMouseEnter={() => kw?.span && onWitness(kw.span)} onMouseLeave={() => onWitness(null)} onFocus={() => kw?.span && onWitness(kw.span)} onBlur={() => onWitness(null)}>
          <FactorBar
            label={
              <>
                Keyword witness {kw && <span className="mono">“{kw.term}”</span>}
              </>
            }
            value={w.keyword}
            note={kw ? `evidence span ${kw.span} · ${kw.family} family · hover to show it in the source` : "no keyword in verified text"}
            kind="fact"
            play={play}
            delay={t(0.2)}
            highlight={kw?.span !== undefined && litSpan === kw?.span}
          />
        </div>
        <FactorBar
          label={
            <>
              Semantic witness <span className="tag model">AI</span>
            </>
          }
          value={w.semantic}
          max={1}
          note={b.semantic_similarity !== null ? `cosine ${b.semantic_similarity.toFixed(4)} → capped at 0.40` : "no embedding score"}
          kind="model"
          play={play}
          delay={t(0.3)}
        />
        {b.penalty > 0 && <FactorBar label="Penalty" value={b.penalty} note={b.penalty_basis ?? ""} kind="risk" play={play} delay={t(0.4)} />}
      </div>
      <div className="risk-steps" aria-label="Chance that all witnesses are wrong">
        <div className="help">Chance that every witness is wrong (noisy-OR):</div>
        {steps.map((s, i) => (
          <div className="risk-step" key={s.label}>
            <span className="lbl mono">{s.label}</span>
            <span className="track">
              <motion.i initial={ok ? { scaleX: 1 } : false} animate={{ scaleX: play ? s.v : 1 }} transition={{ duration: 0.45, delay: t(0.5 + i * 0.35) }} style={{ width: "100%" }} />
            </span>
            <span className="v">{s.v.toFixed(3)}</span>
          </div>
        ))}
      </div>
      <motion.div className="result-line" initial={ok ? { opacity: 0 } : false} animate={{ opacity: play ? 1 : 0 }} transition={{ delay: t(1.9) }}>
        <span className="big" data-testid="score-r">
          {score(a.relevance)}
        </span>
        <span className="eq">
          R = 100 × (1 − {allWrong.toFixed(3)}){b.penalty > 0 ? ` × (1 − ${b.penalty.toFixed(2)})` : ""} = {score(a.relevance)}
        </span>
      </motion.div>

      <div className="subhead">
        <abbr title="Opportunity O, 0-100: is it worth chasing now?">Opportunity</abbr> assembly
      </div>
      <div className="assembly-row">
        <div className="stack" style={{ gap: 6 }}>
          <FactorBar label={<>r relevance<span className="exp">^{e.relevance}</span></>} value={f.relevance} digits={3} play={play} delay={t(0.3)} />
          <FactorBar label={<>S size fit<span className="exp">^{e.size_fit}</span></>} value={f.size_fit} digits={3} play={play} delay={t(0.4)} />
          <FactorBar label={<>T timing<span className="exp">^{e.timing}</span></>} value={f.timing} digits={3} play={play} delay={t(0.5)} />
          <FactorBar label={<>A actionability<span className="exp">^{e.actionability}</span></>} value={f.actionability} digits={3} play={play} delay={t(0.6)} />
        </div>
        <div data-testid="score-o-gauge">
          <Gauge value={a.opportunity} label="Opportunity" play={play} />
        </div>
      </div>
      <div className="result-line">
        <span className="big" data-testid="score-o">
          {score(a.opportunity)}
        </span>
        <span className="eq">
          O = 100 · {f.relevance.toFixed(3)}^{e.relevance} · {f.size_fit.toFixed(3)}^{e.size_fit} · {f.timing.toFixed(3)}^{e.timing} · {f.actionability.toFixed(3)}^{e.actionability}
        </span>
      </div>

      {curves && d && (
        <div className="curve-pair">
          <div className="curve-card">
            <h4>Timing decay · {d.stage.replace("_", " ")}</h4>
            <TimingCurve curves={curves} stage={d.stage} age={d.age_days} value={f.timing} />
          </div>
          <div className="curve-card">
            <h4>Size fit</h4>
            <SizeFitCurve curves={curves} valueEur={d.value_eur} fit={f.size_fit} />
          </div>
        </div>
      )}

      <div className="subhead">Formula with this record's numbers</div>
      <div className="formula-box">
        <Suspense fallback={<div className="skeleton" style={{ width: "80%", height: 18 }} />}>
          <Tex expr={String.raw`R = 100\,[1-(1-${w.category.toFixed(2)})(1-${w.keyword.toFixed(2)})(1-${w.semantic.toFixed(2)})](1-${b.penalty.toFixed(2)}) = ${score(a.relevance)}`} />
          <Tex expr={String.raw`O = 100 \cdot ${f.relevance.toFixed(3)}^{${e.relevance}} \cdot ${f.size_fit.toFixed(3)}^{${e.size_fit}} \cdot ${f.timing.toFixed(3)}^{${e.timing}} \cdot ${f.actionability.toFixed(3)}^{${e.actionability}} = ${score(a.opportunity)}`} />
        </Suspense>
      </div>

      <div className="subhead">
        <abbr title="Confidence C, 0-1: coverage of inputs times agreement between witnesses">Confidence</abbr>
      </div>
      <ul className="coverage">
        {Object.entries(b.present).map(([k, v]) => (
          <li key={k} className={v ? "on" : "off"}>
            {v ? <CheckSquare size={13} aria-hidden="true" /> : <Square size={13} aria-hidden="true" />}
            {COVERAGE_LABEL[k] ?? k}
            <span className="sr-only">{v ? "present" : "missing"}</span>
          </li>
        ))}
      </ul>
      <div className="result-line">
        <span className="big">{a.confidence.toFixed(2)}</span>
        <span className="eq">
          coverage {b.coverage.toFixed(2)} × agreement {b.agreement.toFixed(2)} = {a.confidence.toFixed(2)} · band {a.confidence_band}
        </span>
      </div>

      <div className="subhead">Provenance of this score</div>
      <div className="prov">
        config v{a.config_version} · sha256 <span title={a.config_sha256}>{a.config_sha256.slice(0, 16)}</span>
        <br />
        embedding {a.models.embedding.split("@")[0]} @ {(a.models.embedding.split("@")[1] ?? "").slice(0, 8)}
        <br />
        scored at {a.scored_at.slice(0, 10)} (fixed to the as-of date)
      </div>
    </div>
  );
}
