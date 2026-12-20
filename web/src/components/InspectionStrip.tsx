import { Check, Minus, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { CHECK_LABEL, dateTime } from "../format";
import { StampGlyph } from "./LineArt";
import { useMotionOK } from "../hooks/motion";
import type { GateCheck } from "../types";

/** G1-G10 as compact cells that tick in sequence, ending with a stamp. `replay` restarts the sequence. */
export default function InspectionStrip({ checks, mode, verifiedAt, replay }: { checks: GateCheck[]; mode: string; verifiedAt?: string | null; replay: number }) {
  const ok = useMotionOK();
  const [shown, setShown] = useState(ok ? 0 : checks.length);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!ok) {
      setShown(checks.length);
      return;
    }
    setShown(0);
    let n = 0;
    const t = window.setInterval(() => {
      n++;
      setShown(n);
      if (n >= checks.length) window.clearInterval(t);
    }, 90);
    return () => window.clearInterval(t);
  }, [replay, checks, ok]);

  useEffect(() => {
    const firstFail = checks.find((c) => !c.passed && !c.skipped);
    setOpen(firstFail ? firstFail.code : null);
  }, [checks]);

  const done = shown >= checks.length;
  const passed = checks.every((c) => c.passed || c.skipped);
  const failed = checks.filter((c) => !c.passed && !c.skipped);
  const sel = checks.find((c) => c.code === open);

  return (
    <section className="inspection" aria-label="Citation gate inspection" data-testid="inspection" data-tour="inspection">
      <div className="insp-track">
      {ok && !done && <span className="laser" style={{ left: `${(shown / checks.length) * 100}%` }} aria-hidden="true" />}
      <ol style={{ gridTemplateColumns: `repeat(${checks.length}, minmax(0, 1fr))` }}>
        {checks.map((c, i) => {
          const revealed = i < shown;
          const state = !revealed ? "pending" : c.skipped ? "skip" : c.passed ? "pass" : "fail";
          return (
            <li key={c.code}>
              <button
                type="button"
                className={`insp-cell ${state} ${revealed && c.warning ? "warn" : ""} ${state === "fail" && ok ? "shake" : ""}`}
                aria-expanded={open === c.code}
                aria-label={`${c.code.split("_")[0]} ${CHECK_LABEL[c.code] ?? c.code}: ${revealed ? state : "checking"}`}
                title={`${CHECK_LABEL[c.code] ?? c.code}: ${c.detail}`}
                onClick={() => setOpen((o) => (o === c.code ? null : c.code))}
                data-state={state}
              >
                <span className="code">{c.code.split("_")[0]}</span>
                {state === "pass" ? <Check aria-hidden="true" /> : state === "fail" ? <X aria-hidden="true" /> : state === "skip" ? <Minus aria-hidden="true" /> : <span aria-hidden="true">·</span>}
              </button>
            </li>
          );
        })}
      </ol>
      </div>
      <motion.div
        className={`insp-stamp ${passed ? "" : "fail"}`}
        initial={false}
        animate={done ? { opacity: 1, scale: 1, rotate: -3 } : { opacity: 0, scale: 1.4, rotate: -10 }}
        transition={ok ? { type: "spring", stiffness: 420, damping: 18 } : { duration: 0 }}
        data-testid="inspection-stamp"
      >
        <span className="stamp-row">
          <StampGlyph size={16} />
          {passed ? "Verified" : `Rejected · ${failed.map((c) => c.code.split("_")[0]).join(", ")}`}
        </span>
        <small>
          {mode === "ingest" ? "at build" : mode} · {dateTime(verifiedAt)}
        </small>
      </motion.div>
      {sel && (
        <dl className="insp-detail" aria-live="polite">
          <dt>Check</dt>
          <dd>
            <span className="mono">{sel.code}</span> · {CHECK_LABEL[sel.code] ?? sel.code}
          </dd>
          <dt>Result</dt>
          <dd style={{ color: sel.skipped ? "var(--text-3)" : sel.passed ? "var(--fact)" : "var(--reject)", fontWeight: 600 }}>{sel.skipped ? "skipped" : sel.passed ? "passed" : `failed · reason code ${sel.code}`}</dd>
          <dt>What it compared</dt>
          <dd>{sel.detail || "-"}</dd>
          {sel.warning && (
            <>
              <dt>Warning</dt>
              <dd style={{ color: "var(--signal-700)" }}>{sel.warning}</dd>
            </>
          )}
        </dl>
      )}
    </section>
  );
}
