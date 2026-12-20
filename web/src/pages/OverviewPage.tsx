import { ArrowRight, Pause, Play, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import Beeswarm from "../components/Beeswarm";
import FlowFunnel from "../components/FlowFunnel";
import HowItWorks from "../components/HowItWorks";
import { HeroScene, SegmentGlyph } from "../components/LineArt";
import Scope, { ScopeLegend } from "../components/Scope";
import Story from "../components/Story";
import Intro, { shouldPlayIntro } from "../components/Intro";
import { lazy, Suspense } from "react";
import type { StateMarker } from "../components/Globe";
import type { RecordFull } from "../types";

const Globe = lazy(() => import("../components/Globe"));
import { StackBar } from "../components/charts/Small";
import { Abbr, Stat, Tip } from "../components/kit";
import { ErrorState } from "../components/ui";
import { dateShort, score } from "../format";
import { useMotionOK } from "../hooks/motion";
import { useApp, useTitle } from "../state";
import type { RecordDetail, Summary } from "../types";

const int = (v: number) => new Intl.NumberFormat("en-GB").format(Math.round(v));

interface LogLine {
  key: number;
  row: Summary;
}

function ScanLog({ lines, paused, onToggle, staticRows, checks }: { lines: LogLine[]; paused: boolean; onToggle: () => void; staticRows: Summary[] | null; checks: number }) {
  const ok = useMotionOK();
  const fmt = (r: Summary) => `${r.id.replace(/-20\d\d$/, "")} · ${r.stage?.replace("_", " ") ?? "-"} · O ${score(r.opportunity)} · verified ${checks - r.gate_failed.length}/${checks}`;
  const shown = ok ? lines : (staticRows ?? []).slice(0, 8).map((row, i) => ({ key: i, row }));
  return (
    <section className="scanlog" aria-label="Live scan log" data-testid="scan-log">
      <header>
        <span className="label-xs">
          <span className={`live-dot ${ok && !paused ? "ok" : ""}`} aria-hidden="true" /> Scan log
        </span>
        {ok ? (
          <button type="button" className="tool" onClick={onToggle} aria-pressed={paused} aria-label={paused ? "Resume the scan log" : "Pause the scan log"}>
            {paused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
          </button>
        ) : (
          <span className="mono muted">motion reduced: top 8 by O</span>
        )}
      </header>
      <ol aria-live="off">
          {shown.map((l, i) => (
            <motion.li key={l.key} data-id={l.row.id} className={i >= 3 ? "old" : ""} initial={ok ? { y: -8, clipPath: "inset(0 100% 0 0)" } : false} animate={{ y: 0, clipPath: "inset(0 0% 0 0)" }} transition={{ duration: 0.24 }}>
              <Link to={`/records/${encodeURIComponent(l.row.id)}`} state={{ fromList: true }}>
                <span className="caret-mark" aria-hidden="true">
                  ▸
                </span>{" "}
                <span className={`mk-dot ${l.row.market}`} aria-hidden="true" />
                {fmt(l.row)}
              </Link>
            </motion.li>
          ))}
        {ok && shown.length === 0 && <li className="muted">waiting for the sweep…</li>}
      </ol>
      <footer className="mono muted">one line each time the sweep crosses a real record</footer>
    </section>
  );
}

export default function OverviewPage() {
  useTitle("Overview");
  const navigate = useNavigate();
  const ok = useMotionOK();
  const { overview, meta } = useApp();
  const [rows, setRows] = useState<Summary[] | null>(null);
  const [top, setTop] = useState<RecordDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [intro, setIntro] = useState(() => shouldPlayIntro(ok));
  const [introRun] = useState(intro);
  const endIntro = useCallback(() => setIntro(false), []);
  const [regions, setRegions] = useState<{ states: StateMarker[]; unplaced: number; india: number } | null>(null);
  const [globeOff, setGlobeOff] = useState(false);
  const hideGlobe = useCallback(() => setGlobeOff(true), []);
  useEffect(() => {
    api<{ records: RecordFull[] }>("/api/export?format=json&scope=deliverable")
      .then((d) => {
        const by: Record<string, number> = {};
        let unplaced = 0;
        for (const r of d.records.filter((x) => x.market === "DE")) {
          const code = (r.facts.location.region ?? "").slice(0, 3);
          if (code.length === 3) by[code] = (by[code] ?? 0) + 1;
          else unplaced++;
        }
        setRegions({ states: Object.entries(by).map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count), unplaced, india: d.records.filter((x) => x.market === "IN").length });
      })
      .catch(() => setGlobeOff(true));
  }, []);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const seq = useRef(0);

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

  const onCross = useCallback((row: Summary) => {
    if (pausedRef.current) return;
    setLines((ls) => [{ key: ++seq.current, row }, ...ls].slice(0, 8));
  }, []);

  const segments = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.segment ?? "Unclassified"))).sort(), [rows]);
  const open = (id: string) => navigate(`/records/${encodeURIComponent(id)}`, { state: { fromList: true } });
  const checks = meta?.check_codes.length ?? 10;

  const o = overview;
  const tests = o?.tests.available ? o.tests.total : null;
  const testsFailing = o?.tests.failed ?? 0;
  const sbr = o?.scored_but_rejected ?? [];
  const scoredNote = o ? `${int(o.scored)} notices received scores: the formula runs on every candidate with a quotable sentence. ${sbr.length ? `${sbr.map((x) => `${x.id} (${x.failed.map((c) => c.split("_")[0]).join(", ")})`).join(", ")} was scored and then rejected by the gate, so it never entered selection. ` : ""}${int(o.gate_passed)} passed the gate.` : "";

  if (error)
    return (
      <div className="page">
        <ErrorState message={error} onRetry={load} />
      </div>
    );

  return (
    <div className={`overview ${introRun ? "intro-run" : ""}`}>
      {intro && <Intro onDone={endIntro} />}
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-inner">
          <HeroScene className="hero-art" />
          <div className="hero-top">
            <div>
              <div className="tb-no mono">01 / SCAN</div>
              <h1 id="hero-title" className="hero-title">
                Opportunity scan
              </h1>
            </div>
            <dl className="tb-prov" aria-label="Provenance">
              <div>
                <dt>config</dt>
                <dd>v{meta?.config_version ?? "…"}</dd>
              </div>
              <div>
                <dt>sha</dt>
                <dd>{meta?.config_sha256.slice(0, 8) ?? "…"}</dd>
              </div>
              <div>
                <dt>as of</dt>
                <dd>{meta ? dateShort(meta.as_of) : "…"}</dd>
              </div>
              <div>
                <dt>verified</dt>
                <dd className="ok">{o ? `${o.verified.offline}/${o.verified.total}` : "…"}</dd>
              </div>
            </dl>
          </div>
          <div className="hero-grid">
            <div className="hero-scope" data-tour="scope">
              <div className="scope-caption" aria-hidden="true">
                <span>
                  Scope · <b>{rows?.length ?? "…"}</b> verified records
                </span>
                <span>sweep 6 s · hover a blip · click to open</span>
              </div>
              {rows ? <Scope rows={rows} segments={segments} onOpen={open} onCross={onCross} /> : <div className="scope-skeleton" aria-busy="true" />}
              <ScopeLegend />
            </div>
            <div className="hero-side">
              <p className="hero-lede">
                <span>Public construction notices from Germany and India.</span> <span className="em">Every fact proven word for word against the source.</span> <span>Scored by a versioned formula, not by a chatbot.</span>
              </p>
              <div className="hero-actions">
                <Link className="btn signal size-l" to="/radar">
                  Open the radar <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link className="btn size-l" to={`/gate-lab?record=${encodeURIComponent(rows?.[0]?.id ?? "")}&attack=char_substitution`}>
                  <ShieldCheck size={16} aria-hidden="true" /> Watch the gate work
                </Link>
              </div>
              <ScanLog lines={lines} paused={paused} onToggle={() => setPaused((p) => !p)} staticRows={rows} checks={checks} />
            </div>
          </div>
        </div>
      </section>

      <div className="page">
        <section className="kpi-band" aria-label="Headline numbers">
          {o ? (
            <>
              <Stat
                id="cand"
                testid="kpi-cand"
                value={int(o.funnel.find((b) => b.key === "candidates")?.count ?? 0)}
                label="notices through the gate"
                hint={
                  <>
                    {int(o.gate_passed)} passed · {int(-(o.funnel.find((b) => b.key === "gate")?.count ?? 0))} rejected
                    <span className="info-dot" aria-hidden="true">
                      i
                    </span>
                    <span className="sr-only">{scoredNote}</span>
                  </>
                }
                title={scoredNote}
                to="/audit"
                proof="pipeline"
              />
              <Stat id="ver" testid="kpi-ver" value={`${o.verified.offline}/${o.verified.total}`} label="verified, offline + live" hint={`live ${o.verified.live}/${o.verified.total} · checked ${dateShort(o.verified.last_live_check)}`} to="/audit" proof="verification" />
              {o.redteam && <Stat id="rt" testid="kpi-rt" value={`${o.redteam.rejected}/${o.redteam.mutations}`} label="fake quotes rejected" hint={`10 attack types · ${o.redteam.false_rejections} of ${o.redteam.genuine} genuine rejected`} to="/gate-lab" proof="red-team" />}
              {o.redteam && <Stat id="fz" testid="kpi-fz" value={`${(o.redteam.fuzzy_acceptance_rate * 100).toFixed(1)}%`} label="accepted by fuzzy matching" hint="partial ratio ≥ 90, the usual shortcut" to="/gate-lab" proof="baseline" />}
              {o.sensitivity && <Stat id="tau" testid="kpi-tau" value={`τ ${o.sensitivity.kendall_tau.mean.toFixed(3)}`} label="ranking stability" hint={`${int(o.sensitivity.runs)} runs, every weight ±20%`} to="/method" proof="sensitivity" />}
              {tests !== null && <Stat id="tests" testid="kpi-tests" value={int(tests)} label={testsFailing ? `tests, ${testsFailing} failing` : "tests passing"} hint={Object.values(o.tests.suites).map((t) => `${t.counted} ${t.label}`).join(" · ")} title="From the JUnit reports in reports/tests, the same source as the report and slides" to="/audit" proof="test reports" />}
            </>
          ) : (
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="stat" aria-busy="true">
                <div className="skeleton" style={{ width: "60%", height: 34 }} />
                <div className="skeleton" style={{ width: "80%", marginTop: 10 }} />
              </div>
            ))
          )}
        </section>

        <section className="section" aria-labelledby="markets-title" data-testid="two-markets">
          <div className="section-head">
            <span className="sec-no">01.1</span>
            <h2 id="markets-title">Two markets, one radar</h2>
            <span className="sec-note">German markers at state level; India has no published regions</span>
          </div>
          <div className={`two-markets ${globeOff ? "no-globe" : ""}`}>
            {!globeOff && (
              <div className="globe-col">
                {regions ? (
                  <Suspense fallback={<div className="globe-skeleton" aria-busy="true" />}>
                    <Globe states={regions.states} unplacedDE={regions.unplaced} india={regions.india} onUnavailable={hideGlobe} />
                  </Suspense>
                ) : (
                  <div className="globe-skeleton" aria-busy="true" />
                )}
              </div>
            )}
          <div className="markets">
            {o &&
              rows &&
              (["DE", "IN"] as const).map((m) => {
                const d = o.markets[m];
                if (!d) return null;
                const topSeg = Object.entries(d.segments)
                  .filter(([s]) => s !== "Unclassified")
                  .sort((a, b) => b[1] - a[1])[0];
                const line =
                  m === "IN"
                    ? `${d.with_cpv === 0 ? "No CPV codes" : `CPV codes on ${d.with_cpv} of ${d.count}`} and ${d.without_value} of ${d.count} without a published value → lower relevance and confidence, reported as found.`
                    : `CPV codes on ${d.with_cpv} of ${d.count} and a published value on ${d.count - d.without_value} of ${d.count}: every input of the formula is present.`;
                const med = [...d.opportunity].sort((a, b) => a - b)[Math.floor((d.opportunity.length - 1) / 2)];
                return (
                  <article key={m} className={`market-card ${m}`} aria-labelledby={`mk-${m}`}>
                    <header>
                      <span className={`mk ${m}`}>{m}</span>
                      <h3 id={`mk-${m}`}>{m === "DE" ? "Germany · TED" : "India · World Bank"}</h3>
                      <span className="mono muted">
                        {d.count} records · {d.bands.high ?? 0} high <Abbr k="C">confidence</Abbr>
                      </span>
                    </header>
                    <div className="market-big">
                      <span className="cond">{med.toFixed(1)}</span>
                      <span className="label-xs">
                        median <Abbr k="O" />
                      </span>
                    </div>
                    <Beeswarm rows={rows} market={m} height={84} encode label={`${m}: opportunity of the ${d.count} records, median ${med.toFixed(1)}; dot size is relevance, a ring marks high confidence`} onOpen={open} />
                    <div className="swarm-key">
                      <span>
                        <i className="k-dot s" aria-hidden="true" /> <i className="k-dot l" aria-hidden="true" /> dot size = <Abbr k="R" />
                      </span>
                      <span>
                        <i className="k-dot ring" aria-hidden="true" /> ring = high <Abbr k="C" />, dashed = medium
                      </span>
                    </div>
                    <div className="market-meta">
                      <div>
                        <div className="label-xs">Stage mix</div>
                        <StackBar counts={d.stages} total={d.count} />
                      </div>
                      <div>
                        <div className="label-xs">Top segment</div>
                        <div className="top-seg">
                          {topSeg ? (
                            <>
                              <SegmentGlyph segment={topSeg[0]} /> {topSeg[0]} <b className="num">{topSeg[1]}</b>
                            </>
                          ) : (
                            "-"
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="label-xs">Top 3 by <Abbr k="O" /></div>
                    <ol className="market-top" data-testid={`market-top-${m}`}>
                      {rows
                        .filter((x) => x.market === m && x.opportunity !== null)
                        .sort((a, b) => (b.opportunity ?? 0) - (a.opportunity ?? 0))
                        .slice(0, 3)
                        .map((x) => (
                          <li key={x.id}>
                            <button type="button" onClick={() => open(x.id)} data-id={x.id}>
                              <span className="mt-title">{x.title_original}</span>
                              <span className="mt-buyer">{x.buyer ?? "buyer not published"}</span>
                              <span className="mt-o num">{score(x.opportunity)}</span>
                            </button>
                          </li>
                        ))}
                    </ol>
                    <p className="market-line">
                      <Tip content="Counted from the 25 shipped records of this market">
                        <span tabIndex={0}>{line}</span>
                      </Tip>
                    </p>
                  </article>
                );
              })}
          </div>
          </div>
        </section>
        <section className="section" aria-labelledby="how-title" data-tour="how">
          <div className="section-head">
            <span className="sec-no">01.2</span>
            <h2 id="how-title">How a lead earns its place</h2>
            <span className="sec-note">real record, real numbers: the top-ranked notice</span>
          </div>
          {top ? ok ? <Story detail={top} /> : <HowItWorks detail={top} /> : <div className="skeleton-block" style={{ height: 320 }} />}
        </section>

        <section className="section" aria-labelledby="funnel-title" data-tour="funnel">
          <div className="section-head">
            <span className="sec-no">01.3</span>
            <h2 id="funnel-title">From thousands of notices to 50 leads</h2>
            <span className="sec-note">counted from the shipped candidate and exclusion files</span>
          </div>
          {o ? <FlowFunnel bands={o.funnel} /> : <div className="skeleton-block" style={{ height: 300 }} />}
        </section>

      </div>
    </div>
  );
}
