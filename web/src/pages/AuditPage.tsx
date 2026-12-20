import { ChevronRight, Download, ListRestart, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, download } from "../api";
import PipelineDiagram from "../components/PipelineDiagram";
import { FormworkPanel } from "../components/LineArt";
import { Button, SheetHead } from "../components/kit";
import { ConfirmDialog, EmptyState, ErrorState } from "../components/ui";
import { CHECK_LABEL, dateShort, dateTime } from "../format";
import { useMotionOK } from "../hooks/motion";
import { useApp, useTitle } from "../state";
import type { GateResult, HistoryEntry, Summary } from "../types";

interface AuditResponse {
  status_changes: HistoryEntry[];
  gate_rejections: { code: string; count: number; notices: { id: string; market: string; title: string; detail: string }[] }[];
  excluded_before_gate: { reason: string; count: number }[];
  runs: { kind: string; at: string; summary: Record<string, unknown> }[];
}

interface VerifySummary {
  mode: string;
  total: number;
  passed: number;
  failures: { id: string; failed: string[] }[];
  warnings: { id: string; warning: string }[];
  verified_at: string;
  config_version: string;
}

const EXCLUSION_LABEL: Record<string, string> = {
  X_PERSONAL_DATA_WINNER: "Award won by an individual (personal data)",
  X_NO_WINNER_PARSED: "Award without a parseable winner",
};

const fmt = (n: number) => new Intl.NumberFormat("en-GB").format(n);

const BAND_TEXT: Record<string, string> = {
  fetched: "Every notice returned by the TED and World Bank APIs for the 12-month window, before anything is stored.",
  privacy: "World Bank awards whose winner carries no legal-entity marker are treated as personal data and dropped before any text is stored. Only the notice id and a reason code are kept.",
  candidates: "Notices snapshotted, redacted and run through the ten-check citation gate.",
  gate: "Candidates with no sentence that passes every check. They stay in the candidate file with their reason codes, listed under Gate rejections below.",
  gate_passed: "Candidates whose fact quote and facts are verified against the snapshot.",
  relevance: "Gate-passed notices that score below relevance 40, or an earlier notice of a procedure that has a later one (the later stage wins).",
  eligible: "The deduplicated pool ranked by opportunity within each market.",
  ranked_out: "Eligible notices outside the top 25 of their market, or beyond three per buyer.",
  selected: "The 25 German and 25 Indian records shipped in data/records_50.json.",
};

