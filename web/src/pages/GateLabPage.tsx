import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { Checklist, ErrorState } from "../components/ui";
import { useApp, useDebounced, useTitle } from "../state";
import type { GateCheck, GateResult, RecordDetail, Summary } from "../types";

interface CheckResponse extends GateResult {
  fuzzy_baseline: { score: number; would_accept: boolean; threshold: number };
}

interface RedteamOperator {
  code: string;
  label: string;
  applicable: number;
  rejected: number;
  rejection_rate: number | null;
  fuzzy_accepted: number;
}

interface RedteamReport {
  operators: RedteamOperator[];
  totals: { mutations: number; rejected: number; rejection_rate: number; genuine: number; false_rejections: number; false_rejection_rate: number; fuzzy_accepted: number; fuzzy_acceptance_rate: number };
  fuzzy_threshold: number;
}

function diffWords(original: string, edited: string) {
  const a = original.split(" ");
  const b = edited.split(" ");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }
  return {
    head: a.slice(0, start).join(" "),
    removed: a.slice(start, endA + 1).join(" "),
    added: b.slice(start, endB + 1).join(" "),
    tail: a.slice(endA + 1).join(" "),
  };
}

export default function GateLabPage() {
  useTitle("Gate Lab");
  const { meta, toast } = useApp();
  const [sp, setSp] = useSearchParams();
  const [records, setRecords] = useState<Summary[] | null>(null);
  const [operators, setOperators] = useState<{ code: string; label: string }[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [quote, setQuote] = useState("");
  const [result, setResult] = useState<CheckResponse | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [applied, setApplied] = useState<string | null>(null);
  const [redteam, setRedteam] = useState<RedteamReport | null | undefined>(undefined);
  const debounced = useDebounced(quote, 300);
  const reqId = useRef(0);
  const recordId = sp.get("record") || records?.[0]?.id || "";

  const loadLists = useCallback(() => {
    setListError(null);
    Promise.all([api<{ items: Summary[] }>("/api/records"), api<{ code: string; label: string }[]>("/api/gate/operators"), api<{ redteam: RedteamReport | null }>("/api/validation")])
      .then(([r, ops, v]) => {
        setRecords(r.items);
        setOperators(ops);
        setRedteam(v.redteam);
      })
      .catch((e: Error) => setListError(e.message));
  }, []);
  useEffect(loadLists, [loadLists]);

  useEffect(() => {
    if (!recordId) return;
    setDetail(null);
    setResult(null);
    setApplied(null);
    api<RecordDetail>(`/api/records/${encodeURIComponent(recordId)}`)
      .then((d) => {
        setDetail(d);
        setQuote(d.record.facts.fact_quote?.text ?? "");
      })
      .catch((e: Error) => setListError(e.message));
  }, [recordId]);

  useEffect(() => {
    if (!detail || !debounced) return;
    const mine = ++reqId.current;
    setChecking(true);
    setCheckError(null);
    api<CheckResponse>("/api/gate/check", { method: "POST", body: JSON.stringify({ record_id: detail.record.id, quote: debounced }) })
      .then((res) => {
        if (mine === reqId.current) setResult(res);
      })
      .catch((e: Error) => mine === reqId.current && setCheckError(e.message))
      .finally(() => mine === reqId.current && window.setTimeout(() => setChecking(false), 180));
  }, [debounced, detail]);

  const original = detail?.record.facts.fact_quote?.text ?? "";
  const pending = checking || quote !== debounced;
  const checks: GateCheck[] = useMemo(() => {
    if (result) return result.checks;
    return (meta?.check_codes ?? []).map((code) => ({ code, passed: false, detail: "" }));
  }, [result, meta]);

  const applyPreset = async (code: string) => {
    if (!detail) return;
    try {
      const res = await api<{ mutated: string }>("/api/gate/mutate", { method: "POST", body: JSON.stringify({ record_id: detail.record.id, operator: code }) });
      setQuote(res.mutated);
      setApplied(code);
    } catch (e) {
      toast({ message: (e as Error).message, tone: "error" }, 5000);
    }
  };

  const diff = quote !== original ? diffWords(original, quote) : null;
  const verdict = pending ? "pending" : result?.passed ? "pass" : "fail";

  return (
    <div className="page">
      <div className="page-head">
        <h2>Gate Lab</h2>
        <p>Edit a fact quote or apply a hallucination preset and watch the deterministic citation gate decide. Nothing here changes the stored records.</p>
      </div>
      {listError && <ErrorState message={listError} onRetry={loadLists} />}
      {!listError && (
        <div className="lab">
          <div className="stack">
            <section className="panel">
              <div className="panel-head">
                <h3>Record</h3>
                <span className="right">
                  {detail && (
                    <Link to={`/records/${encodeURIComponent(detail.record.id)}`} className="btn small">
                      Open record
                    </Link>
                  )}
                </span>
              </div>
              <div className="panel-body">
                <select className="select" style={{ width: "100%" }} value={recordId} onChange={(e) => setSp({ record: e.target.value })} aria-label="Record to test" disabled={!records}>
                  {!records && <option>Loading records…</option>}
                  {records?.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.market} · {r.id} · {r.title_original.slice(0, 70)}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <h3>Fact quote under test</h3>
                <span className="right">
                  <button type="button" className="btn small" onClick={() => { setQuote(original); setApplied(null); }} disabled={!detail || quote === original}>
                    Reset to genuine quote
                  </button>
                </span>
              </div>
              <div className="panel-body">
                <textarea value={quote} onChange={(e) => { setQuote(e.target.value); setApplied(null); }} aria-label="Fact quote under test" disabled={!detail} spellCheck={false} />
                {diff && (
                  <div className="help diff" style={{ marginTop: 6 }} data-testid="quote-diff">
                    Change against the genuine quote: {diff.head.slice(-40)} {diff.removed && <del>{diff.removed}</del>} {diff.added && <ins>{diff.added}</ins>} {diff.tail.slice(0, 40)}
                  </div>
                )}
                <div className="subhead">Hallucination presets</div>
                <div className="presets">
                  {operators.map((op) => (
                    <button key={op.code} type="button" className="btn small" aria-pressed={applied === op.code} onClick={() => void applyPreset(op.code)} disabled={!detail} data-operator={op.code}>
                      {op.label}
                    </button>
                  ))}
                </div>
                <p className="help">Each preset applies one of the ten red-team mutation operators used in the automated evaluation.</p>
              </div>
            </section>
          </div>

          <section className="panel">
            <div className="panel-head">
              <h3>Gate result</h3>
              <span className="right help">Re-runs 300 ms after you stop typing</span>
            </div>
            <div className="panel-body">
              <div className={`verdict ${verdict}`} data-testid="gate-verdict" data-verdict={verdict}>
                {verdict === "pending" ? "Checking…" : verdict === "pass" ? "Accepted: the quote is verifiable in the source" : `Rejected: ${result?.checks.filter((c) => !c.passed).map((c) => c.code).join(", ")}`}
              </div>
              {checkError && <div className="banner error">{checkError}</div>}
              <Checklist checks={checks} pending={pending || !result} />
              {result && !pending && (
                <div className="baseline" data-testid="fuzzy-baseline">
                  Baseline for comparison: a fuzzy matcher (partial ratio, threshold {result.fuzzy_baseline.threshold}) scores this quote {result.fuzzy_baseline.score} and would {result.fuzzy_baseline.would_accept ? <strong>accept</strong> : "reject"} it.
                  {result.fuzzy_baseline.would_accept && !result.passed ? " This is exactly the kind of altered quote that close-enough matching lets through." : ""}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      <section className="panel" style={{ marginTop: 16 }}>
        <div className="panel-head">
          <h3>Red-team summary (all 50 records)</h3>
          <span className="right help">Generated by 'radar redteam'</span>
        </div>
        <div className="panel-body">
          {redteam === undefined && <div className="skeleton" style={{ width: "40%" }} />}
          {redteam === null && <div className="help">No red-team report yet. Run 'radar redteam' to generate reports/redteam.json.</div>}
          {redteam && (
            <table className="kv" data-testid="redteam-table">
              <thead>
                <tr>
                  <th>Mutation operator</th>
                  <th className="num">Applicable</th>
                  <th className="num">Rejected by gate</th>
                  <th className="num">Rejection rate</th>
                  <th className="num">Accepted by fuzzy baseline</th>
                </tr>
              </thead>
              <tbody>
                {redteam.operators.map((o) => (
                  <tr key={o.code}>
                    <td>{o.label}</td>
                    <td className="num">{o.applicable}</td>
                    <td className="num">{o.rejected}</td>
                    <td className="num">{o.rejection_rate === null ? "-" : `${(o.rejection_rate * 100).toFixed(1)}%`}</td>
                    <td className="num">{o.fuzzy_accepted}</td>
                  </tr>
                ))}
                <tr>
                  <td><strong>All mutations</strong></td>
                  <td className="num"><strong>{redteam.totals.mutations}</strong></td>
                  <td className="num"><strong>{redteam.totals.rejected}</strong></td>
                  <td className="num"><strong>{(redteam.totals.rejection_rate * 100).toFixed(1)}%</strong></td>
                  <td className="num"><strong>{redteam.totals.fuzzy_accepted}</strong></td>
                </tr>
                <tr>
                  <td>Genuine quotes (false rejections)</td>
                  <td className="num">{redteam.totals.genuine}</td>
                  <td className="num">{redteam.totals.false_rejections}</td>
                  <td className="num">{(redteam.totals.false_rejection_rate * 100).toFixed(1)}%</td>
                  <td className="num">-</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
