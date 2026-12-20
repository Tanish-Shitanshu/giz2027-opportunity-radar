import { ArrowLeft, ChevronLeft, ChevronRight, Copy, ExternalLink, FlaskConical, RotateCw, X } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import InspectionStrip from "../components/InspectionStrip";
import ScoreAssembly from "../components/ScoreAssembly";
import { Breadcrumbs } from "../components/Shell";
import SourceViewer from "../components/SourceViewer";
import { Abbr, Button, Trunc } from "../components/kit";
import { ErrorState, Tick } from "../components/ui";
import { STAGE_LABEL, amount, dateCompact, dateShort, dateTime, eur, fullEur, score, short } from "../format";
import { useMotionOK } from "../hooks/motion";
import { useApp } from "../state";
import type { Curves, GateResult, RecordDetail, Status } from "../types";

let curvesPromise: Promise<Curves> | null = null;
const loadCurves = () => (curvesPromise ??= api<Curves>("/api/curves").catch((e) => {
  curvesPromise = null;
  throw e;
}));

function Fact({ label, children, verified = true }: { label: string; children: React.ReactNode; verified?: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {verified && (
          <span className="tick" title="Found in the source snapshot (gate check G8)">
            <Tick />
            <span className="sr-only">verified</span>
          </span>
        )}
        <span>{children}</span>
      </dd>
    </>
  );
}

const STATUSES: Status[] = ["new", "reviewed", "discarded"];
const NOTICE_TYPE: Record<string, string> = {
  "can-standard": "Contract award notice",
  "cn-standard": "Contract notice",
  "pin-only": "Prior information notice",
};

