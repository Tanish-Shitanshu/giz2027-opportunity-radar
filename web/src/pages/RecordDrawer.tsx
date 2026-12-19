import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { Checklist, ErrorState, VerifiedMark } from "../components/ui";
import { STAGE_LABEL, amount, dateShort, dateTime, fullEur, score, short } from "../format";
import { useApp } from "../state";
import type { GateResult, QuoteContext, RecordDetail, Status } from "../types";

function Context({ ctx }: { ctx: QuoteContext }) {
  return (
    <div className="quote-box" data-testid="quote-context">
      {ctx.before}
      <span className="hl">{ctx.match}</span>
      {ctx.after}
    </div>
  );
}

function Fact({ label, children, verified = true }: { label: string; children: React.ReactNode; verified?: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {verified && (
          <span className="tick" title="Found in the source snapshot (gate check G8)" aria-label="verified">
            {"✓"}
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
  const { reviewer, toast, openReviewerDialog } = useApp();
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState<"offline" | "live" | null>(null);
  const [verifyResult, setVerifyResult] = useState<GateResult | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    setDetail(null);
    setVerifyResult(null);
    setVerifyError(null);
    api<RecordDetail>(`/api/records/${encodeURIComponent(id)}`)
      .then(setDetail)
      .catch((e: Error) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);

  const close = useCallback(() => {
    const state = location.state as { fromList?: boolean } | null;
    if (state?.fromList) navigate(-1);
    else navigate({ pathname: "/radar", search: location.search });
  }, [navigate, location]);

  const index = ids.indexOf(id);
  const go = (delta: number) => {
    const next = ids[index + delta];
    if (next) navigate({ pathname: `/records/${next}`, search: location.search }, { replace: true, state: location.state });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector(".dialog-scrim")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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
      setVerifyResult(await api<GateResult>(`/api/records/${id}/reverify?mode=${mode}`, { method: "POST" }));
    } catch (e) {
      setVerifyError((e as Error).message);
    } finally {
      setVerifying(null);
    }
  };

  const copyCitation = async () => {
    if (!detail) return;
    const r = detail.record;
    const q = r.facts.fact_quote;
    const text = `"${q?.text ?? ""}" (${r.source.name} notice ${r.source.notice_id}, published ${r.facts.publication_date}; ${r.source.url}; snapshot sha256 ${r.source.snapshot_sha256_redacted}; ${r.source.attribution})`;
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: "Citation copied to clipboard" }, 3000);
    } catch {
      toast({ message: "Clipboard not available in this browser", tone: "error" }, 5000);
    }
  };

  const r = detail?.record;
  const a = r?.assessment;
  const d = r?.derived;
  const b = a?.breakdown;

  return (
    <>
      <div className="scrim" onClick={close} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Record details">
        <div className="drawer-head">
          <button type="button" className="btn" onClick={close}>
            {"←"} Back to radar
          </button>
          <button type="button" className="btn" onClick={() => go(-1)} disabled={index <= 0} aria-label="Previous record">
            Previous
          </button>
          <button type="button" className="btn" onClick={() => go(1)} disabled={index < 0 || index >= ids.length - 1} aria-label="Next record">
            Next
          </button>
          {index >= 0 && (
            <span className="help">
              {index + 1} of {ids.length} in this view
            </span>
          )}
          <span className="spacer" />
          {r && (
            <a className="btn" href={r.source.url} target="_blank" rel="noreferrer">
              Open source notice
            </a>
          )}
          <button type="button" className="btn ghost" onClick={close} aria-label="Close">
            Close
          </button>
        </div>

        {error && <ErrorState message={error} onRetry={load} />}
        {!detail && !error && (
          <div className="drawer-body">
            <div className="panel">
              <div className="panel-body">
                <div className="skeleton" style={{ width: "70%", marginBottom: 10 }} />
                <div className="skeleton" style={{ width: "90%", marginBottom: 10 }} />
                <div className="skeleton" style={{ width: "60%" }} />
              </div>
            </div>
          </div>
        )}

        {r && detail && (
          <>
            <div className="drawer-title">
              <h2>{r.facts.title_original}</h2>
              {r.facts.title_en && <div className="sub">{r.facts.title_en.text}</div>}
              <div className="chips">
                <span className="chip market">{r.market}</span>
                <span className="chip">{r.source.name}</span>
                {d && <span className="chip">{STAGE_LABEL[d.stage] ?? d.stage}</span>}
                {d && <span className="chip">{d.segment.label}</span>}
                <span className={`chip ${r.gate.passed ? "verified" : "rejected"}`}>{r.gate.passed ? "Gate passed" : "Gate rejected"}</span>
                {!detail.deliverable && <span className="chip">Candidate, not in the 50</span>}
                <span className="chip mono">{r.id}</span>
              </div>
            </div>

            <div className="drawer-body">
              <div className="stack">
                <section className="panel facts" aria-label="Source facts">
                  <div className="panel-head">
                    <h3>Source facts</h3>
                    <VerifiedMark />
                    <span className="right help">Every value appears in the official notice</span>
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
                      {r.facts.location.region && <Fact label="NUTS region"><span className="mono">{r.facts.location.region}</span></Fact>}
                      {r.facts.procurement_method && <Fact label="Procedure">{r.facts.procurement_method}</Fact>}
                      {r.facts.project && <Fact label="Project">{r.facts.project}</Fact>}
                      {r.facts.reference && <Fact label="Reference"><span className="mono">{r.facts.reference}</span></Fact>}
                    </dl>

                    <div className="subhead">Fact quote in source context</div>
                    {detail.quote_context ? <Context ctx={detail.quote_context} /> : <div className="help">No quote.</div>}
                    {r.facts.fact_quote && (
                      <div className="quote-meta mono">
                        <span>offset {r.facts.fact_quote.char_start}-{r.facts.fact_quote.char_end}</span>
                        <span>lang {r.facts.fact_quote.lang}</span>
                        <span title={r.source.snapshot_sha256_redacted}>snapshot sha256 {short(r.source.snapshot_sha256_redacted, 16)}</span>
                      </div>
                    )}

                    {detail.span_contexts.length > 0 && (
                      <>
                        <div className="subhead">Evidence spans</div>
                        {detail.span_contexts.map((s) => (
                          <div key={s.id} style={{ marginBottom: 8 }}>
                            <div className="help">
                              Span {s.id} supports <span className="mono">{s.supports}</span> · offset {s.char_start}-{s.char_end}
                            </div>
                            {s.text === r.facts.fact_quote?.text ? <div className="help">Same text as the fact quote above.</div> : s.context && <Context ctx={s.context} />}
                          </div>
                        ))}
                      </>
                    )}

                    <div className="subhead">Citation gate</div>
                    <Checklist checks={r.gate.checks} />

                    <div className="subhead">Licence and attribution</div>
                    <div className="help">
                      {r.source.attribution}. Licence: <a href={r.source.licence_url} target="_blank" rel="noreferrer">{r.source.licence}</a>. Retrieved {dateTime(r.source.retrieved_at)}; URL checked {dateTime(r.source.url_check.checked_at)} (HTTP {r.source.url_check.status ?? "-"}
                      {r.source.url_check.content_confirmed ? ", notice confirmed via official API" : ""}).
                    </div>
                  </div>
                </section>
              </div>

              <div className="stack">
                {a && b ? (
                  <section className="panel model" aria-label="Model assessment">
                    <div className="panel-head">
                      <h3>Model assessment</h3>
                      <span className="model-tag">Model</span>
                      <span className="right help">Computed, not a fact</span>
                    </div>
                    <div className="panel-body">
                      <div className="big-scores">
                        <div className="big-score">
                          <div className="label">Opportunity</div>
                          <div className="value" data-testid="score-o">{score(a.opportunity)}<small>/100</small></div>
                        </div>
                        <div className="big-score">
                          <div className="label">Relevance</div>
                          <div className="value" data-testid="score-r">{score(a.relevance)}<small>/100</small></div>
                        </div>
                        <div className="big-score">
                          <div className="label">Confidence</div>
                          <div className="value">{score(a.confidence, 2)}<small>{a.confidence_band}</small></div>
                        </div>
                      </div>

                      <div className="subhead">Why this relevance</div>
                      <table className="kv">
                        <tbody>
                          <tr>
                            <td><abbr title="Weight of the best-matching official CPV code (or World Bank works category)">Category witness</abbr></td>
                            <td className="mono">{b.witness_basis.category ?? "no category"}</td>
                            <td className="num">{b.witnesses.category.toFixed(2)}</td>
                          </tr>
                          <tr>
                            <td><abbr title="Strongest keyword family found in a gate-verified evidence span (maximum, not sum)">Keyword witness</abbr></td>
                            <td className="mono">{b.witness_basis.keyword ?? "no keyword evidence"}</td>
                            <td className="num">{b.witnesses.keyword.toFixed(2)}</td>
                          </tr>
                          <tr>
                            <td>
                              <abbr title="Embedding similarity to formwork prototype texts; capped at 0.40 so AI alone can never exceed relevance 40">Semantic witness</abbr>
                              <span className="ai-label">AI</span>
                            </td>
                            <td className="mono">{b.witness_basis.semantic ?? "not available"}</td>
                            <td className="num">{b.witnesses.semantic.toFixed(2)}</td>
                          </tr>
                          <tr>
                            <td><abbr title="Design-only, maintenance-only or renovation work lowers relevance">Penalty</abbr></td>
                            <td className="mono">{b.penalty_basis ?? "none"}</td>
                            <td className="num">{b.penalty.toFixed(2)}</td>
                          </tr>
                        </tbody>
                      </table>
                      <div className="help mono" style={{ marginTop: 4 }}>
                        R = 100 x [1 - (1-{b.witnesses.category.toFixed(2)})(1-{b.witnesses.keyword.toFixed(2)})(1-{b.witnesses.semantic.toFixed(2)})] x (1-{b.penalty.toFixed(2)}) = {score(a.relevance)}
                      </div>

                      <div className="subhead">Why this opportunity</div>
                      <table className="kv">
                        <thead>
                          <tr>
                            <th>Factor</th>
                            <th className="num">Value</th>
                            <th className="num">Exponent</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td><abbr title="Relevance divided by 100">Relevance r</abbr></td>
                            <td className="num">{b.factors.relevance.toFixed(3)}</td>
                            <td className="num">{b.exponents.relevance}</td>
                          </tr>
                          <tr>
                            <td><abbr title="1.0 for EUR 1M-50M, the SME's sweet spot; 0.5 if the value is unknown">Size fit S</abbr></td>
                            <td className="num">{b.factors.size_fit.toFixed(3)}</td>
                            <td className="num">{b.exponents.size_fit}</td>
                          </tr>
                          <tr>
                            <td><abbr title="Stage weight halved every half-life since publication">Timing T</abbr></td>
                            <td className="num">{b.factors.timing.toFixed(3)}</td>
                            <td className="num">{b.exponents.timing}</td>
                          </tr>
                          <tr>
                            <td><abbr title="Named contact (winner or buyer) times access for foreign bidders">Actionability A</abbr></td>
                            <td className="num">{b.factors.actionability.toFixed(3)}</td>
                            <td className="num">{b.exponents.actionability}</td>
                          </tr>
                        </tbody>
                      </table>
                      <div className="help mono" style={{ marginTop: 4 }}>
                        O = 100 x r^{b.exponents.relevance} x S^{b.exponents.size_fit} x T^{b.exponents.timing} x A^{b.exponents.actionability} = {score(a.opportunity)}
                      </div>

                      <div className="subhead">Confidence</div>
                      <div className="help">
                        Coverage {b.coverage.toFixed(2)} (inputs present: {Object.entries(b.present).filter(([, v]) => v).map(([k]) => k.replace("_", " ")).join(", ")}) x agreement {b.agreement.toFixed(2)} = {a.confidence.toFixed(2)}
                      </div>

                      <div className="subhead">Provenance of this score</div>
                      <div className="help mono">
                        config v{a.config_version} · sha256 {short(a.config_sha256, 16)}
                        <br />
                        embedding {a.models.embedding.split("@")[0]}@{short(a.models.embedding.split("@")[1], 8)}
                      </div>
                    </div>
                  </section>
                ) : (
                  <section className="panel">
                    <div className="panel-body help">This candidate was not scored because no quotable sentence passed the gate.</div>
                  </section>
                )}

                {d && (
                  <section className="panel rules" aria-label="Derived by rules">
                    <div className="panel-head">
                      <h3>Derived by rules</h3>
                      <span className="chip rule">Rule</span>
                      <span className="right help">Deterministic, no model</span>
                    </div>
                    <div className="panel-body">
                      <table className="kv">
                        <tbody>
                          <tr><td>Stage</td><td>{d.rules.stage}</td></tr>
                          <tr><td>Demand</td><td>{d.rules.demand_type}</td></tr>
                          <tr><td>Access</td><td>{d.rules.procurement_access}</td></tr>
                          <tr><td>Segment</td><td>{d.segment.label} <span className="mono help">{d.segment.derived_from.join(", ")}</span></td></tr>
                          <tr><td>Value in EUR</td><td>{fullEur(d.value_eur)} {d.rules.value_eur ? <span className="help mono">{d.rules.value_eur}</span> : null}</td></tr>
                          <tr><td>Age</td><td>{d.age_days} days at the as-of date</td></tr>
                        </tbody>
                      </table>
                      {r.facts.related_notices.length > 0 && <div className="help" style={{ marginTop: 6 }}>Same procedure: {r.facts.related_notices.join(", ")}</div>}
                      {detail.selection?.reason && <div className="help" style={{ marginTop: 6 }}>Selection: {detail.selection.reason}</div>}
                    </div>
                  </section>
                )}

                <section className="panel" aria-label="Review">
                  <div className="panel-head">
                    <h3>Review</h3>
                  </div>
                  <div className="panel-body">
                    <div className="status-group" role="group" aria-label="Status">
                      {STATUSES.map((s) => (
                        <button key={s} type="button" aria-pressed={detail.status === s} disabled={saving} onClick={() => detail.status !== s && void setStatus(s)}>
                          {s[0].toUpperCase() + s.slice(1)}
                        </button>
                      ))}
                    </div>
                    <ul className="history" aria-label="Status history">
                      {detail.history.length === 0 && <li>No status changes yet.</li>}
                      {detail.history.map((h, i) => (
                        <li key={i}>
                          {dateTime(h.at)}: {h.from_status} {"→"} {h.to_status} by {h.reviewer ?? "unknown"}
                          {h.note ? ` (${h.note})` : ""}
                        </li>
                      ))}
                    </ul>
                    <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                      <button type="button" className="btn" onClick={() => void reverify("offline")} disabled={verifying !== null}>
                        {verifying === "offline" ? "Verifying…" : "Re-verify offline"}
                      </button>
                      <button type="button" className="btn" onClick={() => void reverify("live")} disabled={verifying !== null}>
                        {verifying === "live" ? "Fetching source…" : "Re-verify live"}
                      </button>
                      <button type="button" className="btn" onClick={() => void copyCitation()}>
                        Copy citation
                      </button>
                      <Link className="btn" to={`/gate-lab?record=${encodeURIComponent(r.id)}`}>
                        Test in Gate Lab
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
                          {verifyResult.passed ? "All checks passed" : "Verification failed"} ({verifyResult.mode}, {dateTime(verifyResult.verified_at)})
                        </div>
                        <Checklist checks={verifyResult.checks} />
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