export default function AuditPage() {
  useTitle("Data & audit");
  const { meta, overview, reloadMeta, toast } = useApp();
  const ok = useMotionOK();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const band = sp.get("band");
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [cells, setCells] = useState<Record<string, "run" | "pass" | "fail">>({});
  const [ids, setIds] = useState<string[]>([]);
  const [verify, setVerify] = useState<VerifySummary | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [logFilter, setLogFilter] = useState("");
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<AuditResponse>("/api/audit").then(setAudit).catch((e: Error) => setError(e.message));
    api<{ items: Summary[] }>("/api/records").then((d) => setIds(d.items.map((r) => r.id))).catch(() => setIds([]));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    if (band) document.getElementById("pipeline")?.scrollIntoView({ block: "start" });
  }, [band, overview]);

  const runVerify = async () => {
    setVerifying(true);
    setVerifyError(null);
    setVerify(null);
    setCells({});
    try {
      // per-record offline re-verification, four at a time, so the grid shows real progress
      const queue = [...ids];
      const worker = async () => {
        while (queue.length) {
          const rid = queue.shift()!;
          setCells((c) => ({ ...c, [rid]: "run" }));
          const res = await api<GateResult>(`/api/records/${encodeURIComponent(rid)}/reverify?mode=offline`, { method: "POST" });
          setCells((c) => ({ ...c, [rid]: res.passed ? "pass" : "fail" }));
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      setVerify(await api<VerifySummary>("/api/admin/verify", { method: "POST" }));
      load();
    } catch (e) {
      setVerifyError((e as Error).message);
    } finally {
      setVerifying(false);
    }
  };

  const doReset = async () => {
    setResetting(true);
    try {
      const res = await api<{ cleared: number }>("/api/admin/reset-status?confirm=true", { method: "POST" });
      toast({ message: `Reset ${res.cleared} statuses to new and cleared the status history` });
      setConfirmReset(false);
      load();
      reloadMeta();
    } catch (e) {
      toast({ message: `Reset failed: ${(e as Error).message}`, tone: "error" }, 7000);
    } finally {
      setResetting(false);
    }
  };

  const downloadLog = async () => {
    setDownloading(true);
    try {
      const { filename } = await download("/api/audit.csv");
      toast({ message: `Downloaded ${filename}` });
    } catch (e) {
      toast({ message: `Download failed: ${(e as Error).message}`, tone: "error" }, 7000);
    } finally {
      setDownloading(false);
    }
  };

  const log = useMemo(() => {
    const n = logFilter.trim().toLowerCase();
    const rows = audit?.status_changes ?? [];
    return n ? rows.filter((h) => [h.record_id, h.reviewer ?? "", h.from_status, h.to_status, h.note ?? ""].join(" ").toLowerCase().includes(n)) : rows;
  }, [audit, logFilter]);

  // a reset that cleared nothing is noise in the run log (older databases may still contain such lines)
  const runs = (audit?.runs ?? []).filter((r) => !(r.kind === "reset-status" && Number(r.summary.cleared ?? 0) === 0));
  const maxRej = Math.max(1, ...(audit?.gate_rejections.map((g) => g.count) ?? [1]));
  const selBand = overview?.funnel.find((b) => b.key === band);
  const done = Object.values(cells).filter((c) => c !== "run").length;

  return (
    <div className="page">
      <SheetHead no="06 / OPERATIONS" title="Data & audit" purpose="Source health, the pipeline with exact counts, a record-by-record verification run, gate decisions on real notices, and the review log. Everything is counted from the shipped files and the local review database." />
      {error && <ErrorState message={error} onRetry={load} />}

      <section className="health" aria-label="Source health" data-testid="source-health">
        {meta?.sources.map((s) => {
          const mv = overview?.verified.by_market[s.market];
          return (
            <article key={s.name} className="health-card">
              <header>
                <span className={`mk ${s.market}`}>{s.market}</span>
                <h2>{s.name === "TED" ? "TED · Tenders Electronic Daily" : "World Bank procurement notices"}</h2>
                {mv && (
                  <span className="reach" title={`last live check ${dateTime(mv.last_live_check)}`}>
                    <span className={`live-dot ${mv.live === mv.total ? "ok" : ""}`} aria-hidden="true" />
                    reachable · {mv.live}/{mv.total} confirmed
                  </span>
                )}
              </header>
              <div className="health-nums">
                <div>
                  <b>{fmt((s.counts.candidates ?? 0) + (s.counts.excluded_privacy ?? 0))}</b>
                  <span>fetched</span>
                </div>
                <div>
                  <b>{fmt(s.counts.gate_passed ?? 0)}</b>
                  <span>gate passed</span>
                </div>
                <div>
                  <b>{fmt(s.counts.gate_rejected ?? 0)}</b>
                  <span>gate rejected</span>
                </div>
                <div>
                  <b>{fmt(s.counts.excluded_privacy ?? 0)}</b>
                  <span>excluded, privacy</span>
                </div>
                <div>
                  <b>{fmt(s.counts.selected ?? 0)}</b>
                  <span>selected</span>
                </div>
              </div>
              <p className="help" style={{ marginBottom: 0 }}>
                Last fetch {dateTime(s.last_ingest)} · {s.attribution}. Licence:{" "}
                <a href={s.licence_url} target="_blank" rel="noreferrer">
                  {s.licence}
                </a>
                .
              </p>
            </article>
          );
        })}
      </section>

      <section className="panel" style={{ marginTop: 16 }} aria-label="Verification">
        <div className="panel-head">
          <h2>Verification run</h2>
          <span className="right help">re-runs all ten checks on each shipped record against its snapshot</span>
        </div>
        <div className="panel-body">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Button variant="primary" onClick={() => void runVerify()} disabled={ids.length === 0} loading={verifying}>
              <ShieldCheck size={14} aria-hidden="true" /> {verifying ? `Verifying ${done} of ${ids.length}…` : "Run verification now"}
            </Button>
            <button type="button" className="btn" onClick={() => void downloadLog()} disabled={downloading}>
              <Download size={14} aria-hidden="true" /> {downloading ? "Preparing…" : "Download audit log (CSV)"}
            </button>
            <button type="button" className="btn danger" onClick={() => setConfirmReset(true)}>
              <ListRestart size={14} aria-hidden="true" /> Reset statuses for demo
            </button>
          </div>
          <div className="verify-grid" data-testid="verify-grid" aria-label={`${done} of ${ids.length} records verified`}>
            {ids.map((rid) => (
              <span key={rid} className={cells[rid] ?? ""} title={`${rid}: ${cells[rid] ?? "not run"}`} />
            ))}
          </div>
          {verifyError && (
            <div className="banner error" style={{ marginTop: 10 }}>
              {verifyError}
            </div>
          )}
          {verify && (
            <div style={{ marginTop: 10 }} data-testid="verify-summary">
              <div className={`verdict ${verify.passed === verify.total ? "pass" : "fail"}`}>
                {verify.passed} of {verify.total} records passed all ten gate checks offline (config v{verify.config_version}, {dateTime(verify.verified_at)})
              </div>
              {verify.failures.map((f) => (
                <div key={f.id} className="help">
                  {f.id}: {f.failed.join(", ")}
                </div>
              ))}
              {verify.warnings.length > 0 && (
                <div className="help">
                  {verify.warnings.length} warnings, for example: {verify.warnings[0].warning}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="section" id="pipeline" aria-labelledby="pipe-title" style={{ marginTop: 32 }}>
        <div className="section-head">
          <span className="sec-no">06.1</span>
          <h2 id="pipe-title">Pipeline</h2>
          <span className="sec-note">select a stage or sink for details</span>
        </div>
        {overview ? <PipelineDiagram bands={overview.funnel} selected={band} onSelect={(key) => navigate(`/audit?band=${key === band ? "" : key}#pipeline`, { replace: true })} /> : <div className="skeleton-block" style={{ height: 230 }} />}
        {selBand && (
          <motion.div className="band-detail" data-testid="band-detail" initial={ok ? { opacity: 0, y: -4 } : false} animate={{ opacity: 1, y: 0 }} key={selBand.key}>
            <b className="mono">
              {selBand.count < 0 ? "−" : ""}
              {fmt(Math.abs(selBand.count))}
            </b>{" "}
            {selBand.label}
            {selBand.by_market && (
              <span className="mono muted">
                {" "}
                · DE {fmt(selBand.by_market.DE ?? 0)} / IN {fmt(selBand.by_market.IN ?? 0)}
              </span>
            )}
            {selBand.parts && (
              <span className="mono muted">
                {" "}
                ·{" "}
                {Object.entries(selBand.parts)
                  .map(([k, v]) => `${k.replace(/_/g, " ")} ${fmt(v)}`)
                  .join(" · ")}
              </span>
            )}
            <p className="help" style={{ margin: "6px 0 0" }}>
              {BAND_TEXT[selBand.key]}
            </p>
          </motion.div>
        )}
      </section>

      <div className="cols-2" style={{ marginTop: 24 }}>
        <div className="stack">
          <section className="panel" aria-label="Gate rejections">
            <div className="panel-head">
              <h2>Gate rejections by reason code</h2>
              <span className="right help">real notices, not test data</span>
            </div>
            <div className="reject-bars" data-testid="gate-stats">
              {!audit ? (
                <div className="panel-body">
                  <div className="skeleton" style={{ width: "60%" }} />
                </div>
              ) : (
                audit.gate_rejections.map((g, i) => (
                  <details key={g.code}>
                    <summary>
                      <ChevronRight size={12} className="chev" aria-hidden="true" />
                      <span className="code">{g.code.split("_")[0]}</span>
                      <span>{CHECK_LABEL[g.code]}</span>
                      <span className="track">
                        <motion.i style={{ width: `${(g.count / maxRej) * 100}%` }} initial={ok ? { scaleX: 0 } : false} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.5, delay: ok ? i * 0.04 : 0 }} />
                      </span>
                      <span className="n">{g.count}</span>
                    </summary>
                    <div className="inner">
                      {g.count === 0 ? (
                        <span className="help">No candidate failed this check.</span>
                      ) : (
                        <table className="kv">
                          <tbody>
                            {g.notices.slice(0, 200).map((n) => (
                              <tr key={n.id}>
                                <td className="mono">
                                  <Link to={`/records/${encodeURIComponent(n.id)}?scope=all`}>{n.id}</Link>
                                </td>
                                <td>{n.title.slice(0, 60)}</td>
                                <td className="help">{n.detail}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </details>
                ))
              )}
            </div>
          </section>

          <section className="panel" aria-label="Privacy exclusions" data-testid="privacy">
            <div className="panel-head">
              <h2>Privacy exclusions</h2>
              <span className="right help">before the gate · no text stored</span>
            </div>
            <div className="panel-body">
              {!audit ? (
                <div className="skeleton" style={{ width: "50%" }} />
              ) : (
                <>
                  <table className="kv">
                    <tbody>
                      {audit.excluded_before_gate.map((x) => (
                        <tr key={x.reason}>
                          <td>
                            {EXCLUSION_LABEL[x.reason] ?? x.reason}
                            <div className="help mono">{x.reason}</div>
                          </td>
                          <td className="num">{fmt(x.count)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="help" style={{ marginBottom: 0 }}>
                    World Bank awards can name a natural person as the winner. Those notices are dropped before snapshotting, so no name ever reaches the dataset; data/excluded_notices.jsonl keeps only the notice id and the reason code.
                  </p>
                </>
              )}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="panel" aria-label="Audit log">
            <div className="panel-head">
              <h2>Audit log</h2>
              <span className="right">
                <input className="input" style={{ height: 28, width: 220 }} placeholder="Filter by record, reviewer, status" value={logFilter} onChange={(e) => setLogFilter(e.target.value)} aria-label="Filter audit log" />
              </span>
            </div>
            <div className="panel-body" data-testid="audit-log">
              {!audit ? (
                <div className="skeleton" style={{ width: "60%" }} />
              ) : log.length === 0 ? (
                <EmptyState
                  icon={<FormworkPanel size={30} />}
                  title={logFilter ? "No log entries match this filter." : "No status changes yet."}
                  body={logFilter ? undefined : "Change a record's status on the radar to start the review log."}
                  action={
                    logFilter ? (
                      <button type="button" className="btn" onClick={() => setLogFilter("")}>
                        Clear filter
                      </button>
                    ) : (
                      <Link className="btn" to="/radar">
                        Go to the radar
                      </Link>
                    )
                  }
                />
              ) : (
                <ol className="timeline">
                  {log.map((h, i) => (
                    <motion.li key={`${h.at}-${i}`} className={`to-${h.to_status}`} initial={ok ? { opacity: 0, x: -6 } : false} animate={{ opacity: 1, x: 0 }} transition={{ delay: ok ? Math.min(0.4, i * 0.03) : 0 }}>
                      <div className="when">
                        <span className="avatar" aria-hidden="true">
                          {(h.reviewer ?? "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
                        </span>
                        {dateTime(h.at)} · {h.reviewer ?? "-"}
                      </div>
                      <div className="change">
                        <Link className="mono" to={`/records/${encodeURIComponent(h.record_id)}`}>
                          {h.record_id}
                        </Link>
                        <span className={`st ${h.from_status}`}>{h.from_status}</span>
                        <span aria-hidden="true">→</span>
                        <span className="sr-only">to</span>
                        <span className={`st ${h.to_status}`}>{h.to_status}</span>
                        {h.note && <span className="help">({h.note})</span>}
                      </div>
                    </motion.li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          {runs.length > 0 && (
            <section className="panel" aria-label="Recent runs">
              <div className="panel-head">
                <h2>Recent runs</h2>
              </div>
              <div className="panel-body">
                <ul className="history" style={{ maxHeight: 200 }} tabIndex={0} aria-label="Recent runs list">
                  {runs.map((r, i) => (
                    <li key={i}>
                      <span className="mono">{dateShort(r.at)}</span> {r.kind}{" "}
                      {Object.entries(r.summary)
                        .map(([k, v]) => `${k} ${v}`)
                        .join(", ")}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </div>
      </div>

      {confirmReset && (
        <ConfirmDialog
          title="Reset all statuses?"
          body="Every record goes back to 'new' and the status history is cleared. Use this before a demo. This cannot be undone."
          confirmLabel="Reset statuses"
          busy={resetting}
          onConfirm={() => void doReset()}
          onCancel={() => setConfirmReset(false)}
        />
      )}
    </div>
  );
}