export default function RecordDrawer({ id, ids, onStatusChanged }: { id: string; ids: string[]; onStatusChanged: (id: string, s: Status) => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const ok = useMotionOK();
  const { reviewer, toast, openReviewerDialog } = useApp();
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [curves, setCurves] = useState<Curves | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState<"offline" | "live" | null>(null);
  const [verifyResult, setVerifyResult] = useState<GateResult | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [replay, setReplay] = useState(0);
  const [lit, setLit] = useState<number | null>(null);
  const panel = useRef<HTMLElement>(null);

  const load = useCallback(() => {
    setError(null);
    setDetail(null);
    setSnapshot(null);
    setVerifyResult(null);
    setVerifyError(null);
    api<RecordDetail>(`/api/records/${encodeURIComponent(id)}`)
      .then((d) => {
        setDetail(d);
        setReplay((r) => r + 1);
        return fetch(`/api/records/${encodeURIComponent(id)}/snapshot?normalized=true`).then((r) => (r.ok ? r.text() : Promise.reject(new Error("snapshot"))));
      })
      .then(setSnapshot)
      .catch((e: Error) => (e.message === "snapshot" ? setSnapshot("") : setError(e.message)));
    loadCurves().then(setCurves).catch(() => setCurves(null));
  }, [id]);
  useEffect(load, [load]);

  const close = useCallback(() => {
    const state = location.state as { fromList?: boolean } | null;
    if (state?.fromList) navigate(-1);
    else navigate({ pathname: "/radar", search: location.search });
  }, [navigate, location]);

  const index = ids.indexOf(id);
  const [dir, setDir] = useState(0);
  const go = (delta: number) => {
    const next = ids[index + delta];
    if (next) {
      setDir(delta);
      navigate({ pathname: `/records/${next}`, search: location.search }, { replace: true, state: location.state });
    }
  };
  const goRef = useRef(go);
  goRef.current = go;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => prev?.focus?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.documentElement.dataset.palette === "open" || document.querySelector(".dialog-scrim, .palette-scrim, .tour-layer, .side-sheet, [role=listbox], .ccard")) return;
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if ((e.key === "j" || e.key === "k") && !["INPUT", "TEXTAREA", "SELECT"].includes(tag) && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        goRef.current(e.key === "j" ? 1 : -1);
      }
    };
    // capture phase: runs before Radix closes an overlay, so an Esc meant for the palette never closes the dossier
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  const setStatus = async (status: Status, note?: string) => {
    if (!detail) return;
    if (!reviewer) {
      openReviewerDialog();
      return;
    }
    const previous = detail.status;
    setSaving(true);
    try {
      const res = await api<{ history: RecordDetail["history"] }>(`/api/records/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status, reviewer, note }),
      });
      setDetail((d) => (d ? { ...d, status, history: res.history } : d));
      onStatusChanged(id, status);
      if (note !== "undo") {
        toast({ message: `${id} marked ${status}`, actionLabel: "Undo", onAction: () => void setStatus(previous, "undo") });
      }
    } catch (e) {
      toast({ message: `Status not saved: ${(e as Error).message}`, tone: "error" }, 7000);
    } finally {
      setSaving(false);
    }
  };

  const reverify = async (mode: "offline" | "live") => {
    setVerifying(mode);
    setVerifyError(null);
    setVerifyResult(null);
    try {
      const res = await api<GateResult>(`/api/records/${id}/reverify?mode=${mode}`, { method: "POST" });
      setVerifyResult(res);
      setReplay((r) => r + 1);
    } catch (e) {
      setVerifyError((e as Error).message);
    } finally {
      setVerifying(null);
    }
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: `${what} copied to clipboard` }, 3000);
    } catch {
      toast({ message: "Clipboard not available in this browser", tone: "error" }, 5000);
    }
  };

  const copyCitation = () => {
    if (!detail) return;
    const r = detail.record;
    const q = r.facts.fact_quote;
    void copy(`"${q?.text ?? ""}" (${r.source.name} notice ${r.source.notice_id}, published ${r.facts.publication_date}; ${r.source.url}; snapshot sha256 ${r.source.snapshot_sha256_redacted}; ${r.source.attribution})`, "Citation");
  };

  const r = detail?.record;
  const a = r?.assessment;
  const d = r?.derived;
  const gate = verifyResult ?? r?.gate;
  const spans = r?.facts.evidence_spans ?? [];

  return (
    <>
      <motion.div className="scrim" onClick={close} initial={ok ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: 0.18 }} />
      <motion.aside
        ref={panel}
        tabIndex={-1}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Record details"
        initial={ok ? { x: 40, opacity: 0.6 } : false}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="drawer-head">
          <button type="button" className="btn" onClick={close}>
            <ArrowLeft size={14} aria-hidden="true" /> Back to radar
          </button>
          <Breadcrumbs items={[{ label: "Radar", to: `/radar${location.search}` }, { label: id }]} />
          <span className="spacer" />
          {index >= 0 && (
            <span className="pos">
              {index + 1} / {ids.length} · <kbd>j</kbd> <kbd>k</kbd>
            </span>
          )}
          <button type="button" className="btn" onClick={() => go(-1)} disabled={index <= 0} aria-label="Previous record">
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <button type="button" className="btn" onClick={() => go(1)} disabled={index < 0 || index >= ids.length - 1} aria-label="Next record">
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <span className="head-sep" aria-hidden="true" />
          {r && (
            <a className="btn" href={r.source.url} target="_blank" rel="noreferrer">
              <ExternalLink size={14} aria-hidden="true" /> Open source notice
            </a>
          )}
          <Button onClick={() => void reverify("offline")} disabled={!r || verifying !== null} loading={verifying === "offline"}>
            <RotateCw size={14} aria-hidden="true" /> Re-verify offline
          </Button>
          <Button onClick={() => void reverify("live")} disabled={!r || verifying !== null} loading={verifying === "live"}>
            <RotateCw size={14} aria-hidden="true" /> Re-verify live
          </Button>
          <Button onClick={copyCitation} disabled={!r}>
            <Copy size={14} aria-hidden="true" /> Copy citation
          </Button>
          <button type="button" className="btn ghost" onClick={close} aria-label="Close">
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="drawer-scroll">
          {error && <ErrorState message={error} onRetry={load} />}
          {!detail && !error && (
            <div className="record-head" aria-busy="true">
              <div className="skeleton" style={{ width: "30%", marginBottom: 10 }} />
              <div className="skeleton" style={{ width: "70%", height: 18, marginBottom: 10 }} />
              <div className="skeleton" style={{ width: "50%" }} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(10, 1fr)", gap: 4, marginTop: 20 }}>
                {Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="skeleton" style={{ height: 40 }} />
                ))}
              </div>
            </div>
          )}

          {r && detail && gate && (
            <motion.div key={r.id} initial={ok && dir ? { x: dir * 48, opacity: 0 } : false} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
              <div className="record-head">
                <div className="tb-no mono">03 / DOSSIER</div>
                <div className="record-chips">
                  <span className={`mk ${r.market}`}>{r.market}</span>
                  <span className="tag">{r.source.name}</span>
                  {d && <span className="stage-badge">{STAGE_LABEL[d.stage] ?? d.stage}</span>}
                  {d && <span className="tag">{d.segment.label}</span>}
                  <span className={`tag ${r.gate.passed ? "fact" : "reject"}`}>{r.gate.passed ? "Gate passed" : "Gate rejected"}</span>
                  {!detail.deliverable && <span className="tag">Candidate, not in the 50</span>}
                  <span className="mono muted">{r.id}</span>
                </div>
                <h2>{r.facts.title_original}</h2>
                {r.facts.title_en && <div className="sub">{r.facts.title_en.text}</div>}
                <dl className="facts-row">
                  <div className="wide">
                    <dt>Buyer → winner</dt>
                    <dd>
                      <Trunc text={`${r.facts.buyer ?? "buyer not published"} → ${r.facts.winners.join("; ") || "no winner named"}`}>
                        {r.facts.buyer ?? "buyer not published"} <span className="muted">→</span> {r.facts.winners.join("; ") || "no winner named"}
                      </Trunc>
                    </dd>
                  </div>
                  <div>
                    <dt>Value</dt>
                    <dd className="big">{d?.value_eur != null ? eur(d.value_eur) : "n/p"}</dd>
                  </div>
                  <div>
                    <dt>Published</dt>
                    <dd className="big">{dateCompact(r.facts.publication_date)}</dd>
                  </div>
                  {d && (
                    <div>
                      <dt>Age</dt>
                      <dd className="big">
                        {d.age_days}
                        <small> d</small>
                      </dd>
                    </div>
                  )}
                  {r.facts.deadline && (
                    <div>
                      <dt>Deadline</dt>
                      <dd className="big">{dateCompact(r.facts.deadline)}</dd>
                    </div>
                  )}
                  {a && (
                    <div className="model-fig">
                      <dt>
                        <Abbr k="O" /> · <Abbr k="R" /> · <Abbr k="C" />
                      </dt>
                      <dd className="big">
                        {score(a.opportunity)} <small>· {score(a.relevance)} · {a.confidence.toFixed(2)}</small>
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              <InspectionStrip checks={gate.checks} mode={gate.mode} verifiedAt={gate.verified_at ?? r.source.url_check.checked_at} replay={replay} detail={detail} />

              <div className="record-body">
                <div className="stack">
                  <section className="panel fact-panel" aria-label="Source facts">
                    <div className="panel-head">
                      <h3>Source facts · verified</h3>
                      <span className="right help">every value appears in the official notice (G8)</span>
                    </div>
                    <div className="panel-body">
                      <dl className="facts-list">
                        <Fact label="Published">{dateShort(r.facts.publication_date)}</Fact>
                        <Fact label="Notice type">{NOTICE_TYPE[r.facts.notice_type] ? `${NOTICE_TYPE[r.facts.notice_type]} (${r.facts.notice_type})` : r.facts.notice_type}</Fact>
                        <Fact label="Buyer" verified={!!r.facts.buyer}>{r.facts.buyer ?? "not published in this notice"}</Fact>
                        <Fact label="Winner" verified={r.facts.winners.length > 0}>{r.facts.winners.join("; ") || "none named (not an award)"}</Fact>
                        <Fact label="Value" verified={r.facts.value.amount !== null}>
                          {amount(r.facts.value.amount, r.facts.value.currency)}
                          {r.facts.value.basis ? ` (${r.facts.value.basis})` : ""}
                        </Fact>
                        {r.facts.deadline && <Fact label="Deadline">{dateShort(r.facts.deadline)}</Fact>}
                        {r.facts.cpv_codes.length > 0 && (
                          <Fact label="CPV codes">
                            <span className="mono">{r.facts.cpv_codes.join(", ")}</span>
                          </Fact>
                        )}
                        {r.facts.location.region && (
                          <Fact label="NUTS region">
                            <span className="mono">{r.facts.location.region}</span>
                          </Fact>
                        )}
                        {r.facts.procurement_method && <Fact label="Procedure">{r.facts.procurement_method}</Fact>}
                        {r.facts.project && <Fact label="Project">{r.facts.project}</Fact>}
                        {r.facts.reference && (
                          <Fact label="Reference">
                            <span className="mono">{r.facts.reference}</span>
                          </Fact>
                        )}
                      </dl>

                      <div className="subhead">Source viewer · fact quote highlighted</div>
                      {snapshot === null ? (
                        <div className="source-viewer" aria-busy="true">
                          <div className="skeleton" style={{ width: "90%", marginBottom: 8 }} />
                          <div className="skeleton" style={{ width: "75%", marginBottom: 8 }} />
                          <div className="skeleton" style={{ width: "82%" }} />
                        </div>
                      ) : snapshot ? (
                        <SourceViewer text={snapshot} quote={r.facts.fact_quote} spans={spans} lit={lit} />
                      ) : (
                        <div className="help">Snapshot not available.</div>
                      )}
                      {r.facts.fact_quote && (
                        <div className="quote-meta mono">
                          <span>
                            offset {r.facts.fact_quote.char_start}-{r.facts.fact_quote.char_end}
                          </span>
                          <span>lang {r.facts.fact_quote.lang}</span>
                          <span title={r.source.snapshot_sha256_redacted}>sha256 {short(r.source.snapshot_sha256_redacted, 16)}</span>
                          <button type="button" className="copy-btn" onClick={() => void copy(r.source.snapshot_sha256_redacted, "SHA-256")} aria-label="Copy the snapshot SHA-256">
                            <Copy size={11} aria-hidden="true" /> copy
                          </button>
                        </div>
                      )}
                      {spans.length > 0 && (
                        <ul className="span-legend" aria-label="Evidence spans">
                          {spans.map((s) => (
                            <li key={s.id} className={`s${s.id} ${lit === s.id ? "lit" : ""}`} onMouseEnter={() => setLit(s.id)} onMouseLeave={() => setLit(null)}>
                              <span className="sample">span {s.id}</span>
                              <span className="mono">{s.supports}</span>
                              <span className="muted mono">
                                {s.char_start}-{s.char_end}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="subhead">Licence and attribution</div>
                      <div className="help">
                        {r.source.attribution}. Licence:{" "}
                        <a href={r.source.licence_url} target="_blank" rel="noreferrer">
                          {r.source.licence}
                        </a>
                        . Retrieved {dateTime(r.source.retrieved_at)}; URL checked {dateTime(r.source.url_check.checked_at)} (HTTP {r.source.url_check.status ?? "-"}
                        {r.source.url_check.content_confirmed ? ", notice confirmed via official API" : ""}).
                      </div>
                    </div>
                  </section>

                  {d && (
                    <section className="panel rule-panel" aria-label="Derived by rules">
                      <div className="panel-head">
                        <h3>Derived by rules</h3>
                        <span className="tag rule">rule</span>
                        <span className="right help">deterministic, no model</span>
                      </div>
                      <div className="panel-body">
                        <table className="kv">
                          <tbody>
                            <tr>
                              <td>Stage</td>
                              <td>{d.rules.stage}</td>
                            </tr>
                            <tr>
                              <td>Demand</td>
                              <td>{d.rules.demand_type}</td>
                            </tr>
                            <tr>
                              <td>Access</td>
                              <td>{d.rules.procurement_access}</td>
                            </tr>
                            <tr>
                              <td>Segment</td>
                              <td>
                                {d.segment.label} <span className="mono help">{d.segment.derived_from.join(", ")}</span>
                              </td>
                            </tr>
                            <tr>
                              <td>Value in EUR</td>
                              <td>
                                {fullEur(d.value_eur)} {d.rules.value_eur ? <span className="help mono">{d.rules.value_eur}</span> : null}
                              </td>
                            </tr>
                            <tr>
                              <td>Age</td>
                              <td>{d.age_days} days at the as-of date</td>
                            </tr>
                          </tbody>
                        </table>
                        {r.facts.related_notices.length > 0 && <div className="help" style={{ marginTop: 6 }}>Same procedure: {r.facts.related_notices.join(", ")}</div>}
                        {detail.selection?.reason && <div className="help" style={{ marginTop: 6 }}>Selection: {detail.selection.reason}</div>}
                      </div>
                    </section>
                  )}
                </div>

                <div className="stack">
                  {a ? (
                    <section className="panel model-panel" aria-label="Model assessment">
                      <div className="panel-head">
                        <h3>Assessment · model</h3>
                        <span className="tag model">computed, not a fact</span>
                        <span className="right mono">config v{a.config_version}</span>
                      </div>
                      <div className="panel-body">
                        <ScoreAssembly record={r} curves={curves} onWitness={setLit} litSpan={lit} />
                      </div>
                    </section>
                  ) : (
                    <section className="panel">
                      <div className="panel-body help">This candidate was not scored because no quotable sentence passed the gate.</div>
                    </section>
                  )}

                  <section className="panel" aria-label="Review">
                    <div className="panel-head">
                      <h3>Review</h3>
                      <span className="right help">recorded with your reviewer name</span>
                    </div>
                    <div className="panel-body">
                      <div className="status-group" role="group" aria-label="Status">
                        {STATUSES.map((s) => (
                          <button key={s} type="button" aria-pressed={detail.status === s} disabled={saving} onClick={() => detail.status !== s && void setStatus(s)}>
                            {s[0].toUpperCase() + s.slice(1)}
                          </button>
                        ))}
                      </div>
                      <ul className="history" aria-label="Status history" tabIndex={0}>
                        {detail.history.length === 0 && <li>No status changes yet.</li>}
                        {detail.history.map((h, i) => (
                          <li key={i}>
                            {dateTime(h.at)}: {h.from_status} {"→"} {h.to_status} by {h.reviewer ?? "unknown"}
                            {h.note ? ` (${h.note})` : ""}
                          </li>
                        ))}
                      </ul>
                      <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                        <Link className="btn" to={`/gate-lab?record=${encodeURIComponent(r.id)}`}>
                          <FlaskConical size={14} aria-hidden="true" /> Test in Gate Lab
                        </Link>
                      </div>
                      {verifyError && (
                        <div className="banner error" style={{ marginTop: 10 }}>
                          {verifyError}
                          <button type="button" className="linklike" style={{ marginLeft: 8 }} onClick={() => void reverify("offline")}>
                            Retry offline
                          </button>
                        </div>
                      )}
                      {verifyResult && (
                        <div style={{ marginTop: 10 }} data-testid="reverify-result">
                          <div className={`verdict ${verifyResult.passed ? "pass" : "fail"}`}>
                            {verifyResult.passed ? "All checks passed" : `Verification failed: ${verifyResult.checks.filter((c) => !c.passed && !c.skipped).map((c) => c.code).join(", ")}`} ({verifyResult.mode}, {dateTime(verifyResult.verified_at)}). The inspection strip above replayed with these results.
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </motion.aside>
    </>
  );
}
