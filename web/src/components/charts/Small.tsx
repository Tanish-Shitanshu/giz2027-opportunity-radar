import { scaleLinear } from "d3-scale";
import { motion } from "motion/react";
import { useRef } from "react";
import { STAGE_SHORT } from "../../format";
import { useElementWidth, useMotionOK, useSeen } from "../../hooks/motion";

/** Real values as dots on a labelled 0-100 axis; equal values stack upwards. */
export function DotStrip({ values, color, label, unit = "opportunity" }: { values: number[]; color: string; label: string; unit?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 320);
  const ok = useMotionOK();
  const seen = useSeen(ref);
  const H = 92;
  const x = scaleLinear().domain([0, 100]).range([8, width - 8]);
  const stacks = new Map<number, number>();
  const pts = [...values]
    .sort((a, b) => b - a)
    .map((v) => {
      const bucket = Math.round(x(v) / 6);
      const n = stacks.get(bucket) ?? 0;
      stacks.set(bucket, n + 1);
      return { v, cx: bucket * 6, cy: H - 24 - n * 6 };
    });
  const median = [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
  return (
    <div ref={ref} className="dotstrip">
      <svg width="100%" height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={`${label}: ${values.length} values from ${Math.min(...values).toFixed(1)} to ${Math.max(...values).toFixed(1)}`}>
        <line x1={x(0)} x2={x(100)} y1={H - 18} y2={H - 18} className="axis" />
        {[0, 20, 40, 60, 80, 100].map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={H - 18} y2={H - 14} className="axis" />
            <text x={x(t)} y={H - 3} textAnchor="middle" className="tick">
              {t}
            </text>
          </g>
        ))}
        <line x1={x(median)} x2={x(median)} y1={8} y2={H - 18} className="median" />
        {pts.map((p, i) => (
          <motion.circle
            key={i}
            cx={p.cx}
            cy={p.cy}
            r={2.6}
            fill={color}
            initial={ok ? { opacity: 0, cy: H - 26 } : false}
            animate={seen || !ok ? { opacity: 1, cy: p.cy } : {}}
            transition={{ duration: 0.35, delay: Math.min(0.4, i * 0.015) }}
          >
            <title>{`${unit} ${p.v.toFixed(1)}`}</title>
          </motion.circle>
        ))}
      </svg>
      <div className="dotstrip-note mono">median {median.toFixed(1)} · {unit} 0-100</div>
    </div>
  );
}

const STAGE_ORDER = ["award", "direct_open", "tender_open", "tender_expired", "planning"];
const STAGE_SHADE: Record<string, string> = {
  award: "var(--t2)",
  direct_open: "var(--rule)",
  tender_open: "color-mix(in srgb, var(--rule) 60%, var(--t3))",
  tender_expired: "var(--s4)",
  planning: "var(--hair-strong)",
};

export function StackBar({ counts, total }: { counts: Record<string, number>; total: number }) {
  const ok = useMotionOK();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref);
  const parts = STAGE_ORDER.filter((k) => counts[k]).map((k) => ({ k, n: counts[k] }));
  return (
    <div ref={ref} className="stackbar-wrap">
      <div className="stackbar" role="img" aria-label={parts.map((p) => `${p.n} ${STAGE_SHORT[p.k] ?? p.k}`).join(", ")}>
        {parts.map((p, i) => (
          <motion.span
            key={p.k}
            style={{ width: `${(p.n / total) * 100}%`, background: STAGE_SHADE[p.k], transformOrigin: "left" }}
            initial={ok ? { scaleX: 0 } : false}
            animate={seen || !ok ? { scaleX: 1 } : {}}
            transition={{ duration: 0.4, delay: 0.1 + i * 0.12 }}
          />
        ))}
      </div>
      <ul className="stack-legend">
        {parts.map((p) => (
          <li key={p.k}>
            <i style={{ background: STAGE_SHADE[p.k] }} />
            {STAGE_SHORT[p.k] ?? p.k} <b className="num">{p.n}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Semicircular gauge for a 0-100 score. */
export function Gauge({ value, label, size = 160, play = true, color = "var(--model)", display }: { value: number; label: string; size?: number; play?: boolean; color?: string; display?: string }) {
  const ok = useMotionOK();
  const r = size / 2 - 10;
  const cx = size / 2;
  const cy = size / 2 + 4;
  const arc = `M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`;
  const len = Math.PI * r;
  return (
    <svg className="gauge" width={size} height={size / 2 + 24} viewBox={`0 0 ${size} ${size / 2 + 24}`} role="img" aria-label={`${label} ${display ?? `${value.toFixed(1)} of 100`}`}>
      <path d={arc} className="gauge-track" />
      <motion.path
        d={arc}
        className="gauge-fill"
        stroke={color}
        strokeDasharray={`${len} ${len}`}
        initial={ok ? { strokeDashoffset: len } : false}
        animate={{ strokeDashoffset: play || !ok ? len * (1 - value / 100) : len }}
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      />
      {[0, 50, 100].map((t) => {
        const a = Math.PI * (1 - t / 100);
        return (
          <text key={t} x={cx + (r + 0) * Math.cos(a)} y={cy + 14} textAnchor="middle" className="tick">
            {t}
          </text>
        );
      })}
      <text x={cx} y={cy - 6} textAnchor="middle" className="gauge-value">
        {display ?? value.toFixed(1)}
      </text>
    </svg>
  );
}

/** Horizontal bar for a value in [0, 1] with a label and number; dashed outline marks model output. */
export function FactorBar({ label, value, note, play = true, delay = 0, kind = "model", max = 1, digits = 2, highlight, onHover }: { label: React.ReactNode; value: number; note?: React.ReactNode; play?: boolean; delay?: number; kind?: "model" | "fact" | "rule" | "risk"; max?: number; digits?: number; highlight?: boolean; onHover?: (on: boolean) => void }) {
  const ok = useMotionOK();
  const pct = Math.max(0, Math.min(1, value / max)) * 100;
  return (
    <div className={`fbar ${kind} ${highlight ? "hl" : ""}`} onMouseEnter={onHover && (() => onHover(true))} onMouseLeave={onHover && (() => onHover(false))} onFocus={onHover && (() => onHover(true))} onBlur={onHover && (() => onHover(false))}>
      <div className="fbar-label">{label}</div>
      <div className="fbar-track">
        <motion.i
          style={{ width: `${pct}%`, transformOrigin: "left" }}
          initial={ok ? { scaleX: 0 } : false}
          animate={{ scaleX: play || !ok ? 1 : 0 }}
          transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
        />
      </div>
      <div className="fbar-value num mono">{value.toFixed(digits)}</div>
      {note && <div className="fbar-note">{note}</div>}
    </div>
  );
}
