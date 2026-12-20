import { Command, Moon, Pause, Play, Presentation, Sun, WifiOff } from "lucide-react";
import { Tip } from "./kit";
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
  { to: "/", no: "01", label: "Overview", match: (p: string) => p === "/" },
  { to: "/radar", no: "02", label: "Radar", match: (p: string) => p.startsWith("/radar") || p.startsWith("/records/") },
  { to: "/gate-lab", no: "04", label: "Gate Lab", match: (p: string) => p.startsWith("/gate-lab") },
  { to: "/method", no: "05", label: "Method", match: (p: string) => p.startsWith("/method") },
  { to: "/audit", no: "06", label: "Data & audit", match: (p: string) => p.startsWith("/audit") },
];

export function Header({ onPalette, onTour, present = false, onPresent }: { onPalette: () => void; onTour: () => void; present?: boolean; onPresent?: () => void }) {
  const { reviewer, openReviewerDialog, meta, overview, reduceMotion, setReduceMotion, theme, setTheme } = useApp();
  const { pathname } = useLocation();
  const ok = useMotionOK();
  const v = overview?.verified;
  const allVerified = v && v.offline === v.total && v.live === v.total;
  const initials = (reviewer || "?")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="Global Business Opportunity Radar">
        <LogoMark />
        <span className="brand-text">
          <span className="brand-title">Global Business Opportunity Radar</span>
          <span className="brand-sub">Verifiable Fact-vs-AI Opportunity Radar · Construction/Formwork SME</span>
        </span>
      </Link>
      <nav className="nav" aria-label="Main">
        {NAV.map((n) => {
          const active = n.match(pathname);
          return (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
              <span className="nav-no" aria-hidden="true">
                {n.no}
              </span>
              {n.label}
              {active && (ok ? <motion.span layoutId="nav-underline" className="nav-underline" transition={{ type: "spring", stiffness: 380, damping: 34 }} /> : <span className="nav-underline" />)}
            </NavLink>
          );
        })}
      </nav>
      <div className="topbar-tools">
        <Tip content={v ? `Verified ${v.offline}/${v.total} offline and ${v.live}/${v.total} live · config v${meta?.config_version} · sha ${meta?.config_sha256.slice(0, 8)} · as of ${meta?.as_of}` : "Loading verification status"}>
          <span className="status-pill" data-testid="status-strip" tabIndex={0}>
            <span className={`live-dot ${allVerified ? "ok" : ""}`} aria-hidden="true" />
            <span>
              verified <b className="num">{v ? `${v.offline}/${v.total}` : "…"}</b>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              v<b>{meta?.config_version ?? "…"}</b>
            </span>
            <span className="sr-only">as of {meta ? dateShort(meta.as_of) : ""}</span>
          </span>
        </Tip>
        <Tip content="Search records and pages (Ctrl K or ⌘K)">
          <button type="button" className="tool" onClick={onPalette} aria-label="Open command palette (Ctrl+K)" data-tour="palette">
            <Command size={14} aria-hidden="true" />
            <kbd>K</kbd>
          </button>
        </Tip>
        {onPresent && (
          <Tip content="Present mode (P): larger type, no secondary chrome; ← → step through the tour">
            <button type="button" className="tool" onClick={onPresent} aria-pressed={present} aria-label="Present mode" data-testid="present-toggle">
              <Presentation size={14} aria-hidden="true" />
              <span>Present</span>
            </button>
          </Tip>
        )}
        <Tip content="Seven-stop guided tour of the demo">
          <button type="button" className="tool" onClick={onTour} aria-label="Start the guided tour">
            <Play size={14} aria-hidden="true" />
            <span>Tour</span>
          </button>
        </Tip>
        <Tip content={theme === "console" ? "Switch to the Drawing theme (paper, for bright projectors and print)" : "Switch to the Console theme (dark)"}>
          <button type="button" className="tool" onClick={() => setTheme(theme === "console" ? "drawing" : "console")} aria-label="Drawing theme" aria-pressed={theme === "drawing"} data-testid="theme-toggle">
            {theme === "console" ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
          </button>
        </Tip>
        <Tip content="Turn every animation into an instant change and freeze the radar sweep">
          <button type="button" className="tool" aria-pressed={reduceMotion} onClick={() => setReduceMotion(!reduceMotion)} aria-label="Reduce motion">
            <Pause size={14} aria-hidden="true" />
          </button>
        </Tip>
        <span className="reviewer">
          <span className="avatar" aria-hidden="true">
            {initials}
          </span>
          <span className="sr-only">Reviewer:</span>
          <strong data-testid="reviewer-name">{reviewer || "not set"}</strong>
          <button type="button" className="linklike" onClick={openReviewerDialog}>
            change
          </button>
        </span>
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
        TED, Publications Office of the EU ·{" "}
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
        config v{meta?.config_version ?? "…"} · sha {meta?.config_sha256.slice(0, 8) ?? "…"}
      </span>
      <span>Globe: cobe (MIT)</span>
      <span className="offline">
        <WifiOff size={12} aria-hidden="true" /> runs offline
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
