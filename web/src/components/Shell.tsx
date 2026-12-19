import { Command, Pause, Play, UserRound } from "lucide-react";
import { motion } from "motion/react";
import { Fragment, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { dateShort } from "../format";
import { useMotionOK } from "../hooks/motion";
import { useApp } from "../state";

export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="4.75" y="4.75" width="22.5" height="22.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4.75 16h22.5M16 4.75v22.5" stroke="currentColor" strokeOpacity="0.32" strokeWidth="1" />
      {[
        [10.4, 10.4],
        [21.6, 10.4],
        [10.4, 21.6],
        [21.6, 21.6],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.15" fill="currentColor" fillOpacity="0.55" />
      ))}
      <path d="M4.75 6.5A20.75 20.75 0 0 1 25.5 27.25" fill="none" stroke="var(--signal-500)" strokeWidth="1.5" />
      <path d="M4.75 15.5A11.75 11.75 0 0 1 16.5 27.25" fill="none" stroke="var(--signal-500)" strokeOpacity="0.55" strokeWidth="1" />
      <path d="M4.75 27.25L19.4 12.6" stroke="var(--signal-500)" strokeWidth="1.5" strokeLinecap="square" />
      <circle cx="19.4" cy="12.6" r="1.9" fill="var(--signal-500)" />
    </svg>
  );
}

const NAV = [
  { to: "/", label: "Overview", match: (p: string) => p === "/" },
  { to: "/radar", label: "Radar", match: (p: string) => p.startsWith("/radar") || p.startsWith("/records/") },
  { to: "/gate-lab", label: "Gate Lab", match: (p: string) => p.startsWith("/gate-lab") },
  { to: "/method", label: "Method", match: (p: string) => p.startsWith("/method") },
  { to: "/audit", label: "Data & audit", match: (p: string) => p.startsWith("/audit") },
];

export function Header({ onPalette, onTour }: { onPalette: () => void; onTour: () => void }) {
  const { reviewer, openReviewerDialog, meta, overview, reduceMotion, setReduceMotion } = useApp();
  const { pathname } = useLocation();
  const ok = useMotionOK();
  const v = overview?.verified;
  const allVerified = v && v.offline === v.total && v.live === v.total;
  return (
    <header className="topbar">
      <div className="topbar-row">
        <Link to="/" className="brand" aria-label="Global Business Opportunity Radar">
          <LogoMark />
          <span className="brand-text">
            <span className="brand-title">Global Business Opportunity Radar</span>
            <span className="brand-sub">Verifiable Fact-vs-AI Opportunity Radar · Construction/Formwork SME</span>
          </span>
        </Link>
        <div className="status-strip" data-testid="status-strip" aria-label="Data status">
          <span className={`live-dot ${allVerified ? "ok" : ""}`} aria-hidden="true" />
          <span>
            {v ? (
              <>
                Verified <b className="num">{v.offline}/{v.total}</b>
                <span className="dim"> offline · {v.live}/{v.total} live</span>
              </>
            ) : (
              "Verification status loading"
            )}
          </span>
          <span className="sep" aria-hidden="true" />
          <span title={meta?.config_sha256}>
            config <b>v{meta?.config_version ?? "…"}</b> <span className="dim mono">{meta?.config_sha256.slice(0, 8)}</span>
          </span>
          <span className="sep" aria-hidden="true" />
          <span>as of <b>{meta ? dateShort(meta.as_of) : "…"}</b></span>
        </div>
      </div>
      <div className="topbar-row tabs-row">
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => {
            const active = n.match(pathname);
            return (
              <NavLink key={n.to} to={n.to} end={n.to === "/"} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
                {n.label}
                {active && (ok ? <motion.span layoutId="nav-underline" className="nav-underline" transition={{ type: "spring", stiffness: 520, damping: 40 }} /> : <span className="nav-underline" />)}
              </NavLink>
            );
          })}
        </nav>
        <div className="topbar-tools">
          <button type="button" className="tool" onClick={onPalette} aria-label="Open command palette (Ctrl+K)" data-tour="palette">
            <Command size={14} aria-hidden="true" />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          <button type="button" className="tool" onClick={onTour} aria-label="Start the guided tour">
            <Play size={14} aria-hidden="true" />
            <span>Tour</span>
          </button>
          <button
            type="button"
            className="tool"
            aria-pressed={reduceMotion}
            onClick={() => setReduceMotion(!reduceMotion)}
            aria-label="Reduce motion"
            title="Turns every animation into an instant state change and freezes the radar sweep"
          >
            <Pause size={14} aria-hidden="true" />
            <span>Reduce motion</span>
          </button>
          <span className="reviewer">
            <UserRound size={14} aria-hidden="true" />
            <span className="sr-only">Reviewer:</span>
            <strong data-testid="reviewer-name">{reviewer || "not set"}</strong>
            <button type="button" className="linklike on-dark" onClick={openReviewerDialog}>
              change
            </button>
          </span>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  const { meta } = useApp();
  const ted = meta?.sources.find((s) => s.name === "TED");
  const wb = meta?.sources.find((s) => s.name === "WB");
  const snapshot = meta?.sources.map((s) => s.last_ingest).filter(Boolean).sort().pop();
  return (
    <footer className="footer">
      <span>
        TED, Tenders Electronic Daily, Publications Office of the EU ·{" "}
        <a href={ted?.licence_url ?? "#"} target="_blank" rel="noreferrer">
          Commission Decision 2011/833/EU
        </a>
      </span>
      <span>
        World Bank procurement notices ·{" "}
        <a href={wb?.licence_url ?? "#"} target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>
      </span>
      <span className="mono">snapshot {snapshot ? dateShort(snapshot) : "…"}</span>
      <span className="mono">
        config v{meta?.config_version ?? "…"} · as of {meta?.as_of ?? "…"}
      </span>
    </footer>
  );
}

export function Breadcrumbs({ items }: { items: { label: ReactNode; to?: string }[] }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {items.map((it, i) => (
        <Fragment key={i}>
          {i > 0 && <span aria-hidden="true">›</span>}
          {it.to ? <Link to={it.to}>{it.label}</Link> : <span aria-current="page">{it.label}</span>}
        </Fragment>
      ))}
    </nav>
  );
}

export function PageHead({ title, kicker, children }: { title: string; kicker?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {kicker && <div className="kicker">{kicker}</div>}
        <h1>{title}</h1>
      </div>
      {children && <div className="page-head-note">{children}</div>}
    </div>
  );
}
