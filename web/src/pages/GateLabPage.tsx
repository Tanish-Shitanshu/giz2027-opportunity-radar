import { ArrowLeftRight, Ban, Brackets, Check, Copy, Hash, Languages, MinusCircle, PenLine, Play, Repeat, Scissors, SkipForward, Type } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import CharDiff from "../components/CharDiff";
import NeedleMeter from "../components/NeedleMeter";
import { StampGlyph } from "../components/LineArt";
import { Button, Select, SheetHead } from "../components/kit";
import SourceViewer from "../components/SourceViewer";
import { ErrorState } from "../components/ui";
import { CheckCardPopover, useCheckCards } from "../components/CheckCard";
import { CHECK_LABEL } from "../format";
import { useMotionOK } from "../hooks/motion";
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

interface ArenaRow {
  code: string;
  label: string;
  status: "pending" | "running" | "caught" | "genuine" | "na";
  failed?: string[];
  fuzzy?: number;
  fuzzyAccepts?: boolean;
  text?: string;
}

/** A number that rolls up from below whenever it changes. */
function Roll({ value }: { value: number }) {
  const ok = useMotionOK();
  return (
    <span className="roll">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={value} initial={ok ? { y: "100%", opacity: 0 } : false} animate={{ y: 0, opacity: 1 }} exit={ok ? { y: "-100%", opacity: 0 } : { opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 30 }}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

const PRESET: Record<string, { icon: typeof Type; text: string }> = {
  invented_sentence: { icon: PenLine, text: "Appends a plausible sentence the notice never contained" },
  char_substitution: { icon: Type, text: "Changes one letter, the smallest possible hallucination" },
  number_alteration: { icon: Hash, text: "Alters a quantity, a date or an amount" },
  word_swap: { icon: ArrowLeftRight, text: "Swaps two adjacent words" },
  negation: { icon: MinusCircle, text: "Inserts a negation that flips the meaning" },
  entity_substitution: { icon: Repeat, text: "Replaces a place or organisation name" },
  splice: { icon: Scissors, text: "Joins two real sentences that are not adjacent" },
  borrowed: { icon: Copy, text: "Takes a real quote from a different notice" },
  ellipsis_join: { icon: Brackets, text: "Shortens the quote with an ellipsis" },
  translation: { icon: Languages, text: "Translates the quote, so the words no longer match" },
};

/** Plain-words reason for each failing check. */
const WHY: Record<string, string> = {
  G3_QUOTE_PRESENT: "the text is not an exact substring of the source",
  G4_QUOTE_LENGTH: "the quote must be 8 to 60 words",
  G5_QUOTE_UNEDITED: "ellipses and square brackets mark an edited quote",
  G6_QUOTE_NO_PII: "the quote looks like it contains personal data",
  G9_EVIDENCE_BINDING: "an evidence span no longer matches",
  G8_FIELD_GROUNDING: "a fact value was not found in the source",
};

export default function GateLabPage() {
  useTitle("Gate Lab");
  const { meta, toast } = useApp();
  const ok = useMotionOK();
  const [sp, setSp] = useSearchParams();
  const [records, setRecords] = useState<Summary[] | null>(null);
  const [operators, setOperators] = useState<{ code: string; label: string }[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [quote, setQuote] = useState("");
  const [typing, setTyping] = useState(false);
  const [result, setResult] = useState<CheckResponse | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [applied, setApplied] = useState<string | null>(null);
  const [redteam, setRedteam] = useState<RedteamReport | null | undefined>(undefined);
  const debounced = useDebounced(quote, 150);
  const reqId = useRef(0);
  const typeTimer = useRef(0);
  const autoAttack = useRef<string | null>(sp.get("attack"));
  const recordId = sp.get("record") || records?.[0]?.id || "";
  const [scanKey, setScanKey] = useState(0);
  const [arena, setArena] = useState<ArenaRow[] | null>(null);
  const [arenaRunning, setArenaRunning] = useState(false);
  const skipRef = useRef(false);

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

  const typeOut = useCallback(
    (text: string) => {
      window.clearInterval(typeTimer.current);
      if (!ok) {
        setQuote(text);
        setTyping(false);
        return;
      }
      setTyping(true);
      const steps = 24;
      let k = 0;
      typeTimer.current = window.setInterval(() => {
        k++;
        setQuote(text.slice(0, Math.ceil((text.length * k) / steps)));
        if (k >= steps) {
          window.clearInterval(typeTimer.current);
          setTyping(false);
        }
      }, 22);
    },
    [ok],
  );
  useEffect(() => () => window.clearInterval(typeTimer.current), []);

  const applyPreset = useCallback(
    async (code: string, d: RecordDetail | null = detail) => {
      if (!d) return;
      try {
        const res = await api<{ mutated: string }>("/api/gate/mutate", { method: "POST", body: JSON.stringify({ record_id: d.record.id, operator: code }) });
        setApplied(code);
        typeOut(res.mutated);
      } catch (e) {
        toast({ message: (e as Error).message, tone: "error" }, 5000);
      }
    },
    [detail, toast, typeOut],
  );

  const typeAsync = (text: string) =>
    new Promise<void>((resolve) => {
      window.clearInterval(typeTimer.current);
      const steps = 18;
      let k = 0;
      typeTimer.current = window.setInterval(() => {
        k++;
        setQuote(text.slice(0, Math.ceil((text.length * k) / steps)));
        if (k >= steps || skipRef.current) {
          window.clearInterval(typeTimer.current);
          setQuote(text);
          resolve();
        }
      }, 18);
    });

  const runArena = async () => {
    if (!detail || arenaRunning) return;
    skipRef.current = false;
    setArenaRunning(true);
    setTyping(true);
    setApplied(null);
    setArena(operators.map((o) => ({ code: o.code, label: o.label, status: "pending" })));
    const patch = (i: number, p: Partial<ArenaRow>) => setArena((rs) => rs?.map((r, k) => (k === i ? { ...r, ...p } : r)) ?? rs);
    try {
      for (let i = 0; i < operators.length; i++) {
        const op = operators[i];
        patch(i, { status: "running" });
        let mutated: string;
        try {
          mutated = (await api<{ mutated: string }>("/api/gate/mutate", { method: "POST", body: JSON.stringify({ record_id: detail.record.id, operator: op.code }) })).mutated;
        } catch {
          patch(i, { status: "na" });
          continue;
        }
        if (ok && !skipRef.current) await typeAsync(mutated);
        else setQuote(mutated);
        setScanKey((k) => k + 1);
        const res = await api<CheckResponse>("/api/gate/check", { method: "POST", body: JSON.stringify({ record_id: detail.record.id, quote: mutated }) });
        setResult(res);
        patch(i, { text: mutated, status: res.passed ? "genuine" : "caught", failed: res.checks.filter((c) => !c.passed && !c.skipped).map((c) => c.code), fuzzy: res.fuzzy_baseline.score, fuzzyAccepts: res.fuzzy_baseline.would_accept });
        if (ok && !skipRef.current) await sleep(260);
      }
    } catch (e) {
      toast({ message: `Arena stopped: ${(e as Error).message}`, tone: "error" }, 6000);
    } finally {
      setArenaRunning(false);
      setTyping(false);
    }
  };

  useEffect(() => {
    if (!recordId) return;
    setDetail(null);
    setSnapshot(null);
    setResult(null);
    setApplied(null);
    setArena(null);
    api<RecordDetail>(`/api/records/${encodeURIComponent(recordId)}`)
      .then((d) => {
        setDetail(d);
        setQuote(d.record.facts.fact_quote?.text ?? "");
        if (autoAttack.current) {
          const code = autoAttack.current;
          autoAttack.current = null;
          window.setTimeout(() => void applyPreset(code, d), ok ? 500 : 0);
        }
        return fetch(`/api/records/${encodeURIComponent(recordId)}/snapshot?normalized=true`).then((r) => (r.ok ? r.text() : ""));
      })
      .then((t) => setSnapshot(t ?? ""))
      .catch((e: Error) => setListError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordId]);

  useEffect(() => {
    if (!detail || !debounced || typing) return;
    const mine = ++reqId.current;
    setScanKey((k) => k + 1);
    setChecking(true);
    setCheckError(null);
    api<CheckResponse>("/api/gate/check", { method: "POST", body: JSON.stringify({ record_id: detail.record.id, quote: debounced }) })
      .then((res) => {
        if (mine === reqId.current) setResult(res);
      })
      .catch((e: Error) => mine === reqId.current && setCheckError(e.message))
      .finally(() => mine === reqId.current && setChecking(false));
  }, [debounced, detail, typing]);

  const original = detail?.record.facts.fact_quote?.text ?? "";
  const pending = checking || typing || quote !== debounced;
  const checks: GateCheck[] = useMemo(() => {
    if (result) return result.checks;
    return (meta?.check_codes ?? []).map((code) => ({ code, passed: false, detail: "" }));
  }, [result, meta]);
  const verdict = pending || !result ? "pending" : result.passed ? "pass" : "fail";
  const failed = result?.checks.filter((c) => !c.passed && !c.skipped) ?? [];
  const passedN = result?.checks.filter((c) => c.passed || c.skipped).length ?? 0;
  const q = detail?.record.facts.fact_quote;
  const cards = useCheckCards();

  return (
    <div className="page">
      <SheetHead no="04 / INSPECTION BENCH" title="Gate Lab" purpose="Edit a fact quote or launch an attack and watch the deterministic citation gate decide, next to what a close-enough matcher would do. Nothing here changes the stored records." />
      {listError && <ErrorState message={listError} onRetry={loadLists} />}
      {!listError && (
        <>
          <div className="panel" style={{ marginBottom: 16 }}>
            <div className="panel-body" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 320 }} className="bench-picker">
                <Select
                  label="Record to test"
                  value={recordId}
                  onChange={(v) => setSp({ record: v })}
                  disabled={!records}
                  options={(records ?? []).map((r) => ({ value: r.id, label: `${r.market} · ${r.id} · ${r.title_original.slice(0, 60)}` }))}
                />
              </div>
              {detail && (
                <Link to={`/records/${encodeURIComponent(detail.record.id)}`} className="btn" style={{ alignSelf: "flex-end" }}>
                  Open record
                </Link>
              )}
            </div>
          </div>

          <div className="bench">
            <section className="panel fact-panel" aria-label="Source">
              <div className="panel-head">
                <h3>Source snapshot · verified</h3>
                {q && (
                  <span className="right mono help">
                    genuine quote at {q.char_start}-{q.char_end}
                  </span>
                )}
              </div>
              <div className="panel-body">
                <div className="subhead" style={{ marginTop: 0 }}>Character diff against the source window</div>
                {detail && <CharDiff source={original} quote={quote} range={q ? `${q.char_start}-${q.char_end}` : undefined} />}
                <div className="subhead">Close enough vs exact</div>
                <div className="meters" data-testid="meters">
                  <div className="meter fuzzy" data-testid="fuzzy-baseline">
                    <h4>Fuzzy similarity · partial ratio</h4>
                    {result && !pending ? (
                      <>
                        <NeedleMeter value={result.fuzzy_baseline.score} threshold={result.fuzzy_baseline.threshold} label="Fuzzy similarity" display={`${result.fuzzy_baseline.score.toFixed(1)}%`} tone="model" />
                        <span className={`verdict-word ${result.fuzzy_baseline.would_accept ? "accept" : "reject"}`}>would {result.fuzzy_baseline.would_accept ? "ACCEPT" : "REJECT"}</span>
                        <span className="help">threshold {result.fuzzy_baseline.threshold}, as in the red-team baseline</span>
                      </>
                    ) : (
                      <div className="skeleton" style={{ width: 160, height: 96 }} />
                    )}
                  </div>
                  <div className="meter gate">
                    <h4>Citation gate · exact</h4>
                    {result && !pending ? (
                      <>
                        <NeedleMeter value={passedN} max={result.checks.length} threshold={result.checks.length} label="Checks passed" display={`${passedN}/${result.checks.length}`} tone={result.passed ? "fact" : "reject"} />
                        <span className={`verdict-word ${result.passed ? "pass" : "reject"}`}>{result.passed ? "ACCEPT" : `REJECT (${failed.map((c) => c.code.split("_")[0]).join(", ")})`}</span>
                        <span className="help">any single failure rejects</span>
                      </>
                    ) : (
                      <div className="skeleton" style={{ width: 160, height: 96 }} />
                    )}
                  </div>
                </div>
                {result && !pending && result.fuzzy_baseline.would_accept && !result.passed && <p className="help" style={{ marginBottom: 0 }}>This is exactly the kind of altered quote that close-enough matching lets through.</p>}
                <div className="subhead">Source snapshot · genuine quote highlighted</div>
                {snapshot === null ? (
                  <div className="source-viewer" aria-busy="true">
                    <div className="skeleton" style={{ width: "90%", marginBottom: 8 }} />
                    <div className="skeleton" style={{ width: "70%" }} />
                  </div>
                ) : (
                  <SourceViewer text={snapshot} quote={q ?? null} spans={[]} lit={null} maxHeight={260} />
                )}

              </div>
            </section>

            <div className="stack">
              <section className="panel model-panel" aria-label="Quote under test">
                <div className="panel-head">
                  <h3>Fact quote under test</h3>
                  <span className="right">
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => {
                        window.clearInterval(typeTimer.current);
                        setTyping(false);
                        setQuote(original);
                        setApplied(null);
                      }}
                      disabled={!detail || quote === original}
                    >
                      Reset to genuine quote
                    </button>
                  </span>
                </div>
                <div className="panel-body">
                  <div className="quote-box">
                    {ok && <span key={scanKey} className="quote-scan" aria-hidden="true" />}
                  <textarea
                    value={quote}
                    onChange={(e) => {
                      window.clearInterval(typeTimer.current);
                      setTyping(false);
                      setQuote(e.target.value);
                      setApplied(null);
                    }}
                    aria-label="Fact quote under test"
                    disabled={!detail || arenaRunning}
                    spellCheck={false}
                  />
                  </div>
                  <div className={`verdict ${verdict}`} data-testid="gate-verdict" data-verdict={verdict} aria-live="polite">
                    {verdict !== "pending" && <StampGlyph size={18} />}
                    {verdict === "pending" ? "Checking…" : verdict === "pass" ? "Accepted: the quote is verifiable in the source" : `Rejected: ${failed.map((c) => c.code).join(", ")}`}
                  </div>
                  {checkError && <div className="banner error">{checkError}</div>}
                  <ul className="gate-rows" data-testid="gate-checklist">
                    {checks.map((c) => {
                      const state = pending || !result ? "pending" : c.skipped ? "skip" : c.passed ? "pass" : "fail";
                      return (
                        <motion.li key={c.code} className={state} data-code={c.code} data-state={state} layout={false} animate={state === "fail" && ok ? { x: [0, -3, 3, -2, 2, 0] } : { x: 0 }} transition={{ duration: 0.3 }}>
                          <span className="icon" aria-hidden="true">
                            {state === "pass" ? "✓" : state === "fail" ? "✗" : state === "skip" ? "–" : "·"}
                          </span>
                          <button type="button" className="code gate-code-btn" {...cards.cellProps(c.code)} disabled={state === "pending"} aria-label={`${c.code.split("_")[0]} ${CHECK_LABEL[c.code] ?? c.code}: ${state}. Open the check card`}>
                            {c.code.split("_")[0]}
                          </button>
                          <span>{CHECK_LABEL[c.code] ?? c.code}</span>
                          <span className="detail">
                            {state === "pending" ? "checking…" : c.detail}
                            {state === "fail" && <span className="why">{c.code}: {WHY[c.code] ?? "this check failed"}</span>}
                            {state !== "pending" && c.warning && <span style={{ color: "var(--signal-700)", display: "block" }}>{c.warning}</span>}
                          </span>
                        </motion.li>
                      );
                    })}
                  </ul>
                  {detail && result && !pending && <CheckCardPopover checks={result.checks} detail={detail} quote={debounced} state={cards} />}
                  <p className="help" style={{ marginBottom: 0 }}>Re-runs 150 ms after you stop typing, against the real gate endpoint.</p>
                </div>
              </section>

              <section className="panel" aria-label="Attack presets">
                <div className="panel-head">
                  <h3>Attack presets</h3>
                  <span className="right help">the ten red-team mutation operators</span>
                </div>
                <div className="panel-body">
                  <div className="presets-grid">
                    {operators.map((op) => {
                      const P = PRESET[op.code] ?? { icon: Ban, text: "" };
                      return (
                        <button key={op.code} type="button" className="preset" aria-pressed={applied === op.code} onClick={() => void applyPreset(op.code)} disabled={!detail} data-operator={op.code}>
                          <P.icon size={16} aria-hidden="true" />
                          <b>{op.label}</b>
                          <span>{P.text}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            </div>
          </div>
        </>
      )}

      {!listError && (
        <section className="arena" aria-label="Run all attacks" data-testid="arena">
          <div className="arena-head">
            <div>
              <div className="label-xs">04.1 · Arena</div>
              <h2>Run all ten attacks on this record</h2>
              <p className="help">Each attack types itself into the quote and is checked by the real gate endpoint; the fuzzy column is the same baseline as the red-team report.</p>
            </div>
            <div className="arena-actions">
              {arenaRunning ? (
                <Button onClick={() => (skipRef.current = true)}>
                  <SkipForward size={14} aria-hidden="true" /> Skip
                </Button>
              ) : (
                <Button variant="primary" size="l" onClick={() => void runArena()} disabled={!detail || operators.length === 0}>
                  <Play size={14} aria-hidden="true" /> Run all attacks
                </Button>
              )}
            </div>
          </div>
          {arena && (() => {
            const attacked = arena.filter((r) => r.status === "caught" || r.status === "genuine");
            const caught = arena.filter((r) => r.status === "caught").length;
            const fuzzy = attacked.filter((r) => r.fuzzyAccepts).length;
            const done = !arenaRunning;
            return (
              <>
                <div className={`arena-score ${done ? "done" : ""}`} data-testid="arena-score" data-attacked={attacked.length} data-caught={caught} data-fuzzy={fuzzy} data-done={done}>
                  <div className="board fact">
                    <span className="board-label">Gate caught</span>
                    <span className="board-num">
                      <Roll value={caught} />
                      <span className="board-of">/{attacked.length}</span>
                    </span>
                  </div>
                  <div className="board model">
                    <span className="board-label">Fuzzy would accept</span>
                    <span className="board-num">
                      <Roll value={fuzzy} />
                      <span className="board-of">/{attacked.length}</span>
                    </span>
                  </div>
                  <span className="sr-only">
                    Gate caught {caught}/{attacked.length} · Fuzzy would have accepted {fuzzy}/{attacked.length}
                  </span>
                  {!done && <span className="board-run">running…</span>}
                </div>
                {done && attacked.length > 0 && (
                  <p className="arena-summary" data-testid="arena-summary">
                    {caught} of {attacked.length} caught. Close-enough matching would have let {fuzzy} through.
                  </p>
                )}
                <ol className="arena-rows">
                  {arena
                    .filter((r) => r.status !== "pending")
                    .map((r) => {
                      const P = PRESET[r.code] ?? { icon: Ban, text: "" };
                      return (
                        <motion.li key={r.code} className={r.status} initial={ok ? { opacity: 0, x: -12 } : false} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }}>
                          <P.icon size={16} aria-hidden="true" />
                          <span className="a-main">
                            <span className="a-label">{r.label}</span>
                            {r.text && <span className="a-text">“{r.text.length > 110 ? r.text.slice(0, 110) + "…" : r.text}”</span>}
                          </span>
                          <span className="a-gate">
                            {r.status === "caught" ? (
                              <motion.span className="a-stamp" initial={ok ? { scale: 1.6, rotate: -14, opacity: 0 } : false} animate={{ scale: 1, rotate: -4, opacity: 1 }} transition={{ type: "spring", stiffness: 420, damping: 18 }}>
                                <StampGlyph size={14} /> Caught · {r.failed?.map((c) => c.split("_")[0]).join(", ")}
                              </motion.span>
                            ) : r.status === "genuine" ? (
                              <>
                                <Check size={13} aria-hidden="true" /> genuine text, not counted
                              </>
                            ) : r.status === "na" ? (
                              "does not apply to this quote"
                            ) : (
                              "checking…"
                            )}
                          </span>
                          <span className={`a-fuzzy ${r.fuzzyAccepts ? "acc" : ""}`}>{r.fuzzy !== undefined ? `fuzzy ${r.fuzzy.toFixed(1)} · ${r.fuzzyAccepts ? "would accept" : "would reject"}` : ""}</span>
                        </motion.li>
                      );
                    })}
                </ol>
              </>
            );
          })()}
        </section>
      )}

      <section className="panel" style={{ marginTop: 16 }}>
        <div className="panel-head">
          <h3>Red-team results · all 50 shipped quotes</h3>
          <span className="right help mono">reports/redteam.json · generated by 'radar redteam'</span>
        </div>
        <div className="panel-body">
          {redteam === undefined && <div className="skeleton" style={{ width: "40%" }} />}
          {redteam === null && <div className="help">No red-team report yet. Run 'radar redteam' to generate reports/redteam.json.</div>}
          {redteam && (
            <div className="cols-2">
              <div>
                <div className="subhead" style={{ marginTop: 0 }}>
                  Accepted by the fuzzy baseline, per attack (gate: none accepted)
                </div>
                <div className="op-bars" data-testid="fuzzy-bars">
                  <AnimatePresence>
                    {redteam.operators.map((o, i) => (
                      <div className="op-bar" key={o.code}>
                        <span>{o.label}</span>
                        <span className="track" title={`${o.fuzzy_accepted} of ${o.applicable} accepted by fuzzy matching`}>
                          <motion.i className="fz" style={{ width: `${o.applicable ? (o.fuzzy_accepted / o.applicable) * 100 : 0}%` }} initial={ok ? { scaleX: 0 } : false} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.5, delay: ok ? i * 0.05 : 0 }} />
                        </span>
                        <span className="v">
                          {o.fuzzy_accepted}/{o.applicable} fuzzy
                        </span>
                      </div>
                    ))}
                  </AnimatePresence>
                </div>
                <p className="help">Dashed bars: share a close-enough matcher (partial ratio ≥ {redteam.fuzzy_threshold}) would accept. The gate rejected every one.</p>
              </div>
              <table className="kv" data-testid="redteam-table">
                <thead>
                  <tr>
                    <th>Attack</th>
                    <th className="num">Applicable</th>
                    <th className="num">Rejected by gate</th>
                    <th className="num">Rate</th>
                    <th className="num">Fuzzy accepts</th>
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
                    <td>
                      <strong>All attacks</strong>
                    </td>
                    <td className="num">
                      <strong>{redteam.totals.mutations}</strong>
                    </td>
                    <td className="num">
                      <strong>{redteam.totals.rejected}</strong>
                    </td>
                    <td className="num">
                      <strong>{(redteam.totals.rejection_rate * 100).toFixed(1)}%</strong>
                    </td>
                    <td className="num">
                      <strong>{redteam.totals.fuzzy_accepted}</strong>
                    </td>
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
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
