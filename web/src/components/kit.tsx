/* The v3 component kit: Radix primitives styled with the design tokens. */
import * as RScroll from "@radix-ui/react-scroll-area";
import * as RSelect from "@radix-ui/react-select";
import * as RSlider from "@radix-ui/react-slider";
import * as RSwitch from "@radix-ui/react-switch";
import * as RTip from "@radix-ui/react-tooltip";
import { Check, ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { forwardRef, useEffect, useId, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { dateShort } from "../format";
import { useMotionOK } from "../hooks/motion";
import { useApp } from "../state";

/* ---------- Tooltip ---------- */
export function TipProvider({ children }: { children: ReactNode }) {
  return (
    <RTip.Provider delayDuration={300} skipDelayDuration={150}>
      {children}
    </RTip.Provider>
  );
}

export function Tip({ content, source, children, side = "top" }: { content: ReactNode; source?: string; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <RTip.Root>
      <RTip.Trigger asChild>{children}</RTip.Trigger>
      <RTip.Portal>
        <RTip.Content className="tip" side={side} sideOffset={6} collisionPadding={12}>
          <div>{content}</div>
          {source && <div className="tip-source">{source}</div>}
          <RTip.Arrow className="tip-arrow" width={10} height={5} />
        </RTip.Content>
      </RTip.Portal>
    </RTip.Root>
  );
}

const ABBR: Record<string, [string, string]> = {
  R: ["Relevance, 0-100: does this project need formwork? Noisy-OR of category, keyword and capped AI witnesses.", "config/scoring/v1.1.0.yaml · relevance"],
  O: ["Opportunity, 0-100: is it worth chasing now? Weighted product of relevance, size fit, timing and actionability.", "config/scoring/v1.1.0.yaml · opportunity"],
  C: ["Confidence, 0-1: coverage of the inputs times agreement between the relevance witnesses.", "config/scoring/v1.1.0.yaml · confidence"],
  CPV: ["Common Procurement Vocabulary: the EU's official code list for what a contract buys.", "EU Regulation 213/2008"],
  NUTS: ["Nomenclature of Territorial Units for Statistics: the EU's region codes.", "Eurostat"],
  "τ": ["Kendall tau: rank agreement between two orderings; 1 means identical order.", "reports/sensitivity.json"],
  G1: ["Source host is on the allowlist for that source.", "citation gate"],
  G2: ["The recomputed SHA-256 of the shipped snapshot matches the recorded hash.", "citation gate"],
  G3: ["The quote is an exact substring of the normalised snapshot.", "citation gate"],
  G4: ["The quote is 8 to 60 words long.", "citation gate"],
  G5: ["No ellipsis or square brackets, so the quote was not edited.", "citation gate"],
  G6: ["No email, phone or honorific-name pattern in the quote.", "citation gate"],
  G7: ["Publication date inside the 12-month window and present in the snapshot.", "citation gate"],
  G8: ["Every fact value appears in the snapshot.", "citation gate"],
  G9: ["Every evidence span passes G3 to G6 and contains its term.", "citation gate"],
  G10: ["The canonical URL was reachable and the notice confirmed via the official API.", "citation gate"],
};

/** An abbreviation with a definition tooltip; keyboard focusable. */
export function Abbr({ k, children }: { k: keyof typeof ABBR | string; children?: ReactNode }) {
  const d = ABBR[k];
  if (!d) return <>{children ?? k}</>;
  return (
    <Tip content={d[0]} source={d[1]}>
      <abbr className="abbr" tabIndex={0}>
        {children ?? k}
      </abbr>
    </Tip>
  );
}

/** Truncated text that shows its full value in a tooltip. */
export function Trunc({ text, className = "", children }: { text: string; className?: string; children?: ReactNode }) {
  return (
    <Tip content={text}>
      <span className={`trunc ${className}`}>{children ?? text}</span>
    </Tip>
  );
}

/* ---------- Select ---------- */
export interface Option {
  value: string;
  label: string;
  count?: number;
}

const EMPTY = "__all__";

export function Select({ label, value, onChange, options, allLabel, width, disabled, hideLabel }: { label: string; value: string; onChange: (v: string) => void; options: Option[]; allLabel?: string; width?: number; disabled?: boolean; hideLabel?: boolean }) {
  const id = useId();
  const current = options.find((o) => o.value === value);
  return (
    <div className="field">
      <span id={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </span>
      <RSelect.Root value={value === "" ? EMPTY : value} onValueChange={(v) => onChange(v === EMPTY ? "" : v)} disabled={disabled}>
        <RSelect.Trigger className="select-trigger" aria-label={label} aria-labelledby={id} style={width ? { width } : undefined} data-value={value}>
          <span className="select-value">{current ? current.label : allLabel ?? "Any"}</span>
          {current?.count !== undefined && <span className="select-count">{current.count}</span>}
          <RSelect.Icon className="select-icon">
            <ChevronDown size={14} aria-hidden="true" />
          </RSelect.Icon>
        </RSelect.Trigger>
        <RSelect.Portal>
          <RSelect.Content className="select-content" position="popper" sideOffset={4} collisionPadding={12}>
            <RSelect.Viewport className="select-viewport">
              {allLabel !== undefined && (
                <RSelect.Item value={EMPTY} className="select-item">
                  <RSelect.ItemText>{allLabel}</RSelect.ItemText>
                  <RSelect.ItemIndicator className="select-check">
                    <Check size={13} aria-hidden="true" />
                  </RSelect.ItemIndicator>
                </RSelect.Item>
              )}
              {options.map((o) => (
                <RSelect.Item key={o.value} value={o.value} className={`select-item ${o.count === 0 ? "zero" : ""}`}>
                  <RSelect.ItemText>{o.label}</RSelect.ItemText>
                  {o.count !== undefined && <span className="select-item-count">{o.count}</span>}
                  <RSelect.ItemIndicator className="select-check">
                    <Check size={13} aria-hidden="true" />
                  </RSelect.ItemIndicator>
                </RSelect.Item>
              ))}
            </RSelect.Viewport>
          </RSelect.Content>
        </RSelect.Portal>
      </RSelect.Root>
    </div>
  );
}

/* ---------- Switch ---------- */
export function Switch({ label, checked, onChange, id }: { label: string; checked: boolean; onChange: (v: boolean) => void; id?: string }) {
  const auto = useId();
  const sid = id ?? auto;
  return (
    <span className="switch-row">
      <RSwitch.Root id={sid} className="switch" checked={checked} onCheckedChange={onChange} aria-label={label}>
        <RSwitch.Thumb className="switch-thumb" />
      </RSwitch.Root>
      <label htmlFor={sid}>{label}</label>
    </span>
  );
}

/* ---------- Slider ---------- */
export function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <div className="slider-row">
      <span className="slider-label">{label}</span>
      <RSlider.Root className="slider" value={[value]} min={min} max={max} step={step} onValueChange={(v) => onChange(v[0])}>
        <RSlider.Track className="slider-track">
          <RSlider.Range className="slider-range" />
        </RSlider.Track>
        <RSlider.Thumb className="slider-thumb" aria-label={label} />
      </RSlider.Root>
      <span className="num slider-value">{format ? format(value) : value.toFixed(2)}</span>
    </div>
  );
}

/* ---------- Segmented control ---------- */
export function Segmented<T extends string>({ label, value, onChange, items, id }: { label: string; value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; id: string }) {
  const ok = useMotionOK();
  return (
    <div className="segmented" role="group" aria-label={label}>
      {items.map((it) => (
        <button key={it.value} type="button" className="seg-item" aria-pressed={value === it.value} onClick={() => onChange(it.value)}>
          {value === it.value && (ok ? <motion.span layoutId={`seg-${id}`} className="seg-active" transition={{ type: "spring", stiffness: 380, damping: 34 }} /> : <span className="seg-active" />)}
          <span className="seg-label">{it.label}</span>
          {it.count !== undefined && <span className="count num">{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- ScrollArea ---------- */
export const ScrollArea = forwardRef<HTMLDivElement, { children: ReactNode; className?: string; maxHeight?: number | string; label?: string; testid?: string }>(function ScrollArea({ children, className = "", maxHeight, label, testid }, ref) {
  return (
    <RScroll.Root className={`scroll-root ${className}`} type="hover">
      <RScroll.Viewport ref={ref} className="scroll-viewport" style={maxHeight ? { maxHeight } : undefined} tabIndex={0} aria-label={label} data-testid={testid}>
        {children}
      </RScroll.Viewport>
      <RScroll.Scrollbar className="scroll-bar" orientation="vertical">
        <RScroll.Thumb className="scroll-thumb" />
      </RScroll.Scrollbar>
    </RScroll.Root>
  );
});

/* ---------- Panel ("drawing sheet") ---------- */
export function Panel({ label, title, meta, kind = "plain", children, className = "", testid, tour, bodyClass = "" }: { label?: string; title: ReactNode; meta?: ReactNode; kind?: "plain" | "fact" | "model" | "rule"; children: ReactNode; className?: string; testid?: string; tour?: string; bodyClass?: string }) {
  return (
    <section className={`sheet ${kind} ${className}`} data-testid={testid} data-tour={tour}>
      <header className="sheet-head">
        {kind === "fact" && <Check size={13} className="sheet-tick" aria-hidden="true" />}
        {label && <span className="sheet-label">{label}</span>}
        <h2 className="sheet-title">{title}</h2>
        {meta && <span className="sheet-meta">{meta}</span>}
      </header>
      <div className={`sheet-body ${bodyClass}`}>{children}</div>
    </section>
  );
}

/* ---------- Drawing-sheet title block ---------- */
export function SheetHead({ no, title, purpose, children }: { no: string; title: string; purpose: ReactNode; children?: ReactNode }) {
  const { meta, overview } = useApp();
  const v = overview?.verified;
  return (
    <div className="titleblock">
      <div className="tb-main">
        <div className="tb-no mono">{no}</div>
        <h1 className="tb-title">{title}</h1>
        <p className="tb-purpose">{purpose}</p>
        {children}
      </div>
      <dl className="tb-prov" aria-label="Provenance">
        <div>
          <dt>config</dt>
          <dd>v{meta?.config_version ?? "…"}</dd>
        </div>
        <div>
          <dt>sha</dt>
          <dd>{meta?.config_sha256.slice(0, 8) ?? "…"}</dd>
        </div>
        <div>
          <dt>as of</dt>
          <dd>{meta ? dateShort(meta.as_of) : "…"}</dd>
        </div>
        <div>
          <dt>verified</dt>
          <dd className="ok">{v ? `${v.offline}/${v.total}` : "…"}</dd>
        </div>
      </dl>
    </div>
  );
}

/* ---------- Stat with odometer ---------- */
const rolled = new Set<string>();

function Odometer({ text, roll }: { text: string; roll: boolean }) {
  const [go, setGo] = useState(!roll);
  useEffect(() => {
    if (!roll) return;
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setGo(true)));
    return () => cancelAnimationFrame(t);
  }, [roll]);
  if (!roll) return <span aria-hidden="true">{text}</span>;
  let di = 0;
  return (
    <span aria-hidden="true" className="odo">
      {text.split("").map((ch, i) => {
        if (!/\d/.test(ch)) return <span key={i}>{ch === " " ? "\u00a0" : ch}</span>;
        const d = Number(ch);
        const delay = di++ * 60;
        return (
          <span key={i} className="odo-col">
            <span className="odo-strip" style={{ transform: `translateY(${go ? -d * 10 : 0}%)`, transitionDelay: `${delay}ms` }}>
              {"0123456789".split("").map((n) => (
                <span key={n}>{n}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function Stat({ id, value, label, hint, to, proof, title, testid }: { id: string; value: string; label: string; hint?: ReactNode; to?: string; proof?: string; title?: string; testid?: string }) {
  const ok = useMotionOK();
  const first = (() => {
    if (rolled.has(id)) return false;
    try {
      if (window.sessionStorage.getItem(`radar.odo.${id}`)) return false;
      window.sessionStorage.setItem(`radar.odo.${id}`, "1");
    } catch {
      /* storage unavailable: the in-memory set still limits the roll to once */
    }
    rolled.add(id);
    return true;
  })();
  const [roll] = useState(ok && first);
  const inner = (
    <>
      <span className="stat-num">
        <span className="sr-only">{value}</span>
        <Odometer text={value} roll={roll} />
      </span>
      <span className="stat-label">{label}</span>
      {hint && <span className="stat-hint">{hint}</span>}
      {proof && <span className="stat-proof mono">{proof} →</span>}
    </>
  );
  return to ? (
    <Link to={to} className="stat" data-testid={testid} title={title}>
      {inner}
    </Link>
  ) : (
    <div className="stat" data-testid={testid} title={title}>
      {inner}
    </div>
  );
}

/* ---------- Button with inline progress ---------- */
export function Button({ variant = "secondary", size = "m", loading, children, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "s" | "m" | "l"; loading?: boolean }) {
  return (
    <button type="button" {...rest} className={`btn ${variant} size-${size} ${loading ? "is-loading" : ""} ${className}`} aria-busy={loading || undefined} disabled={rest.disabled || loading}>
      {children}
      {loading && <span className="btn-progress" aria-hidden="true" />}
    </button>
  );
}
