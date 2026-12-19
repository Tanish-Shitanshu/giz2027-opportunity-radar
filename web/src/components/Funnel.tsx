import { scaleLog } from "d3-scale";
import { motion } from "motion/react";
import { useRef } from "react";
import { useElementWidth, useMotionOK, useSeen } from "../hooks/motion";
import type { FunnelBand } from "../types";

const fmt = (n: number) => new Intl.NumberFormat("en-GB").format(n);

const SHORT: Record<string, string> = {
  fetched: "fetched",
  candidates: "candidates",
  gate_passed: "gate passed",
  eligible: "eligible",
  selected: "selected",
  privacy: "privacy",
  gate: "gate rejected",
  relevance: "relevance < 40 / superseded",
  ranked_out: "below top 25 / buyer cap",
};

/** Horizontal funnel from fetched notices to the 50 selected. Bar heights use a log scale (labelled). */
export default function Funnel({ bands, onSelect, selected }: { bands: FunnelBand[]; onSelect: (key: string) => void; selected?: string | null }) {
  const ok = useMotionOK();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref);
  const width = useElementWidth(ref, 900);
  const play = ok ? seen : true;
  const stages = bands.filter((b) => !b.removed);
  const removals = bands.filter((b) => b.removed);
  const H = 230;
  const top = 34;
  const mid = top + 80;
  const max = Math.max(...stages.map((s) => s.count));
  const h = scaleLog().domain([10, max]).range([8, 120]).clamp(true);
  const colW = Math.min(44, (width - 40) / (stages.length * 3));
  const gap = (width - colW * stages.length) / (stages.length - 1 || 1);
  const xs = stages.map((_, i) => i * (colW + gap));

  const activate = (key: string) => onSelect(key);
  const keyProps = (key: string, label: string) => ({
    role: "button" as const,
    tabIndex: 0,
    "aria-label": label,
    "aria-pressed": selected === key,
    onClick: () => activate(key),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate(key);
      }
    },
  });

  return (
    <div className="funnel" ref={ref} data-testid="funnel">
      <svg viewBox={`0 0 ${width} ${H}`} width="100%" height={H} role="group" aria-label="Pipeline from fetched notices to selected records">
        {stages.slice(0, -1).map((s, i) => {
          const next = stages[i + 1];
          const x0 = xs[i] + colW;
          const x1 = xs[i + 1];
          const h0 = h(s.count);
          const h1 = h(next.count);
          const rm = removals[i];
          return (
            <g key={`flow-${s.key}`}>
              <motion.path
                d={`M${x0},${mid - h0 / 2} L${x1},${mid - h1 / 2} L${x1},${mid + h1 / 2} L${x0},${mid + h0 / 2} Z`}
                className="flow"
                initial={ok ? { opacity: 0 } : false}
                animate={play ? { opacity: 1 } : { opacity: 0 }}
                transition={{ duration: 0.4, delay: 0.25 + i * 0.18 }}
              />
              {rm && (
                <g className={`removal ${selected === rm.key ? "on" : ""}`} {...keyProps(rm.key, `${fmt(-rm.count)} ${rm.label}: show details`)} data-band={rm.key}>
                  <path d={`M${(x0 + x1) / 2},${mid + Math.max(h0, h1) / 2 + 4} v14`} className="removal-tick" />
                  <text x={(x0 + x1) / 2} y={mid + Math.max(h0, h1) / 2 + 32} textAnchor="middle" className="removal-count">
                    −{fmt(-rm.count)}
                  </text>
                  <text x={(x0 + x1) / 2} y={mid + Math.max(h0, h1) / 2 + 46} textAnchor="middle" className="removal-label">
                    {SHORT[rm.key] ?? rm.label}
                  </text>
                </g>
              )}
            </g>
          );
        })}
        {stages.map((s, i) => {
          const bh = h(s.count);
          return (
            <g key={s.key} className={`stage ${selected === s.key ? "on" : ""} ${s.key === "selected" ? "final" : ""}`} {...keyProps(s.key, `${fmt(s.count)} ${s.label}: show details`)} data-band={s.key}>
              <text x={i === stages.length - 1 ? xs[i] + colW : xs[i]} y={top - 18} className="stage-count" textAnchor={i === stages.length - 1 ? "end" : "start"}>
                {fmt(s.count)}
              </text>
              <text x={i === stages.length - 1 ? xs[i] + colW : xs[i]} y={top - 4} className="stage-label" textAnchor={i === stages.length - 1 ? "end" : "start"}>
                {SHORT[s.key] ?? s.label}
                {s.by_market ? ` · DE ${fmt(s.by_market.DE ?? 0)} / IN ${fmt(s.by_market.IN ?? 0)}` : ""}
              </text>
              <motion.rect
                x={xs[i]}
                y={mid - bh / 2}
                width={colW}
                height={bh}
                className="stage-bar"
                style={{ transformOrigin: `${xs[i] + colW / 2}px ${mid}px`, transformBox: "view-box" }}
                initial={ok ? { scaleY: 0 } : false}
                animate={play ? { scaleY: 1 } : { scaleY: 0 }}
                transition={{ duration: 0.5, delay: i * 0.18, ease: [0.16, 1, 0.3, 1] }}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
