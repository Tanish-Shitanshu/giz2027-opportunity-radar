import { scaleLinear, scaleLog } from "d3-scale";
import { line } from "d3-shape";
import { motion } from "motion/react";
import { useRef } from "react";
import { eur } from "../../format";
import { useElementWidth, useMotionOK } from "../../hooks/motion";
import type { Curves } from "../../types";

const H = 150;
const M = { l: 30, r: 10, t: 12, b: 28 };

/** Timing factor T over age for every stage (this record's stage dashed), from /api/curves. */
export function TimingCurve({ curves, stage, age, value }: { curves: Curves; stage: string; age: number; value: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 280);
  const ok = useMotionOK();
  const pts = curves.timing[stage] ?? [];
  const maxAge = pts.length ? pts[pts.length - 1].age_days : 365;
  const x = scaleLinear().domain([0, maxAge]).range([M.l, width - M.r]);
  const y = scaleLinear().domain([0, 1]).range([H - M.b, M.t]);
  const path = line<{ age_days: number; value: number }>()
    .x((d) => x(d.age_days))
    .y((d) => y(d.value));
  const hl = curves.timing_params[stage]?.half_life;
  return (
    <div ref={ref}>
      <svg className="chart" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={`Timing factor for stage ${stage}: this record is ${age} days old, T = ${value.toFixed(3)}`}>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={M.l} x2={width - M.r} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={M.l - 6} y={y(t) + 3} textAnchor="end" className="tick">
              {t}
            </text>
          </g>
        ))}
        {[0, 90, 180, 270, 365].filter((t) => t <= maxAge).map((t) => (
          <text key={t} x={x(t)} y={H - M.b + 14} textAnchor="middle" className="tick">
            {t}
          </text>
        ))}
        <text x={width - M.r} y={H - 2} textAnchor="end">
          age in days{hl ? ` · half-life ${hl} d` : ""}
        </text>
        {Object.entries(curves.timing)
          .filter(([s]) => s !== stage)
          .map(([s, p]) => (
            <path key={s} d={path(p) ?? ""} className="curve other" />
          ))}
        <motion.path d={path(pts) ?? ""} className="curve" initial={ok ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: 0.6 }} />
        <line x1={x(age)} x2={x(age)} y1={y(0)} y2={y(value)} className="marker-line" />
        <circle cx={x(age)} cy={y(value)} r={4.5} className="marker" />
        <text x={Math.min(x(age) + 8, width - 120)} y={y(value) - 8} className="marker-label">
          this record: {age} d · T {value.toFixed(3)}
        </text>
      </svg>
    </div>
  );
}

/** Size fit S over contract value (log scale), from /api/curves. */
export function SizeFitCurve({ curves, valueEur, fit }: { curves: Curves; valueEur: number | null; fit: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 280);
  const ok = useMotionOK();
  const pts = curves.size_fit;
  const x = scaleLog().domain([pts[0].value_eur, pts[pts.length - 1].value_eur]).range([M.l, width - M.r]).clamp(true);
  const y = scaleLinear().domain([0, 1]).range([H - M.b, M.t]);
  const path = line<{ value_eur: number; value: number }>()
    .x((d) => x(d.value_eur))
    .y((d) => y(d.value));
  const [b0, b1, b2, b3] = curves.size_fit_params.breakpoints_eur;
  return (
    <div ref={ref}>
      <svg className="chart" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={valueEur ? `Size fit: value ${eur(valueEur)}, S = ${fit.toFixed(3)}` : `Size fit: value not published, S = ${fit.toFixed(2)}`}>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={M.l} x2={width - M.r} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={M.l - 6} y={y(t) + 3} textAnchor="end" className="tick">
              {t}
            </text>
          </g>
        ))}
        <rect x={x(b1)} y={M.t} width={x(b2) - x(b1)} height={H - M.b - M.t} fill="var(--fact-tint)" opacity={0.7} />
        {[b0, b1, b2, b3].map((t) => (
          <text key={t} x={x(t)} y={H - M.b + 14} textAnchor="middle" className="tick">
            {eur(t)}
          </text>
        ))}
        <text x={width - M.r} y={H - 2} textAnchor="end">
          value, EUR (log) · sweet spot shaded
        </text>
        <motion.path d={path(pts) ?? ""} className="curve" initial={ok ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: 0.6 }} />
        {valueEur ? (
          <>
            <line x1={x(valueEur)} x2={x(valueEur)} y1={y(0)} y2={y(fit)} className="marker-line" />
            <circle cx={x(valueEur)} cy={y(fit)} r={4.5} className="marker" />
            <text x={Math.min(x(valueEur) + 8, width - 110)} y={y(fit) + 16} className="marker-label">
              {eur(valueEur)} · S {fit.toFixed(3)}
            </text>
          </>
        ) : (
          <text x={(M.l + width) / 2} y={y(fit) - 8} textAnchor="middle" className="marker-label">
            value not published → S = {fit.toFixed(2)}
          </text>
        )}
      </svg>
    </div>
  );
}
