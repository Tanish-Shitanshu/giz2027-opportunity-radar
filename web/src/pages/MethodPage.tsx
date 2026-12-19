import katex from "katex";
import "katex/dist/katex.min.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { ErrorState } from "../components/ui";
import { dateTime } from "../format";
import { useApp, useTitle } from "../state";
import type { RecordFull } from "../types";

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

interface Ablation {
  variants: { name: string; label: string; kendall_tau: number; top10_overlap: number; selection_overlap: number; mean_abs_rank_shift: number; biggest_movers: { id: string; title: string; from_rank: number; to_rank: number }[] }[];
}

function Tex({ expr }: { expr: string }) {
  const html = useMemo(() => katex.renderToString(expr, { displayMode: true, throwOnError: false }), [expr]);
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

function relevanceTex(cfg: ConfigResponse | null): string {
  const sem = cfg?.parsed.relevance.witness_semantic;
  const map = sem
    ? String.raw`${sem.cap.toFixed(2)} \cdot \operatorname{clip}\!\left(\tfrac{s - ${sem.s_low}}{${(sem.s_high - sem.s_low).toFixed(4)}}, 0, 1\right)`
    : String.raw`\text{cap} \cdot \operatorname{clip}\!\left(\tfrac{s - s_{\text{low}}}{s_{\text{high}} - s_{\text{low}}}, 0, 1\right)`;
  return String.raw`R = 100 \cdot \left[1 - (1 - w_{\text{cat}})(1 - w_{\text{kw}})(1 - w_{\text{sem}})\right] \cdot (1 - p), \qquad w_{\text{sem}} = ${map}`;
}

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

function ComparisonPanel({ c }: { c: Comparison }) {
  const sw = c.semantic_witness;
  const changes = c.config_changes.filter((d) => d.key !== "version").sort((a, b) => (a.key.endsWith("s_low") ? -1 : b.key.endsWith("s_low") ? 1 : 0));
  return (
    <section className="panel" data-testid="config-comparison">
      <div className="panel-head">
        <h3>Config v{c.base_version} vs v{c.new_version}</h3>
        <span className="right mono help" title={`${c.base_sha256} / ${c.new_sha256}`}>
          {c.base_sha256.slice(0, 8)} / {c.new_sha256.slice(0, 8)}
        </span>
      </div>
      <div className="panel-body">
        <p className="help" style={{ marginTop: 0 }}>
          Same facts, same {c.candidates_compared} gate-passed candidates, same stored similarities. Only these values changed:{" "}
          {changes.map((d) => (
            <span key={d.key} className="mono">
              {d.key.split(".").pop()} {String(d.from)} {"\u2192"} {String(d.to)}{" "}
            </span>
          ))}
          (10th and 90th percentile of similarity across the corpus). The 0.40 cap and every other weight are unchanged.
        </p>
        <table className="kv">
          <thead>
            <tr><th>Semantic (AI) witness</th><th className="num">v{c.base_version}</th><th className="num">v{c.new_version}</th></tr>
          </thead>
          <tbody>
            <tr><td>Median</td><td className="num">{sw.base.median}</td><td className="num">{sw.new.median}</td></tr>
            <tr><td>10th to 90th percentile</td><td className="num">{sw.base.p10} to {sw.base.p90}</td><td className="num">{sw.new.p10} to {sw.new.p90}</td></tr>
            <tr><td>Interquartile range (spread)</td><td className="num">{sw.base.iqr}</td><td className="num">{sw.new.iqr}</td></tr>
            <tr><td>Share at 5% of the cap or less</td><td className="num">{pct(sw.base.share_near_zero)}</td><td className="num">{pct(sw.new.share_near_zero)}</td></tr>
          </tbody>
        </table>
        <div className="subhead">Effect on scores and selection</div>
        <table className="kv">
          <tbody>
            <tr><td>Mean change in relevance</td><td className="num">{c.relevance.mean_change} points</td></tr>
            <tr><td>Candidates crossing relevance 40 (down / up)</td><td className="num">{c.relevance.fell_below_threshold} / {c.relevance.rose_above_threshold}</td></tr>
            <tr><td>Opportunity rank agreement, Kendall tau (DE / IN)</td><td className="num">{c.opportunity_kendall_tau.DE} / {c.opportunity_kendall_tau.IN}</td></tr>
            {Object.entries(c.selection).map(([m, s]) => (
              <tr key={m}><td>{m}: selected records kept / entered / left</td><td className="num">{s.kept} / {s.entered.length} / {s.left.length}</td></tr>
            ))}
            <tr><td>Rank shift of the {c.rank_shift_of_kept.kept} kept records (mean, unchanged)</td><td className="num">{c.rank_shift_of_kept.mean_abs}, {c.rank_shift_of_kept.unchanged}</td></tr>
          </tbody>
        </table>
        {c.rank_shift_of_kept.biggest.length > 0 && (
          <table className="kv" style={{ marginTop: 6 }}>
            <thead><tr><th>Biggest rank moves</th><th className="num">v{c.base_version}</th><th className="num">v{c.new_version}</th></tr></thead>
            <tbody>
              {c.rank_shift_of_kept.biggest.map((m) => (
                <tr key={m.id}><td>{m.id.slice(0, 2)} · {m.title.slice(0, 50)}</td><td className="num">{m.rank_v1_0}</td><td className="num">{m.rank_v1_1}</td></tr>
              ))}
              {Object.values(c.selection).flatMap((s) => [
                ...s.entered.map((e) => (
                  <tr key={`in-${e.id}`}><td>{e.id.slice(0, 2)} · {e.title.slice(0, 50)}</td><td className="num">not selected</td><td className="num">{e.rank}</td></tr>
                )),
                ...s.left.map((e) => (
                  <tr key={`out-${e.id}`}><td>{e.id.slice(0, 2)} · {e.title.slice(0, 50)}</td><td className="num">{e.rank_v1_0}</td><td className="num">not selected</td></tr>
                )),
              ])}
            </tbody>
          </table>
        )}
        {c.ai_ablation.base && c.ai_ablation.new && (
          <>
            <div className="subhead">AI ablation under each version</div>
            <table className="kv">
              <thead><tr><th>Relevance without the AI witness</th><th className="num">v{c.base_version}</th><th className="num">v{c.new_version}</th></tr></thead>
              <tbody>
                <tr><td>Kendall tau vs full model</td><td className="num">{c.ai_ablation.base.kendall_tau.toFixed(3)}</td><td className="num">{c.ai_ablation.new.kendall_tau.toFixed(3)}</td></tr>
                <tr><td>Selected 25 still in top 25</td><td className="num">{pct(c.ai_ablation.base.selection_overlap, 0)}</td><td className="num">{pct(c.ai_ablation.new.selection_overlap, 0)}</td></tr>
                <tr><td>Mean rank shift of the 50</td><td className="num">{c.ai_ablation.base.mean_abs_rank_shift.toFixed(1)}</td><td className="num">{c.ai_ablation.new.mean_abs_rank_shift.toFixed(1)}</td></tr>
                <tr><td>Candidates that need the AI witness to reach relevance 40</td><td className="num">{c.ai_ablation.base.falls_below_min_relevance}</td><td className="num">{c.ai_ablation.new.falls_below_min_relevance}</td></tr>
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
  const h = 190;
  const base = h - 40;
  const bw = (w - 40) / keys.length;
  return (
    <svg className="chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Distribution of how many of the baseline top-10 records stay in the top 10 under weight perturbation">
      <line className="axis" x1={30} y1={base} x2={w - 6} y2={base} />
      {keys.map((k, i) => {
        const v = histogram[k] ?? 0;
        const bh = ((base - 24) * v) / max;
        const x = 32 + i * bw;
        return (
          <g key={k}>
            <rect className="bar" x={x + 3} y={base - bh} width={bw - 6} height={bh} rx={2}>
              <title>{`${k} of 10 retained in ${v} of ${runs} runs`}</title>
            </rect>
            {v > 0 && (
              <text x={x + bw / 2} y={base - 4 - bh} textAnchor="middle">
                {v}
              </text>
            )}
            <text x={x + bw / 2} y={base + 14} textAnchor="middle">
              {k}
            </text>
          </g>
        );
      })}
      <text x={w / 2} y={h - 4} textAnchor="middle">baseline top-10 records still in the top 10 (per market and run)</text>
    </svg>
  );
}

export default function MethodPage() {
  useTitle("Method");
  const { meta } = useApp();
  const [cfg, setCfg] = useState<ConfigResponse | null>(null);
  const [validation, setValidation] = useState<{ sensitivity: Sensitivity | null; ablation: Ablation | null; config_comparison: Comparison | null } | null>(null);
  const [assumptions, setAssumptions] = useState<string[] | null>(null);
  const [records, setRecords] = useState<RecordFull[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exps, setExps] = useState<Record<string, number> | null>(null);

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
  }, []);
  useEffect(load, [load]);

  const whatIf = useMemo(() => {
    if (!records || !exps || !cfg) return null;
    const total = Object.values(exps).reduce((s, v) => s + v, 0) || 1;
    const norm = Object.fromEntries(Object.entries(exps).map(([k, v]) => [k, v / total]));
    const rank = (o: (r: RecordFull) => number) => {
      const out: Record<string, number> = {};
      for (const m of ["DE", "IN"]) {
        records
          .filter((r) => r.market === m)
          .map((r) => ({ id: r.id, v: o(r) }))
          .sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : 1))
          .forEach((x, i) => (out[x.id] = i + 1));
      }
      return out;
    };
    const scoreFor = (r: RecordFull, weights: Record<string, number>) => {
      const f = r.assessment!.breakdown.factors;
      if (f.relevance <= 0) return 0;
      return 100 * Object.entries(weights).reduce((p, [k, e]) => p * Math.max(f[k as keyof typeof f], 0.01) ** e, 1);
    };
    const configured = cfg.parsed.opportunity.exponents;
    const base = rank((r) => scoreFor(r, configured));
    const scoreWith = (r: RecordFull) => scoreFor(r, norm);
    const next = rank(scoreWith);
    const moves = records
      .map((r) => ({ id: r.id, market: r.market, title: r.facts.title_original, from: base[r.id], to: next[r.id], o: scoreWith(r) }))
      .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from) || a.from - b.from);
    const changed = moves.filter((m) => m.from !== m.to).length;
    return { norm, moves: moves.slice(0, 8), changed };
  }, [records, exps, cfg]);

  if (error) return <div className="page"><ErrorState message={error} onRetry={load} /></div>;

  const p = cfg?.parsed;
  return (
    <div className="page">
      <div className="page-head">
        <h2>Method</h2>
        <p>AI proposes, the gate verifies, the formula decides. Every number below comes from the active configuration and the validation reports.</p>
      </div>

      <div className="cols-2">
        <div className="stack">
          <section className="panel">
            <div className="panel-head"><h3>Scoring formulas</h3><span className="right mono help">config v{cfg?.version ?? "…"}</span></div>
            <div className="formula" data-testid="formula">
              <div className="help">Relevance: does this project need formwork? Noisy-OR of three witnesses, maximum within each family, AI witness capped at 0.40.</div>
              <Tex expr={relevanceTex(cfg)} />
              <div className="help">Opportunity: is it worth chasing now? Weighted product, so one weak factor pulls the score down.</div>
              <Tex expr={String.raw`O = 100 \cdot r^{0.35} \cdot S^{0.20} \cdot T^{0.30} \cdot A^{0.15}, \qquad T = w_{\text{stage}} \cdot 0.5^{\,\text{age}/h_{\text{stage}}}`} />
              <div className="help">Confidence: how much of the evidence is there, and do the witnesses agree?</div>
              <Tex expr={String.raw`C = \underbrace{\textstyle\sum_i \omega_i \cdot \mathbb{1}[\text{input}_i \text{ present}]}_{\text{coverage}} \times \underbrace{\text{share of witnesses agreeing with the majority}}_{\text{agreement}}`} />
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Active configuration</h3><span className="right mono help" title={cfg?.sha256}>{cfg?.path} · sha256 {cfg?.sha256.slice(0, 16)}</span></div>
            <div className="panel-body">
              {!p ? (
                <div className="skeleton" style={{ width: "60%" }} />
              ) : (
                <>
                  <table className="kv">
                    <tbody>
                      <tr><th>As-of date and window</th><td>{p.as_of}, last {p.window_days} days</td></tr>
                      <tr><th>Category weights</th><td>{Object.entries(p.relevance.witness_category.cpv_weights).map(([k, v]) => `${k.replace(/_/g, " ")} ${v.weight}`).join(" · ")} · World Bank works {p.relevance.witness_category.wb_works_weight}</td></tr>
                      <tr><th>Keyword families</th><td>{Object.entries(p.relevance.witness_keyword.families).map(([k, v]) => `${k} ${v.weight}`).join(" · ")}</td></tr>
                      <tr><th>Semantic witness</th><td className="mono">{p.relevance.witness_semantic.model} @ {p.relevance.witness_semantic.revision.slice(0, 8)}, cap {p.relevance.witness_semantic.cap}</td></tr>
                      <tr><th>Penalties</th><td>{Object.entries(p.relevance.penalties).map(([k, v]) => `${k} ${v.weight}`).join(" · ")}</td></tr>
                      <tr><th>Opportunity exponents</th><td>{Object.entries(p.opportunity.exponents).map(([k, v]) => `${k.replace("_", " ")} ${v}`).join(" · ")}</td></tr>
                      <tr><th>Timing (weight, half-life)</th><td>{Object.entries(p.opportunity.timing.stages).map(([k, v]) => `${k.replace("_", " ")} ${v.weight} / ${v.half_life} d`).join(" · ")}</td></tr>
                      <tr><th>Actionability</th><td>contact {Object.entries(p.opportunity.actionability.contact).map(([k, v]) => `${k} ${v}`).join(", ")}; access {Object.entries(p.opportunity.actionability.access).map(([k, v]) => `${k} ${v}`).join(", ")}</td></tr>
                      <tr><th>Confidence coverage</th><td>{Object.entries(p.confidence.coverage_weights).map(([k, v]) => `${k.replace("_", " ")} ${v}`).join(" · ")}</td></tr>
                      <tr><th>FX</th><td>{p.fx.source}, {p.fx.date}: 1 EUR = {p.fx.units_per_eur.USD} USD = {p.fx.units_per_eur.INR} INR</td></tr>
                      <tr><th>Selection</th><td>{p.selection.per_market} per market, relevance at least {p.selection.min_relevance}, at most {p.selection.max_per_buyer} per buyer</td></tr>
                    </tbody>
                  </table>
                  <details className="expand" style={{ marginTop: 10 }}>
                    <summary>Show the YAML file</summary>
                    <pre className="yaml">{cfg?.yaml}</pre>
                  </details>
                  <details className="expand">
                    <summary>Show the configuration changelog</summary>
                    <pre className="yaml">{cfg?.changelog}</pre>
                  </details>
                </>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>What-if: opportunity exponents</h3><span className="right whatif-note">Preview only, not saved</span></div>
            <div className="panel-body">
              {!exps || !whatIf ? (
                <div className="skeleton" style={{ width: "50%" }} />
              ) : (
                <>
                  <p className="help" style={{ marginTop: 0 }}>Move a slider to see how the ranking of the 50 records would change. Exponents are renormalised to sum to 1. The frozen config v{cfg?.version} is never altered from the interface.</p>
                  {Object.keys(exps).map((k) => (
                    <div className="slider-row" key={k}>
                      <label htmlFor={`exp-${k}`}>{k.replace("_", " ")}</label>
                      <input id={`exp-${k}`} type="range" min={0.05} max={0.6} step={0.01} value={exps[k]} onChange={(e) => setExps({ ...exps, [k]: Number(e.target.value) })} />
                      <span className="num mono">{whatIf.norm[k].toFixed(2)}</span>
                    </div>
                  ))}
                  <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "8px 0" }}>
                    <button type="button" className="btn small" onClick={() => cfg && setExps({ ...cfg.parsed.opportunity.exponents })}>Reset to config</button>
                    <span className="help" data-testid="whatif-changed">{whatIf.changed} of 50 records change rank within their market</span>
                  </div>
                  <table className="kv">
                    <thead><tr><th>Record</th><th className="num">Rank now</th><th className="num">What-if rank</th></tr></thead>
                    <tbody>
                      {whatIf.moves.map((m) => (
                        <tr key={m.id}><td>{m.market} · {m.title.slice(0, 54)}</td><td className="num">{m.from}</td><td className="num">{m.to}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          </section>
        </div>

        <div className="stack">
          {validation?.config_comparison && <ComparisonPanel c={validation.config_comparison} />}
          <section className="panel">
            <div className="panel-head"><h3>Weight sensitivity</h3><span className="right help">Monte Carlo</span></div>
            <div className="panel-body" data-testid="sensitivity">
              {validation?.sensitivity ? (
                <>
                  <p className="help" style={{ marginTop: 0 }}>{validation.sensitivity.runs} runs (seed {validation.sensitivity.seed}): {validation.sensitivity.perturbation}</p>
                  <RetentionChart histogram={validation.sensitivity.top10_retention.histogram} runs={validation.sensitivity.runs * 2} />
                  <table className="kv" style={{ marginTop: 8 }}>
                    <tbody>
                      <tr><th>Mean Kendall tau vs baseline ranking</th><td className="num">{validation.sensitivity.kendall_tau.mean.toFixed(3)} (5th-95th percentile {validation.sensitivity.kendall_tau.p5.toFixed(3)} to {validation.sensitivity.kendall_tau.p95.toFixed(3)})</td></tr>
                      <tr><th>Mean top-10 retention</th><td className="num">{validation.sensitivity.top10_retention.mean.toFixed(2)} of 10</td></tr>
                      {Object.entries(validation.sensitivity.per_market).map(([m, v]) => (
                        <tr key={m}><th>{m}</th><td className="num">tau {v.kendall_tau_mean.toFixed(3)}, top-10 retention {v.top10_retention_mean.toFixed(2)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : validation ? (
                <div className="help">No sensitivity report yet. Run 'radar sensitivity'.</div>
              ) : (
                <div className="skeleton" style={{ width: "50%" }} />
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Ablation</h3><span className="right help">What each component contributes</span></div>
            <div className="panel-body" data-testid="ablation">
              {validation?.ablation ? (
                <table className="kv">
                  <thead><tr><th>Variant</th><th className="num">Kendall tau</th><th className="num">Top-10 overlap</th><th className="num">Same 25+25 selected</th><th className="num">Mean rank shift</th></tr></thead>
                  <tbody>
                    {validation.ablation.variants.map((v) => (
                      <tr key={v.name}>
                        <td title={v.biggest_movers.map((m) => `${m.title.slice(0, 40)}: ${m.from_rank} -> ${m.to_rank}`).join("\n")}>{v.label}</td>
                        <td className="num">{v.kendall_tau.toFixed(3)}</td>
                        <td className="num">{v.top10_overlap.toFixed(1)}</td>
                        <td className="num">{(v.selection_overlap * 100).toFixed(0)}%</td>
                        <td className="num">{v.mean_abs_rank_shift.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : validation ? (
                <div className="help">No ablation report yet. Run 'radar ablation'.</div>
              ) : (
                <div className="skeleton" style={{ width: "50%" }} />
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Sources and licences</h3></div>
            <div className="panel-body">
              <table className="kv">
                <thead><tr><th>Source</th><th>Market</th><th>Licence</th><th>Last ingest</th></tr></thead>
                <tbody>
                  {meta?.sources.map((s) => (
                    <tr key={s.name}>
                      <td>{s.name === "TED" ? "TED, Tenders Electronic Daily" : "World Bank procurement notices"}<div className="help">{s.attribution}</div></td>
                      <td>{s.market}</td>
                      <td><a href={s.licence_url} target="_blank" rel="noreferrer">{s.licence}</a></td>
                      <td className="help">{dateTime(s.last_ingest)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Assumptions</h3></div>
            <div className="panel-body">
              {assumptions ? (
                <ol style={{ margin: 0, paddingLeft: 18 }}>
                  {assumptions.map((a, i) => (
                    <li key={i} style={{ marginBottom: 6 }}>{a}</li>
                  ))}
                </ol>
              ) : (
                <div className="skeleton" style={{ width: "70%" }} />
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
