import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, download } from "../api";
import { ConfirmDialog, EmptyState, ErrorState } from "../components/ui";
import { CHECK_LABEL, dateTime } from "../format";
import { useApp, useTitle } from "../state";
import type { HistoryEntry } from "../types";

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
  X_PERSONAL_DATA_WINNER: "Award won by an individual (personal data): excluded, no text stored",
  X_NO_WINNER_PARSED: "Award without a parseable winner: excluded, no text stored",
};

export default function AuditPage() {
  useTitle("Data & audit");
  const { meta, reloadMeta, toast } = useApp();
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verify, setVerify] = useState<VerifySummary | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [logFilter, setLogFilter] = useState("");
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<AuditResponse>("/api/audit").then(setAudit).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const runVerify = async () => {
    setVerifying(true);
    setVerifyError(null);
    try {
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

  return (
    <div className="page">
      <div className="page-head">
        <h2>Data &amp; audit</h2>
        <p>Source health, gate decisions on real notices, and the review log.</p>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}

      <div className="cols-2">
        <div className="stack">
          <section className="panel">
            <div className="panel-head"><h3>Source health</h3></div>
            <div className="panel-body">
              <table className="kv" data-testid="source-health">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th className="num">Fetched</th>
                    <th className="num">Gate passed</th>
                    <th className="num">Gate rejected</th>
                    <th className="num">Excluded (privacy)</th>
                    <th className="num">Selected</th>
                    <th>Last ingest</th>
                  </tr>
                </thead>
                <tbody>
                  {meta?.sources.map((s) => (
                    <tr key={s.name}>
                      <td>{s.name} ({s.market})</td>
                      <td className="num">{(s.counts.candidates ?? 0) + (s.counts.excluded_privacy ?? 0)}</td>
                      <td className="num">{s.counts.gate_passed ?? 0}</td>
                      <td className="num">{s.counts.gate_rejected ?? 0}</td>
                      <td className="num">{s.counts.excluded_privacy ?? 0}</td>
                      <td className="num">{s.counts.selected ?? 0}</td>
                      <td className="help">{dateTime(s.last_ingest)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {meta?.sources.map((s) => (
                <div className="help" key={s.name} style={{ marginTop: 6 }}>
                  {s.attribution}. Licence: <a href={s.licence_url} target="_blank" rel="noreferrer">{s.licence}</a>.
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h3>Gate rejections by reason code</h3><span className="right help">Real notices, not test data</span></div>
            <div className="panel-body" style={{ padding: 0 }} data-testid="gate-stats">
              {!audit ? (
                <div className="panel-body"><div className="skeleton" style={{ width: "60%" }} /></div>
              ) : (
                <>
                  {audit.gate_rejections.map((g) => (
                    <details className="expand" key={g.code}>
                      <summary>
                        <span className="mono">{g.code.split("_")[0]}</span>
                        <span>{CHECK_LABEL[g.code]}</span>
                        <span className="num" style={{ marginLeft: "auto" }}>{g.count}</span>
                      </summary>
                      <div className="inner">
                        {g.count === 0 ? (
                          <span className="help">No candidate failed this check.</span>
                        ) : (
                          <table className="kv">
                            <tbody>
                              {g.notices.slice(0, 200).map((n) => (
                                <tr key={n.id}>
                                  <td className="mono"><Link to={`/records/${encodeURIComponent(n.id)}?scope=all`}>{n.id}</Link></td>
                                  <td>{n.title.slice(0, 60)}</td>
                                  <td className="help">{n.detail}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </details>
                  ))}
                  {audit.excluded_before_gate.map((x) => (
                    <div key={x.reason} style={{ display: "flex", padding: "8px 10px", gap: 8 }} className="help">
                      <span>{EXCLUSION_LABEL[x.reason] ?? x.reason}</span>
                      <span className="num" style={{ marginLeft: "auto", color: "var(--ink)" }}>{x.count}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="panel">
            <div className="panel-head"><h3>Actions</h3></div>
            <div className="panel-body">
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn primary" onClick={() => void runVerify()} disabled={verifying}>
                  {verifying ? "Verifying 50 records…" : "Run verification now"}
                </button>
                <button type="button" className="btn danger" onClick={() => setConfirmReset(true)}>
                  Reset statuses for demo
                </button>
                <button type="button" className="btn" onClick={() => void downloadLog()} disabled={downloading}>
                  {downloading ? "Preparing…" : "Download audit log (CSV)"}
                </button>
              </div>
              {verifyError && <div className="banner error" style={{ marginTop: 10 }}>{verifyError}</div>}
              {verify && (
                <div style={{ marginTop: 10 }} data-testid="verify-summary">
                  <div className={`verdict ${verify.passed === verify.total ? "pass" : "fail"}`}>
                    {verify.passed} of {verify.total} records passed all ten gate checks offline (config v{verify.config_version}, {dateTime(verify.verified_at)})
                  </div>
                  {verify.failures.map((f) => (
                    <div key={f.id} className="help">{f.id}: {f.failed.join(", ")}</div>
                  ))}
                  {verify.warnings.length > 0 && <div className="help">{verify.warnings.length} warnings, for example: {verify.warnings[0].warning}</div>}
                </div>
              )}
              {audit && audit.runs.length > 0 && (
                <>
                  <div className="subhead">Recent runs</div>
                  <ul className="history">
                    {audit.runs.map((r, i) => (
                      <li key={i}>{dateTime(r.at)}: {r.kind} {Object.entries(r.summary).map(([k, v]) => `${k} ${v}`).join(", ")}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Audit log</h3>
              <span className="right">
                <input className="input" style={{ height: 28, width: 200 }} placeholder="Filter by record, reviewer, status" value={logFilter} onChange={(e) => setLogFilter(e.target.value)} aria-label="Filter audit log" />
              </span>
            </div>
            <div className="panel-body" data-testid="audit-log">
              {!audit ? (
                <div className="skeleton" style={{ width: "60%" }} />
              ) : log.length === 0 ? (
                <EmptyState
                  title={logFilter ? "No log entries match this filter." : "No status changes yet."}
                  body={logFilter ? undefined : "Change a record's status on the radar to start the review log."}
                  action={logFilter ? <button type="button" className="btn" onClick={() => setLogFilter("")}>Clear filter</button> : <Link className="btn" to="/radar">Go to the radar</Link>}
                />
              ) : (
                <table className="kv">
                  <thead><tr><th>When</th><th>Record</th><th>Change</th><th>Reviewer</th></tr></thead>
                  <tbody>
                    {log.map((h, i) => (
                      <tr key={i}>
                        <td className="help">{dateTime(h.at)}</td>
                        <td className="mono"><Link to={`/records/${encodeURIComponent(h.record_id)}`}>{h.record_id}</Link></td>
                        <td>{h.from_status} {"→"} {h.to_status}{h.note ? ` (${h.note})` : ""}</td>
                        <td>{h.reviewer ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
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
