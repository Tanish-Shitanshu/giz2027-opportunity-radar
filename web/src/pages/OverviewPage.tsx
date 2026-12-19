import { ArrowRight, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { CountUp } from "../components/CountUp";
import Funnel from "../components/Funnel";
import HowItWorks from "../components/HowItWorks";
import Scope, { ScopeLegend } from "../components/Scope";
import { DotStrip, StackBar } from "../components/charts/Small";
import { ErrorState } from "../components/ui";
import { dateShort } from "../format";
import { useMotionOK } from "../hooks/motion";
import { useApp, useTitle } from "../state";
import type { RecordDetail, Summary } from "../types";

const int = (v: number) => new Intl.NumberFormat("en-GB").format(Math.round(v));

export default function OverviewPage() {
  useTitle("Overview");
  const navigate = useNavigate();
  const ok = useMotionOK();
  const { overview, meta } = useApp();
  const [rows, setRows] = useState<Summary[] | null>(null);
  const [top, setTop] = useState<RecordDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<{ items: Summary[] }>("/api/records?scope=deliverable&sort=opportunity&dir=desc")
      .then((d) => {
        setRows(d.items);
        return api<RecordDetail>(`/api/records/${encodeURIComponent(d.items[0].id)}`);
      })
      .then(setTop)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const segments = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.segment ?? "Unclassified"))).sort(), [rows]);
  const open = (id: string) => navigate(`/records/${encodeURIComponent(id)}`, { state: { fromList: true } });

  const o = overview;
  const tests = o?.tests.available ? o.tests.total : null;
  const testsFailing = o?.tests.failed ?? 0;
  const sbr = o?.scored_but_rejected ?? [];
  const scoredNote = o
    ? `${int(o.scored)} notices received scores: the formula runs on every candidate with a quotable sentence. ${sbr.length ? `${sbr.map((x) => `${x.id} (${x.failed.map((c) => c.split("_")[0]).join(", ")})`).join(", ")} was scored and then rejected by the gate, so it never entered selection. ` : ""}${int(o.gate_passed)} passed the gate.`
    : "";
  const kpis = o
    ? [
        { id: "cand", value: o.funnel.find((b) => b.key === "candidates")?.count ?? 0, fmt: int, label: "notices through the gate", hint: `${int(o.gate_passed)} passed · ${int(-(o.funnel.find((b) => b.key === "gate")?.count ?? 0))} rejected`, title: scoredNote, to: "/audit" },
        { id: "ver", value: o.verified.offline, fmt: (v: number) => `${Math.round(v)}/${o.verified.total}`, label: "verified, offline + live", hint: `live ${o.verified.live}/${o.verified.total} · checked ${dateShort(o.verified.last_live_check)}`, to: "/audit" },
        ...(o.redteam
          ? [
              { id: "rt", value: o.redteam.rejected, fmt: (v: number) => `${Math.round(v)}/${o.redteam!.mutations}`, label: "fake quotes rejected", hint: `10 attack types · ${o.redteam.false_rejections} of ${o.redteam.genuine} genuine rejected`, to: "/gate-lab" },
              { id: "fz", value: o.redteam.fuzzy_acceptance_rate * 100, fmt: (v: number) => `${v.toFixed(1)}%`, label: "accepted by fuzzy matching", hint: "partial ratio ≥ 90, the usual shortcut", to: "/gate-lab" },
            ]
          : []),
        ...(o.sensitivity ? [{ id: "tau", value: o.sensitivity.kendall_tau.mean, fmt: (v: number) => `τ ${v.toFixed(3)}`, label: "ranking stability", hint: `${int(o.sensitivity.runs)} runs, every weight ±20%`, to: "/method" }] : []),
        ...(tests !== null ? [{ id: "tests", value: tests, fmt: int, label: testsFailing ? `tests, ${testsFailing} failing` : "tests passing", hint: Object.values(o.tests.suites).map((t) => `${t.counted} ${t.label}`).join(" · "), title: "From the JUnit reports in reports/tests, the same source as the report and slides", to: "/audit" }] : []),
      ]
    : [];

  if (error) return <div className="page"><ErrorState message={error} onRetry={load} /></div>;

  return (
    <div className="overview">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-scope" data-tour="scope">
          <div className="scope-caption" aria-hidden="true">
            <span>
              Scope · <b>{rows?.length ?? "…"}</b> verified records
            </span>
            <span>sweep 8 s · click a blip to open it</span>
          </div>
          {rows ? <Scope rows={rows} segments={segments} onOpen={open} /> : <div className="scope-skeleton" aria-busy="true" />}
          <ScopeLegend />
        </div>
        <div className="hero-copy">
          <div className="kicker on-dark">
            <span className="live-dot ok" aria-hidden="true" /> {meta ? `${meta.records} leads · ${meta.per_market.DE ?? 0} DE · ${meta.per_market.IN ?? 0} IN · last ${meta.window_days} days` : "loading"}
          </div>
          <h1 id="hero-title">
            <motion.span initial={ok ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
              Public construction notices from Germany and India.
            </motion.span>
            <motion.span initial={ok ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: ok ? 0.12 : 0 }}>
              Every fact proven word for word against the source.
            </motion.span>
            <motion.span initial={ok ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: ok ? 0.24 : 0 }}>
              Scored by a versioned formula, not by a chatbot.
            </motion.span>
          </h1>
          <div className="hero-actions">
            <Link className="btn signal" to="/radar">
              Open the radar <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link className="btn on-dark" to={`/gate-lab?record=${encodeURIComponent(rows?.[0]?.id ?? "")}&attack=char_substitution`}>
              <ShieldCheck size={16} aria-hidden="true" /> Watch the gate work
            </Link>
          </div>
          <dl className="hero-facts">
            <div>
              <dt>Sources</dt>
              <dd>TED (EU) · World Bank procurement API</dd>
            </div>
            <div>
              <dt>Scoring</dt>
              <dd className="mono">config v{meta?.config_version} · sha {meta?.config_sha256.slice(0, 8)}</dd>
            </div>
            <div>
              <dt>AI role</dt>
              <dd>one witness, capped at 0.40 of relevance</dd>
            </div>
          </dl>
        </div>
      </section>

      <div className="page">
        <section className="kpi-strip" aria-label="Headline numbers">
          {o
            ? kpis.map((k) => (
                <Link key={k.id} to={k.to} className="kpi-cell" data-testid={`kpi-${k.id}`} title={"title" in k ? (k as { title?: string }).title : undefined}>
                  <span className="kpi-big">
                    <CountUp id={`overview-${k.id}`} value={k.value} format={k.fmt} />
                  </span>
                  <span className="kpi-label">{k.label}</span>
                  <span className="kpi-hint">
                    {k.hint}
                    {"title" in k && k.id === "cand" && <span className="info-dot" aria-hidden="true">i</span>}
                  </span>
                  {"title" in k && k.id === "cand" && <span className="sr-only">{(k as { title?: string }).title}</span>}
                </Link>
              ))
            : Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="kpi-cell" aria-busy="true">
                  <div className="skeleton" style={{ width: "60%", height: 26 }} />
                  <div className="skeleton" style={{ width: "80%", marginTop: 8 }} />
                </div>
              ))}
        </section>

        <section className="block" aria-labelledby="how-title" data-tour="how">
          <div className="block-head">
            <h2 id="how-title">How a lead earns its place</h2>
            <span className="block-note">Real record, real numbers: the top-ranked notice</span>
          </div>
          {top ? <HowItWorks detail={top} /> : <div className="how skeleton-block" aria-busy="true" />}
        </section>

        <section className="block" aria-labelledby="funnel-title" data-tour="funnel">
          <div className="block-head">
            <h2 id="funnel-title">From thousands of notices to 50 leads</h2>
            <span className="block-note">Counted from the shipped files · bar height on a log scale · click a band for details</span>
          </div>
          {o ? <Funnel bands={o.funnel} onSelect={(key) => navigate(`/audit?band=${key}#pipeline`)} /> : <div className="skeleton-block" style={{ height: 230 }} />}
        </section>

        <section className="markets" aria-label="Markets">
          {o &&
            (["DE", "IN"] as const).map((m) => {
              const d = o.markets[m];
              if (!d) return null;
              const topSeg = Object.entries(d.segments).filter(([s]) => s !== "Unclassified").sort((a, b) => b[1] - a[1])[0];
              const line =
                m === "IN"
                  ? `${d.with_cpv === 0 ? "No CPV codes" : `CPV codes on ${d.with_cpv} of ${d.count}`} and ${d.without_value} of ${d.count} without a published value → lower relevance and confidence, reported as found.`
                  : `CPV codes on ${d.with_cpv} of ${d.count} and a published value on ${d.count - d.without_value} of ${d.count}: every input of the formula is present.`;
              return (
                <article key={m} className={`market-card ${m}`} aria-labelledby={`mk-${m}`}>
                  <header>
                    <span className={`mk ${m}`}>{m}</span>
                    <h2 id={`mk-${m}`}>{m === "DE" ? "Germany · TED" : "India · World Bank"}</h2>
                    <span className="mono muted">{d.count} records · {d.bands.high ?? 0} high confidence</span>
                  </header>
                  <div className="market-grid">
                    <div>
                      <div className="mini-label">Opportunity of the {d.count} records</div>
                      <DotStrip values={d.opportunity} color={m === "DE" ? "var(--de)" : "var(--in)"} label={`${m} opportunity scores`} />
                    </div>
                    <div>
                      <div className="mini-label">Stage mix</div>
                      <StackBar counts={d.stages} total={d.count} />
                      <div className="mini-label" style={{ marginTop: 12 }}>Top segment</div>
                      <div className="top-seg">
                        {topSeg ? (
                          <>
                            {topSeg[0]} <b className="num">{topSeg[1]}</b>
                          </>
                        ) : (
                          "-"
                        )}
                      </div>
                    </div>
                  </div>
                  <p className="market-line">{line}</p>
                </article>
              );
            })}
        </section>
      </div>
    </div>
  );
}
