import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { CHECK_LABEL } from "../format";
import { useApp } from "../state";
import type { GateCheck } from "../types";

export function Header() {
  const { reviewer, openReviewerDialog } = useApp();
  return (
    <header className="topbar">
      <div className="brand">
        <NavLink to="/" className="brand-title">Global Business Opportunity Radar</NavLink>
        <span className="brand-sub">Verifiable Fact-vs-AI Opportunity Radar · Construction/Formwork SME</span>
      </div>
      <nav className="nav" aria-label="Main">
        <NavLink to="/" end className={({ isActive }) => (isActive || window.location.pathname.startsWith("/records/") ? "active" : "")}>
          Radar
        </NavLink>
        <NavLink to="/gate-lab">Gate Lab</NavLink>
        <NavLink to="/method">Method</NavLink>
        <NavLink to="/audit">Data &amp; audit</NavLink>
      </nav>
      <div className="topbar-right">
        <span className="reviewer">
          Reviewer: <strong data-testid="reviewer-name">{reviewer || "not set"}</strong>
        </span>
        <button type="button" className="linklike" onClick={openReviewerDialog}>
          change
        </button>
      </div>
    </header>
  );
}

export function Dialog({ title, children, onClose, labelledBy }: { title: string; children: ReactNode; onClose?: () => void; labelledBy?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input, button, select, textarea");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      prev?.focus?.();
    };
  }, [onClose]);
  const id = labelledBy || "dialog-title";
  return (
    <div className="dialog-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function ReviewerDialog() {
  const { reviewer, setReviewer, askReviewer, closeReviewerDialog } = useApp();
  const [name, setName] = useState(reviewer);
  useEffect(() => setName(reviewer), [reviewer, askReviewer]);
  if (!askReviewer) return null;
  const valid = name.trim().length >= 2;
  const canClose = reviewer !== "";
  return (
    <Dialog title="Your name (for the review log)" onClose={canClose ? closeReviewerDialog : undefined}>
      <p>Every status change is recorded with this name in the audit log. There is no login: this is a single-user local pilot with public data only.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          setReviewer(name.trim());
          closeReviewerDialog();
        }}
      >
        <label className="field">
          <span>Name</span>
          <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Reviewer name" />
        </label>
        <div className="row">
          {canClose && (
            <button type="button" className="btn" onClick={closeReviewerDialog}>
              Cancel
            </button>
          )}
          <button type="submit" className="btn primary" disabled={!valid}>
            Save name
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function ConfirmDialog({ title, body, confirmLabel, onConfirm, onCancel, busy }: { title: string; body: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void; busy?: boolean }) {
  return (
    <Dialog title={title} onClose={onCancel} labelledBy="confirm-title">
      <p>{body}</p>
      <div className="row">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn danger" onClick={onConfirm} disabled={busy}>
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

export function Toasts() {
  const { toasts, dismiss } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone ?? ""}`}>
          <span className="grow">{t.message}</span>
          {t.actionLabel && t.onAction && (
            <button
              type="button"
              onClick={() => {
                t.onAction?.();
                dismiss(t.id);
              }}
            >
              {t.actionLabel}
            </button>
          )}
          <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
            Close
          </button>
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state error" role="alert">
      <h3>Something went wrong</h3>
      <div>{message}</div>
      {onRetry && (
        <div className="actions">
          <button type="button" className="btn" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="state">
      <h3>{title}</h3>
      {body && <div>{body}</div>}
      {action && <div className="actions">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 8, cols = 8 }: { rows?: number; cols?: number }) {
  return (
    <tbody aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i}>
          {Array.from({ length: cols }).map((__, j) => (
            <td key={j}>
              <div className="skeleton" style={{ width: `${40 + ((i * 7 + j * 13) % 50)}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

export function ScoreBar({ value }: { value: number | null }) {
  return (
    <span className="scorebar" aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
    </span>
  );
}

export function Tick() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 8.5l3.2 3L13 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function VerifiedMark({ label = "Verified" }: { label?: string }) {
  return (
    <span className="verified-mark">
      <Tick />
      {label}
    </span>
  );
}

export function Checklist({ checks, pending }: { checks: GateCheck[]; pending?: boolean }) {
  return (
    <ul className="checklist" data-testid="gate-checklist">
      {checks.map((c) => {
        const state = pending ? "pending" : c.skipped ? "skip" : c.passed ? "pass" : "fail";
        const icon = state === "pass" ? "✓" : state === "fail" ? "✗" : state === "skip" ? "–" : "…";
        return (
          <li key={c.code} className={state} data-code={c.code} data-state={state}>
            <span className="icon" aria-hidden="true">{icon}</span>
            <span>
              <span className="code">{c.code.split("_")[0]}</span> {CHECK_LABEL[c.code] ?? c.code}
            </span>
            <span className="detail">
              {pending ? "checking…" : c.detail}
              {!pending && c.warning && <span className="warn">{c.warning}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function Highlight({ text, needle }: { text: string; needle: string }) {
  const n = needle.trim();
  if (!n) return <>{text}</>;
  const i = text.toLowerCase().indexOf(n.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + n.length)}</mark>
      {text.slice(i + n.length)}
    </>
  );
}
