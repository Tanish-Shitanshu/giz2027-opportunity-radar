import { ChevronRight, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import { SlopeChart } from "../components/charts/MethodCharts";
import { MorphHistogram, RankSpark, TauDots, YamlView } from "../components/charts/MethodV3";
import { Segmented, SheetHead, Slider, Switch } from "../components/kit";
import { ErrorState } from "../components/ui";
import { dateTime } from "../format";
import { useMotionOK } from "../hooks/motion";
import { useApp, useTitle } from "../state";
import type { RecordFull } from "../types";

const Tex = lazy(() => import("../components/Tex"));

interface ConfigResponse {
  version: string;
  sha256: string;
  yaml: string;
  path: string;
  changelog: string;
  parsed: {
    as_of: string;
    window_days: number;
    fx: { date: string; source: string; units_per_eur: Record<string, number> };
    relevance: {
      witness_category: { cpv_weights: Record<string, { weight: number; prefixes: string[] }>; wb_works_weight: number };
      witness_keyword: { families: Record<string, { weight: number; terms: { de: string[]; en: string[] } }> };
      witness_semantic: { model: string; revision: string; cap: number; s_low: number; s_high: number };
      penalties: Record<string, { weight: number }>;
    };
    opportunity: {
      exponents: Record<string, number>;
      floor: number;
      timing: { stages: Record<string, { weight: number; half_life: number }> };
      actionability: { contact: Record<string, number>; access: Record<string, number> };
    };
    confidence: { coverage_weights: Record<string, number>; bands: Record<string, number> };
    selection: { per_market: number; min_relevance: number; max_per_buyer: number };
  };
}

interface Sensitivity {
  runs: number;
  seed: number;
  perturbation: string;
  kendall_tau: { mean: number; p5: number; p50: number; p95: number };
  top10_retention: { mean: number; histogram: Record<string, number> };
  per_market: Record<string, { kendall_tau_mean: number; top10_retention_mean: number }>;
}

interface Witness {
  median: number;
  p10: number;
  p90: number;
  iqr: number;
  share_near_cap: number;
  share_near_zero: number;
}

interface AblationRow {
  kendall_tau: number;
  top10_overlap: number;
  selection_overlap: number;
  mean_abs_rank_shift: number;
  falls_below_min_relevance: number;
}

interface Comparison {
  base_version: string;
  new_version: string;
  base_sha256: string;
  new_sha256: string;
  config_changes: { key: string; from: unknown; to: unknown }[];
  candidates_compared: number;
  semantic_witness: { base: Witness; new: Witness };
  semantic_rank_agreement: number;
  relevance: { mean_change: number; median_change: number; fell_below_threshold: number; rose_above_threshold: number };
  opportunity_kendall_tau: Record<string, number>;
  selection: Record<string, { kept: number; entered: { id: string; title: string; rank: number }[]; left: { id: string; title: string; rank_v1_0: number }[] }>;
  rank_shift_of_kept: { kept: number; mean_abs: number; unchanged: number; biggest: { id: string; title: string; rank_v1_0: number; rank_v1_1: number }[] };
  ai_ablation: { base: AblationRow | null; new: AblationRow | null };
}

interface ComparisonDetail {
  base_version: string;
  new_version: string;
  candidates: number;
  bin_edges: number[];
  histogram: { base: number[]; new: number[] };
  ranks: { id: string; market: string; title: string; rank_base: number | null; rank_new: number | null }[];
}

interface Ablation {
  pool_size: Record<string, number>;
  variants: { name: string; label: string; kendall_tau: number; top10_overlap: number; selection_overlap: number; mean_abs_rank_shift: number; biggest_movers: { id: string; title: string; from_rank: number; to_rank: number }[] }[];
}

function relevanceTex(cfg: ConfigResponse | null): string {
  const sem = cfg?.parsed.relevance.witness_semantic;
  const map = sem
    ? String.raw`${sem.cap.toFixed(2)} \cdot \operatorname{clip}\!\left(\tfrac{s - ${sem.s_low}}{${(sem.s_high - sem.s_low).toFixed(4)}}, 0, 1\right)`
    : String.raw`\text{cap} \cdot \operatorname{clip}\!\left(\tfrac{s - s_{\text{low}}}{s_{\text{high}} - s_{\text{low}}}, 0, 1\right)`;
  return String.raw`R = 100 \cdot \left[1 - (1 - w_{\text{cat}})(1 - w_{\text{kw}})(1 - w_{\text{sem}})\right] \cdot (1 - p), \qquad w_{\text{sem}} = ${map}`;
}

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

function Collapsible({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const ok = useMotionOK();
  return (
    <div className="collapsible">
      <button type="button" className="coll-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <ChevronRight size={14} aria-hidden="true" />
        {title}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="coll-body" initial={ok ? { height: 0, opacity: 0 } : false} animate={{ height: "auto", opacity: 1 }} exit={ok ? { height: 0, opacity: 0 } : { opacity: 0 }} transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}>
            <div className="coll-inner">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Panel({ title, right, children, testid, tour, className = "" }: { title: string; right?: ReactNode; children: ReactNode; testid?: string; tour?: string; className?: string }) {
  return (
    <section className={`panel ${className}`} data-testid={testid} data-tour={tour}>
      <div className="panel-head">
        <h2>{title}</h2>
        {right && <span className="right">{right}</span>}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function NoisyOrPlayground({ cap }: { cap: number }) {
  const ok = useMotionOK();
  const [w, setW] = useState({ cat: 0.6, kw: 0.8, sem: Math.min(0.4, cap) });
  const [naive, setNaive] = useState(false);
  const steps = [1, 1 - w.cat, (1 - w.cat) * (1 - w.kw), (1 - w.cat) * (1 - w.kw) * (1 - w.sem)];
  const r = 100 * (1 - steps[3]);
  const sum = 100 * (w.cat + w.kw + w.sem);
  const row = (key: "cat" | "kw" | "sem", label: string, max: number) => <Slider key={key} label={label} value={w[key]} min={0} max={max} step={0.01} onChange={(v) => setW({ ...w, [key]: v })} />;
  return (
    <div data-testid="noisy-or">
      {row("cat", "category w_cat", 1)}
      {row("kw", "keyword w_kw", 1)}
      {row("sem", `AI w_sem (cap ${cap.toFixed(2)})`, cap)}
      <div className="risk-steps" style={{ marginTop: 10 }}>
        {["start", "after category", "after keyword", "after AI"].map((label, i) => (
          <div className="risk-step" key={label}>
            <span className="lbl mono">{label}</span>
            <span className="track">
              <motion.i animate={{ scaleX: steps[i] }} transition={ok ? { duration: 0.25 } : { duration: 0 }} style={{ width: "100%" }} />
            </span>
            <span className="v">{steps[i].toFixed(3)}</span>
          </div>
        ))}
      </div>
      <div className="result-line">
        <span className="big" data-testid="noisy-or-r">
          {r.toFixed(1)}
        </span>
        <span className="eq">R = 100 × (1 − chance that all witnesses are wrong), penalty 0. Never above 100, and AI alone tops out at {(cap * 100).toFixed(0)}.</span>
      </div>
      <div style={{ marginTop: 10 }}>
        <Switch label="Compare with a naive sum" checked={naive} onChange={setNaive} />
      </div>
      {naive && (
        <div className="result-line">
          <span className={`big ${sum > 100 ? "naive-over" : ""}`}>{sum.toFixed(1)}</span>
          <span className="eq">
            naive sum 100 × (w_cat + w_kw + w_sem){sum > 100 ? <span className="naive-over"> · overflows past 100</span> : ""}
          </span>
        </div>
      )}
    </div>
  );
}

function ProductVsSum({ records, exponents }: { records: RecordFull[]; exponents: Record<string, number> }) {
  const ok = useMotionOK();
  const scored = records.filter((r) => r.assessment);
  const best = scored[0];
  const weak = [...scored].sort((a, b) => a.assessment!.breakdown.factors.timing - b.assessment!.breakdown.factors.timing)[0];
  const rows = [best, weak].filter(Boolean).map((r) => {
    const f = r.assessment!.breakdown.factors;
    const sum = 100 * Object.entries(exponents).reduce((s, [k, e]) => s + e * f[k as keyof typeof f], 0);
    return { r, f, product: r.assessment!.opportunity, sum };
  });
  return (
    <div className="cmp-bars" data-testid="product-vs-sum">
      {rows.map(({ r, f, product, sum }, i) => (
        <div className="cmp-row" key={r.id}>
          <div>
            <div style={{ fontWeight: 500 }}>{i === 0 ? "Fresh award" : "Weakest timing of the 50"}</div>
            <div className="help mono">
              {r.id} · T {f.timing.toFixed(3)} · {r.derived?.age_days} d
            </div>
          </div>
          <div className="bars">
            <div className="bar-line">
              <span>product (O)</span>
              <span className="track">
                <motion.i className="product" style={{ width: `${product}%` }} initial={ok ? { scaleX: 0 } : false} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.6 }} />
              </span>
              <span className="v">{product.toFixed(1)}</span>
            </div>
            <div className="bar-line">
              <span>weighted sum</span>
              <span className="track">
                <motion.i className="sum" style={{ width: `${sum}%` }} initial={ok ? { scaleX: 0 } : false} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.6, delay: ok ? 0.15 : 0 }} />
              </span>
              <span className="v">{sum.toFixed(1)}</span>
            </div>
          </div>
        </div>
      ))}
      <p className="help" style={{ margin: 0 }}>Same four factors and weights from the active config, two real records. The product lets one weak factor pull the score down; a sum would let a strong factor hide it.</p>
    </div>
  );
}

function ComparisonPanel({ c, detail }: { c: Comparison; detail: ComparisonDetail | null }) {
  const sw = c.semantic_witness;
  const [ver, setVer] = useState<"base" | "new">("new");
  const changes = c.config_changes.filter((d) => d.key !== "version").sort((a, b) => (a.key.endsWith("s_low") ? -1 : b.key.endsWith("s_low") ? 1 : 0));
  const labels: [string, string] = [`v${c.base_version}`, `v${c.new_version}`];
  return (
    <section className="panel" data-testid="config-comparison" data-tour="comparison">
      <div className="panel-head">
        <span className="sheet-label">04</span>
        <h2>
          Config v{c.base_version} vs v{c.new_version}
        </h2>
        <span className="right mono help" title={`${c.base_sha256} / ${c.new_sha256}`}>
          {c.base_sha256.slice(0, 8)} / {c.new_sha256.slice(0, 8)}
        </span>
      </div>
      <div className="panel-body">
        <p className="help" style={{ marginTop: 0 }}>
          Same facts, same {c.candidates_compared} gate-passed candidates, same stored similarities. Only these values changed:{" "}
          {changes.map((d) => (
            <span key={d.key} className="mono">
              {d.key.split(".").pop()} {String(d.from)} {"→"} {String(d.to)}{" "}
            </span>
          ))}
          (10th and 90th percentile of similarity across the corpus). The 0.40 cap and every other weight are unchanged.
        </p>
        {detail && (
          <div className="morph">
            <div className="morph-head">
              <Segmented
                id="hist"
                label="Histogram version"
                value={ver}
                onChange={setVer}
                items={[
                  { value: "base", label: labels[0] },
                  { value: "new", label: labels[1] },
                ]}
              />
              <span className="mono muted">{detail.candidates} candidates · same stored similarities</span>
            </div>
            <MorphHistogram edges={detail.bin_edges} counts={ver === "base" ? detail.histogram.base : detail.histogram.new} median={ver === "base" ? sw.base.median : sw.new.median} label={ver === "base" ? labels[0] : labels[1]} version={ver === "base" ? c.base_version : c.new_version} yMax={Math.ceil(Math.max(...detail.histogram.base, ...detail.histogram.new) / 100) * 100} />
          </div>
        )}
        <table className="kv">
          <thead>
            <tr>
              <th>Semantic (AI) witness</th>
              <th className="num">v{c.base_version}</th>
              <th className="num">v{c.new_version}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Median</td>
              <td className="num">{sw.base.median}</td>
              <td className="num">{sw.new.median}</td>
            </tr>
            <tr>
              <td>10th to 90th percentile</td>
              <td className="num">
                {sw.base.p10} to {sw.base.p90}
              </td>
              <td className="num">
                {sw.new.p10} to {sw.new.p90}
              </td>
            </tr>
            <tr>
              <td>Interquartile range (spread)</td>
              <td className="num">{sw.base.iqr}</td>
              <td className="num">{sw.new.iqr}</td>
            </tr>
            <tr>
              <td>Share at 5% of the cap or less</td>
              <td className="num">{pct(sw.base.share_near_zero)}</td>
              <td className="num">{pct(sw.new.share_near_zero)}</td>
            </tr>
          </tbody>
        </table>
        <div className="subhead">Effect on scores and selection</div>
        <table className="kv">
          <tbody>
            <tr>
              <td>Mean change in relevance</td>
              <td className="num">{c.relevance.mean_change} points</td>
            </tr>
            <tr>
              <td>Candidates crossing relevance 40 (down / up)</td>
              <td className="num">
                {c.relevance.fell_below_threshold} / {c.relevance.rose_above_threshold}
              </td>
            </tr>
            <tr>
              <td>Opportunity rank agreement, Kendall τ (DE / IN)</td>
              <td className="num">
                {c.opportunity_kendall_tau.DE} / {c.opportunity_kendall_tau.IN}
              </td>
            </tr>
            {Object.entries(c.selection).map(([m, s]) => (
              <tr key={m}>
                <td>{m}: selected records kept / entered / left</td>
                <td className="num">
                  {s.kept} / {s.entered.length} / {s.left.length}
                </td>
              </tr>
            ))}
            <tr>
              <td>Rank shift of the {c.rank_shift_of_kept.kept} kept records (mean, unchanged)</td>
              <td className="num">
                {c.rank_shift_of_kept.mean_abs}, {c.rank_shift_of_kept.unchanged}
              </td>
            </tr>
          </tbody>
        </table>
        {detail && (
          <>
            <div className="subhead">Rank moves · {labels[0]} → {labels[1]}</div>
            <div className="legend-inline">
              <span>
                <i style={{ background: "var(--concrete-300)" }} />
                unchanged
              </span>
              <span>
                <i style={{ background: "var(--de)" }} />
                moved (DE)
              </span>
              <span>
                <i style={{ background: "var(--in)" }} />
                moved (IN)
              </span>
              <span>
                <i style={{ background: "var(--fact)" }} />
                entered
              </span>
              <span>
                <i style={{ background: "var(--reject)" }} />
                left
              </span>
            </div>
            <SlopeChart pairs={detail.ranks} labels={labels} />
          </>
        )}
        {c.rank_shift_of_kept.biggest.length > 0 && (
          <table className="kv" style={{ marginTop: 6 }}>
            <thead>
              <tr>
                <th>Biggest rank moves</th>
                <th className="num">v{c.base_version}</th>
                <th className="num">v{c.new_version}</th>
              </tr>
            </thead>
            <tbody>
              {c.rank_shift_of_kept.biggest.map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.id.slice(0, 2)} · {m.title.slice(0, 50)}
                  </td>
                  <td className="num">{m.rank_v1_0}</td>
                  <td className="num">{m.rank_v1_1}</td>
                </tr>
              ))}
              {Object.values(c.selection).flatMap((s) => [
                ...s.entered.map((e) => (
                  <tr key={`in-${e.id}`}>
                    <td>
                      {e.id.slice(0, 2)} · {e.title.slice(0, 50)}
                    </td>
                    <td className="num">not selected</td>
                    <td className="num">{e.rank}</td>
                  </tr>
                )),
                ...s.left.map((e) => (
                  <tr key={`out-${e.id}`}>
                    <td>
                      {e.id.slice(0, 2)} · {e.title.slice(0, 50)}
                    </td>
                    <td className="num">{e.rank_v1_0}</td>
                    <td className="num">not selected</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        )}
        {c.ai_ablation.base && c.ai_ablation.new && (
          <>
            <div className="subhead">AI ablation under each version</div>
            <table className="kv">
              <thead>
                <tr>
                  <th>Relevance without the AI witness</th>
                  <th className="num">v{c.base_version}</th>
                  <th className="num">v{c.new_version}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Kendall τ vs full model</td>
                  <td className="num">{c.ai_ablation.base.kendall_tau.toFixed(3)}</td>
                  <td className="num">{c.ai_ablation.new.kendall_tau.toFixed(3)}</td>
                </tr>
                <tr>
                  <td>Selected 25 still in top 25</td>
                  <td className="num">{pct(c.ai_ablation.base.selection_overlap, 0)}</td>
                  <td className="num">{pct(c.ai_ablation.new.selection_overlap, 0)}</td>
                </tr>
                <tr>
                  <td>Mean rank shift of the 50</td>
                  <td className="num">{c.ai_ablation.base.mean_abs_rank_shift.toFixed(1)}</td>
                  <td className="num">{c.ai_ablation.new.mean_abs_rank_shift.toFixed(1)}</td>
                </tr>
                <tr>
                  <td>Candidates that need the AI witness to reach relevance 40</td>
                  <td className="num">{c.ai_ablation.base.falls_below_min_relevance}</td>
                  <td className="num">{c.ai_ablation.new.falls_below_min_relevance}</td>
                </tr>
              </tbody>
            </table>
          </>
        )}
        <p className="help">
          The recalibration is a monotone rescaling (rank agreement {c.semantic_rank_agreement}): the model prefers the same notices, but its influence is now spread across the full range instead of lifting almost every notice by a similar amount.
        </p>
      </div>
    </section>
  );
}

function RetentionChart({ histogram, runs }: { histogram: Record<string, number>; runs: number }) {
  const keys = Array.from({ length: 11 }, (_, i) => String(i));
  const max = Math.max(1, ...keys.map((k) => histogram[k] ?? 0));
  const w = 440;
  const h = 170;
  const base = h - 36;
  const bw = (w - 40) / keys.length;
  return (
    <svg className="chart" viewBox={`0 0 ${w} ${h}`} style={{ maxWidth: w, margin: "0 auto" }} role="img" aria-label="Distribution of how many of the baseline top-10 records stay in the top 10 under weight perturbation">
      <line className="axis" x1={30} y1={base} x2={w - 6} y2={base} />
      {keys.map((k, i) => {
        const v = histogram[k] ?? 0;
        const bh = ((base - 20) * v) / max;
        const x = 32 + i * bw;
        return (
          <g key={k}>
            <rect className="bar" x={x + 3} y={base - bh} width={bw - 6} height={bh} rx={1}>
              <title>{`${k} of 10 retained in ${v} of ${runs} runs`}</title>
            </rect>
            {v > 0 && (
              <text x={x + bw / 2} y={base - 4 - bh} textAnchor="middle" className="tick">
                {v}
              </text>
            )}
            <text x={x + bw / 2} y={base + 14} textAnchor="middle" className="tick">
              {k}
            </text>
          </g>
        );
      })}
      <text x={w / 2} y={h - 2} textAnchor="middle">
        baseline top-10 records still in the top 10 (per market and run)
      </text>
    </svg>
  );
}

const CHAPTERS = [
  { id: "ch-relevance", no: "01", title: "Relevance" },
  { id: "ch-opportunity", no: "02", title: "Opportunity" },
  { id: "ch-confidence", no: "03", title: "Confidence" },
  { id: "ch-versioning", no: "04", title: "Versioning v1.0.0 → v1.1.0" },
  { id: "ch-robustness", no: "05", title: "Robustness" },
  { id: "ch-whatif", no: "06", title: "What-if" },
  { id: "ch-config", no: "07", title: "Configuration" },
];

function Chapter({ id, no, title, lede, children }: { id: string; no: string; title: string; lede?: ReactNode; children: ReactNode }) {
  const ok = useMotionOK();
  return (
    <motion.section id={id} className="chapter" initial={ok ? { opacity: 0, y: 12 } : false} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.12 }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}>
      <header className="chapter-head">
        <span className="sec-no mono">05.{no}</span>
        <h2>{title}</h2>
      </header>
      {lede && <p className="chapter-lede">{lede}</p>}
      {children}
    </motion.section>
  );
}

function Toc() {
  const [active, setActive] = useState(CHAPTERS[0].id);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(h > 0 ? Math.min(1, window.scrollY / h) : 0);
      let cur = CHAPTERS[0].id;
      for (const c of CHAPTERS) {
        const el = document.getElementById(c.id);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.35) cur = c.id;
      }
      setActive(cur);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <nav className="toc" aria-label="Chapters">
      <div className="toc-progress" aria-hidden="true">
        <i style={{ transform: `scaleY(${progress})` }} />
      </div>
      <ol>
        {CHAPTERS.map((c) => (
          <li key={c.id}>
            <a href={`#${c.id}`} className={active === c.id ? "on" : ""} aria-current={active === c.id ? "true" : undefined}>
              <span className="mono">{c.no}</span> {c.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export default function MethodPage() {
  useTitle("Method");
  const { meta } = useApp();
  const ok = useMotionOK();
  const [cfg, setCfg] = useState<ConfigResponse | null>(null);
  const [validation, setValidation] = useState<{ sensitivity: Sensitivity | null; ablation: Ablation | null; config_comparison: Comparison | null } | null>(null);
  const [detail, setDetail] = useState<ComparisonDetail | null>(null);
  const [dist, setDist] = useState<{ kendall_tau: Record<string, number[]>; summary: { mean: number; p5: number; p50: number; p95: number } } | null>(null);
  const [assumptions, setAssumptions] = useState<string[] | null>(null);
  const [records, setRecords] = useState<RecordFull[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exps, setExps] = useState<Record<string, number> | null>(null);
  const history = useRef<Record<string, number[]>>({});

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      api<ConfigResponse>("/api/config"),
      api<{ sensitivity: Sensitivity | null; ablation: Ablation | null; config_comparison: Comparison | null }>("/api/validation"),
      api<{ items: string[] }>("/api/assumptions"),
      api<{ records: RecordFull[] }>("/api/export?format=json&scope=deliverable"),
    ])
      .then(([c, v, a, r]) => {
        setCfg(c);
        setExps({ ...c.parsed.opportunity.exponents });
        setValidation(v);
        setAssumptions(a.items);
        setRecords(r.records);
      })
      .catch((e: Error) => setError(e.message));
    api<ComparisonDetail>("/api/config/comparison-detail")
      .then(setDetail)
      .catch(() => setDetail(null));
    api<{ kendall_tau: Record<string, number[]>; summary: { mean: number; p5: number; p50: number; p95: number } }>("/api/sensitivity/distribution")
      .then(setDist)
      .catch(() => setDist(null));
  }, []);
  useEffect(load, [load]);

  const whatIf = useMemo(() => {
    if (!records || !exps || !cfg) return null;
    const total = Object.values(exps).reduce((s, v) => s + v, 0) || 1;
    const norm = Object.fromEntries(Object.entries(exps).map(([k, v]) => [k, v / total]));
    const floor = cfg.parsed.opportunity.floor ?? 0.01;
    const scoreFor = (r: RecordFull, weights: Record<string, number>) => {
      const f = r.assessment!.breakdown.factors;
      if (f.relevance <= 0) return 0;
      return 100 * Object.entries(weights).reduce((p, [k, e]) => p * Math.max(f[k as keyof typeof f], floor) ** e, 1);
    };
    const configured = cfg.parsed.opportunity.exponents;
    const out: Record<string, { id: string; title: string; o: number; base: number; rank: number }[]> = {};
    let changed = 0;
    for (const m of ["DE", "IN"]) {
      const list = records.filter((r) => r.market === m);
      const baseOrder = list.map((r) => ({ id: r.id, v: scoreFor(r, configured) })).sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : 1));
      const baseRank = Object.fromEntries(baseOrder.map((x, i) => [x.id, i + 1]));
      out[m] = list
        .map((r) => ({ id: r.id, title: r.facts.title_original, o: scoreFor(r, norm), base: baseRank[r.id], rank: 0 }))
        .sort((a, b) => b.o - a.o || (a.id < b.id ? -1 : 1))
        .map((x, i) => ({ ...x, rank: i + 1 }));
      changed += out[m].filter((x) => x.rank !== x.base).length;
    }
    for (const m of ["DE", "IN"])
      for (const x of out[m]) {
        const h = (history.current[x.id] ??= []);
        if (h[h.length - 1] !== x.rank) h.push(x.rank);
        if (h.length > 16) h.shift();
      }
    return { norm, lists: out, changed };
  }, [records, exps, cfg]);

  if (error)
    return (
      <div className="page">
        <ErrorState message={error} onRetry={load} />
      </div>
    );

  const p = cfg?.parsed;
  const sens = validation?.sensitivity;
  const abl = validation?.ablation;
  return (
    <div className="page">
      <SheetHead no="05 / METHOD" title="Method" purpose="AI proposes, the gate verifies, the formula decides. Every number below comes from the active configuration and the validation reports; the playgrounds are previews and never change the config." />
      <div className="paper">
        <Toc />
        <div className="paper-body">
          <Chapter id="ch-relevance" no="01" title="Relevance" lede={<>Does this project need formwork? Three independent witnesses, combined so that any one of them can carry the case, and the AI witness capped so it never can on its own.</>}>
            <section className="panel">
              <div className="formula" data-testid="formula">
                <div className="help">
                  <abbr title="Relevance, 0-100">R</abbr>: noisy-OR of three witnesses, maximum within each family, AI witness capped at {p?.relevance.witness_semantic.cap ?? "0.40"}.
                </div>
                <Suspense fallback={<div className="skeleton" style={{ height: 40 }} />}>
                  <Tex expr={relevanceTex(cfg)} />
                </Suspense>
              </div>
            </section>
            <div className="g2">
              <Panel title="Noisy-OR playground" right={<span className="whatif-note">Preview only</span>}>
                <p className="help" style={{ marginTop: 0 }}>Each witness says how likely the notice needs formwork. Relevance is the chance that at least one of them is right. Defaults are the top record's witnesses.</p>
                {p ? <NoisyOrPlayground cap={p.relevance.witness_semantic.cap} /> : <div className="skeleton" style={{ height: 120 }} />}
              </Panel>
              <Panel title="Witness weights in config">
                {p ? (
                  <table className="kv">
                    <tbody>
                      {Object.entries(p.relevance.witness_category.cpv_weights).map(([k, v]) => (
                        <tr key={k}>
                          <td>category · {k.replace(/_/g, " ")}</td>
                          <td className="num">{v.weight}</td>
                        </tr>
                      ))}
                      {Object.entries(p.relevance.witness_keyword.families).map(([k, v]) => (
                        <tr key={k}>
                          <td>keyword · {k}</td>
                          <td className="num">{v.weight}</td>
                        </tr>
                      ))}
                      <tr>
                        <td>semantic · cap</td>
                        <td className="num">{p.relevance.witness_semantic.cap}</td>
                      </tr>
                    </tbody>
                  </table>
                ) : (
                  <div className="skeleton" style={{ height: 120 }} />
                )}
              </Panel>
            </div>
          </Chapter>

          <Chapter id="ch-opportunity" no="02" title="Opportunity" lede={<>Is it worth chasing now? A weighted product, so a single weak factor pulls the score down the way it does in sales.</>}>
            <section className="panel">
              <div className="formula">
                <Suspense fallback={<div className="skeleton" style={{ height: 40 }} />}>
                  <Tex expr={p ? String.raw`O = 100 \cdot r^{${p.opportunity.exponents.relevance}} \cdot S^{${p.opportunity.exponents.size_fit}} \cdot T^{${p.opportunity.exponents.timing}} \cdot A^{${p.opportunity.exponents.actionability}}, \qquad T = w_{\text{stage}} \cdot 0.5^{\,\text{age}/h_{\text{stage}}}` : "O"} />
                </Suspense>
              </div>
            </section>
            <Panel title="Weighted product vs weighted sum">{records && p ? <ProductVsSum records={records} exponents={p.opportunity.exponents} /> : <div className="skeleton" style={{ height: 90 }} />}</Panel>
          </Chapter>

          <Chapter id="ch-confidence" no="03" title="Confidence" lede={<>How much of the evidence is there, and do the witnesses agree? Confidence never changes a rank; it tells the reader how much to trust it.</>}>
            <section className="panel">
              <div className="formula">
                <Suspense fallback={<div className="skeleton" style={{ height: 40 }} />}>
                  <Tex expr={String.raw`C = \underbrace{\textstyle\sum_i \omega_i \cdot \mathbb{1}[\text{input}_i \text{ present}]}_{\text{coverage}} \times \underbrace{\text{share of witnesses agreeing with the majority}}_{\text{agreement}}`} />
                </Suspense>
                {p && (
                  <div className="help">
                    Coverage weights: {Object.entries(p.confidence.coverage_weights).map(([k, v]) => `${k.replace("_", " ")} ${v}`).join(" · ")}. Bands: high ≥ {p.confidence.bands.high}, medium ≥ {p.confidence.bands.medium}.
                  </div>
                )}
              </div>
            </section>
          </Chapter>

          <Chapter id="ch-versioning" no="04" title="Versioning v1.0.0 → v1.1.0" lede={<>Only the two semantic anchors changed, to the corpus 10th and 90th percentiles. Toggle the histogram to watch the AI witness spread out.</>}>
            {validation?.config_comparison && <ComparisonPanel c={validation.config_comparison} detail={detail} />}
          </Chapter>

          <Chapter id="ch-robustness" no="05" title="Robustness" lede={<>Perturb every weight by ±20 % a thousand times, or remove a component entirely, and see how much the ranking moves.</>}>
            <Panel title="Weight sensitivity" right={<span className="help">Monte Carlo · seed {sens?.seed ?? 42}</span>} testid="sensitivity">
              {sens ? (
                <>
                  <p className="help" style={{ marginTop: 0 }}>
                    {sens.runs} runs: {sens.perturbation}
                  </p>
                  <div className="subhead" style={{ marginTop: 0 }}>
                    Every Kendall <abbr title="Kendall tau: rank agreement between two orderings, 1 = identical">τ</abbr> against the baseline ranking ({dist ? `${dist.kendall_tau.DE.length + dist.kendall_tau.IN.length} values, both markets` : "loading"})
                  </div>
                  {dist ? <TauDots values={[...dist.kendall_tau.DE, ...dist.kendall_tau.IN]} summary={dist.summary} /> : <div className="skeleton" style={{ height: 150 }} />}
                  <p className="help">Each dot is one market in one run, regenerated with the same code and seed; the summary matches reports/sensitivity.json exactly (mean {sens.kendall_tau.mean.toFixed(3)}, 5th to 95th percentile {sens.kendall_tau.p5.toFixed(3)} to {sens.kendall_tau.p95.toFixed(3)}).</p>
                  <div className="g2">
                    <RetentionChart histogram={sens.top10_retention.histogram} runs={sens.runs * 2} />
                    <table className="kv">
                      <tbody>
                        <tr>
                          <th>Mean Kendall τ vs baseline ranking</th>
                          <td className="num">
                            {sens.kendall_tau.mean.toFixed(3)} (5th-95th percentile {sens.kendall_tau.p5.toFixed(3)} to {sens.kendall_tau.p95.toFixed(3)})
                          </td>
                        </tr>
                        <tr>
                          <th>Mean top-10 retention</th>
                          <td className="num">{sens.top10_retention.mean.toFixed(2)} of 10</td>
                        </tr>
                        {Object.entries(sens.per_market).map(([m, v]) => (
                          <tr key={m}>
                            <th>{m}</th>
                            <td className="num">
                              τ {v.kendall_tau_mean.toFixed(3)}, top-10 retention {v.top10_retention_mean.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : validation ? (
                <div className="help">No sensitivity report yet. Run 'radar sensitivity'.</div>
              ) : (
                <div className="skeleton" style={{ width: "50%" }} />
              )}
            </Panel>
            <Panel title="Ablation" right={<span className="help">what each component contributes</span>} testid="ablation">
              {abl ? (
                <>
                  <div className="op-bars">
                    {abl.variants.map((v, i) => (
                      <div className="op-bar" key={v.name}>
                        <span>{v.label}</span>
                        <span className="track" title={`${(v.selection_overlap * 100).toFixed(0)}% of the selected 25 stay in the top 25`}>
                          <motion.i className="abl" style={{ width: `${v.selection_overlap * 100}%` }} initial={ok ? { scaleX: 0 } : false} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.7, delay: ok ? i * 0.15 : 0, ease: [0.2, 0.8, 0.2, 1] }} />
                        </span>
                        <span className="v">{(v.selection_overlap * 100).toFixed(0)}% kept</span>
                      </div>
                    ))}
                  </div>
                  <p className="pull">Timing drives the ranking; AI refines it.</p>
                  <table className="kv">
                    <thead>
                      <tr>
                        <th>Variant</th>
                        <th className="num">Kendall τ</th>
                        <th className="num">Top-10 overlap</th>
                        <th className="num">Same 25+25 selected</th>
                        <th className="num">Mean rank shift</th>
                      </tr>
                    </thead>
                    <tbody>
                      {abl.variants.map((v) => (
                        <tr key={v.name}>
                          <td>{v.label}</td>
                          <td className="num">{v.kendall_tau.toFixed(3)}</td>
                          <td className="num">{v.top10_overlap.toFixed(1)}</td>
                          <td className="num">{(v.selection_overlap * 100).toFixed(0)}%</td>
                          <td className="num">{v.mean_abs_rank_shift.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : validation ? (
                <div className="help">No ablation report yet. Run 'radar ablation'.</div>
              ) : (
                <div className="skeleton" style={{ width: "50%" }} />
              )}
            </Panel>
          </Chapter>

          <Chapter id="ch-whatif" no="06" title="What-if" lede={<>Move an exponent and the 50 records re-rank live. Exponents are renormalised to sum to 1; the frozen config v{cfg?.version} is never altered from the interface.</>}>
            <section className="panel">
              <div className="panel-head">
                <h2>What-if: opportunity exponents</h2>
                <span className="right whatif-note">Preview only, not saved</span>
              </div>
              <div className="panel-body">
                {!exps || !whatIf ? (
                  <div className="skeleton" style={{ width: "50%" }} />
                ) : (
                  <>
                    <div className="whatif-sliders">
                      {Object.keys(exps).map((k) => (
                        <Slider key={k} label={k.replace("_", " ")} value={exps[k]} min={0.05} max={0.6} step={0.01} onChange={(v) => setExps({ ...exps, [k]: v })} format={() => whatIf.norm[k].toFixed(2)} />
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "10px 0" }}>
                      <button type="button" className="btn small" onClick={() => cfg && setExps({ ...cfg.parsed.opportunity.exponents })}>
                        <RotateCcw size={12} aria-hidden="true" /> Reset to v{cfg?.version}
                      </button>
                      <span className="help" data-testid="whatif-changed">
                        {whatIf.changed} of 50 records change rank within their market
                      </span>
                    </div>
                    <div className="whatif-lists">
                      {(["DE", "IN"] as const).map((m) => (
                        <ol key={m} className="whatif-list" aria-label={`What-if ranking ${m}`} data-testid={`whatif-${m}`}>
                          {whatIf.lists[m].map((x) => (
                            <motion.li key={x.id} layout={ok ? "position" : false} transition={{ type: "spring", stiffness: 380, damping: 34 }} data-id={x.id}>
                              <span className="rk">{x.rank}</span>
                              <span className="tt" title={x.title}>
                                {x.title}
                              </span>
                              <RankSpark ranks={history.current[x.id] ?? [x.rank]} />
                              <span className="o">{x.o.toFixed(1)}</span>
                              <span className={`mv ${x.rank < x.base ? "up" : x.rank > x.base ? "down" : ""}`}>{x.rank === x.base ? "·" : x.rank < x.base ? `▲${x.base - x.rank}` : `▼${x.rank - x.base}`}</span>
                            </motion.li>
                          ))}
                        </ol>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </section>
          </Chapter>

          <Chapter id="ch-config" no="07" title="Configuration" lede={<>The active, hash-locked configuration, its changelog, the sources with their licences, and the assumptions behind the pilot.</>}>
            <section className="panel">
              <div className="panel-head">
                <h2>Active configuration</h2>
                <span className="right mono help" title={cfg?.sha256}>
                  {cfg?.path} · sha256 {cfg?.sha256.slice(0, 16)}
                </span>
              </div>
              {!p ? (
                <div className="panel-body">
                  <div className="skeleton" style={{ width: "60%" }} />
                </div>
              ) : (
                <>
                  <Collapsible title="Show the parameter table" defaultOpen>
                    <table className="kv">
                      <tbody>
                        <tr>
                          <th>As-of date and window</th>
                          <td>
                            {p.as_of}, last {p.window_days} days
                          </td>
                        </tr>
                        <tr>
                          <th>Semantic witness</th>
                          <td className="mono">
                            {p.relevance.witness_semantic.model} @ {p.relevance.witness_semantic.revision.slice(0, 8)}, cap {p.relevance.witness_semantic.cap}, anchors {p.relevance.witness_semantic.s_low} / {p.relevance.witness_semantic.s_high}
                          </td>
                        </tr>
                        <tr>
                          <th>Penalties</th>
                          <td>{Object.entries(p.relevance.penalties).map(([k, v]) => `${k} ${v.weight}`).join(" · ")}</td>
                        </tr>
                        <tr>
                          <th>Opportunity exponents</th>
                          <td>{Object.entries(p.opportunity.exponents).map(([k, v]) => `${k.replace("_", " ")} ${v}`).join(" · ")}</td>
                        </tr>
                        <tr>
                          <th>Timing (weight, half-life)</th>
                          <td>{Object.entries(p.opportunity.timing.stages).map(([k, v]) => `${k.replace("_", " ")} ${v.weight} / ${v.half_life} d`).join(" · ")}</td>
                        </tr>
                        <tr>
                          <th>Actionability</th>
                          <td>
                            contact {Object.entries(p.opportunity.actionability.contact).map(([k, v]) => `${k} ${v}`).join(", ")}; access {Object.entries(p.opportunity.actionability.access).map(([k, v]) => `${k} ${v}`).join(", ")}
                          </td>
                        </tr>
                        <tr>
                          <th>FX</th>
                          <td>
                            {p.fx.source}, {p.fx.date}: 1 EUR = {p.fx.units_per_eur.USD} USD = {p.fx.units_per_eur.INR} INR
                          </td>
                        </tr>
                        <tr>
                          <th>Selection</th>
                          <td>
                            {p.selection.per_market} per market, relevance at least {p.selection.min_relevance}, at most {p.selection.max_per_buyer} per buyer
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </Collapsible>
                  <Collapsible title="Show the YAML file">
                    <YamlView text={cfg?.yaml ?? ""} />
                  </Collapsible>
                  <Collapsible title="Show the configuration changelog">
                    <pre className="yaml">{cfg?.changelog}</pre>
                  </Collapsible>
                </>
              )}
            </section>
            <div className="g2">
              <Panel title="Sources and licences">
                <table className="kv">
                  <thead>
                    <tr>
                      <th>Source</th>
                      <th>Market</th>
                      <th>Licence</th>
                      <th>Last ingest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {meta?.sources.map((s) => (
                      <tr key={s.name}>
                        <td>
                          {s.name === "TED" ? "TED, Tenders Electronic Daily" : "World Bank procurement notices"}
                          <div className="help">{s.attribution}</div>
                        </td>
                        <td>{s.market}</td>
                        <td>
                          <a href={s.licence_url} target="_blank" rel="noreferrer">
                            {s.licence}
                          </a>
                        </td>
                        <td className="help">{dateTime(s.last_ingest)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
              <Panel title="Assumptions">
                {assumptions ? (
                  <ol className="assumptions">
                    {assumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ol>
                ) : (
                  <div className="skeleton" style={{ width: "70%" }} />
                )}
              </Panel>
            </div>
          </Chapter>
        </div>
      </div>
    </div>
  );
}
