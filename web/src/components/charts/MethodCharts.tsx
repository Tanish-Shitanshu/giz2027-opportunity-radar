import { scaleLinear } from "d3-scale";
import { motion } from "motion/react";
import { useRef } from "react";
import { useElementWidth, useMotionOK } from "../../hooks/motion";

/** Two overlapping histograms of the AI witness on the same bins. */
export function OverlapHistogram({ edges, base, next, labels }: { edges: number[]; base: number[]; next: number[]; labels: [string, string] }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 520);
  const ok = useMotionOK();
  const H = 190;
  const M = { l: 40, r: 8, t: 10, b: 32 };
  const max = Math.max(...base, ...next, 1);
  const x = scaleLinear().domain([edges[0], edges[edges.length - 1]]).range([M.l, width - M.r]);
  const y = scaleLinear().domain([0, max]).nice().range([H - M.b, M.t]);
  const bw = x(edges[1]) - x(edges[0]);
  return (
    <div ref={ref}>
      <svg className="chart" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={`Histogram of the AI witness across candidates under ${labels[0]} and ${labels[1]}`}>
        {y.ticks(4).map((t) => (
          <g key={t}>
            <line x1={M.l} x2={width - M.r} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={M.l - 6} y={y(t) + 3} textAnchor="end" className="tick">
              {t}
            </text>
          </g>
        ))}
        {base.map((n, i) => (
          <motion.rect key={`b${i}`} className="bar base" x={x(edges[i]) + 1} width={Math.max(1, bw - 2)} y={y(n)} height={y(0) - y(n)} style={{ transformOrigin: `0px ${y(0)}px`, transformBox: "view-box" }} initial={ok ? { scaleY: 0 } : false} whileInView={{ scaleY: 1 }} viewport={{ once: true }} transition={{ duration: 0.5, delay: ok ? i * 0.015 : 0 }}>
            <title>{`${labels[0]}: ${n} candidates in ${edges[i]}-${edges[i + 1]}`}</title>
          </motion.rect>
        ))}
        {next.map((n, i) => (
          <motion.rect key={`n${i}`} className="bar new" x={x(edges[i]) + bw * 0.25} width={Math.max(1, bw * 0.5)} y={y(n)} height={y(0) - y(n)} style={{ transformOrigin: `0px ${y(0)}px`, transformBox: "view-box" }} initial={ok ? { scaleY: 0 } : false} whileInView={{ scaleY: 1 }} viewport={{ once: true }} transition={{ duration: 0.5, delay: ok ? 0.3 + i * 0.015 : 0 }}>
            <title>{`${labels[1]}: ${n} candidates in ${edges[i]}-${edges[i + 1]}`}</title>
          </motion.rect>
        ))}
        {[0, 0.1, 0.2, 0.3, 0.4].map((t) => (
          <text key={t} x={x(t)} y={H - M.b + 14} textAnchor="middle" className="tick">
            {t.toFixed(1)}
          </text>
        ))}
        <text x={width - M.r} y={H - 2} textAnchor="end">
          AI witness value (cap 0.40) · candidates per bin
        </text>
      </svg>
    </div>
  );
}

/** Slope chart of within-market rank under two versions. */
export function SlopeChart({ pairs, labels }: { pairs: { id: string; market: string; title: string; rank_base: number | null; rank_new: number | null }[]; labels: [string, string] }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 520);
  const ok = useMotionOK();
  const H = 340;
  const M = { l: 70, r: 70, t: 24, b: 16 };
  const maxRank = 26;
  const y = scaleLinear().domain([1, maxRank]).range([M.t, H - M.b]);
  const markets = ["DE", "IN"];
  const colW = (width - 20) / 2;
  return (
    <div ref={ref}>
      <svg className="chart slope" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={`Within-market rank of each selected record under ${labels[0]} and ${labels[1]}`}>
        {markets.map((m, mi) => {
          const x0 = mi * (colW + 20) + M.l * 0.6;
          const x1 = mi * (colW + 20) + colW - M.r * 0.6;
          const list = pairs.filter((p) => p.market === m);
          return (
            <g key={m}>
              <text x={x0} y={12} textAnchor="middle" className="tick">
                {labels[0]}
              </text>
              <text x={x1} y={12} textAnchor="middle" className="tick">
                {labels[1]}
              </text>
              <text x={(x0 + x1) / 2} y={12} textAnchor="middle" style={{ fontWeight: 600, fill: m === "DE" ? "var(--de)" : "var(--in)" }}>
                {m}
              </text>
              <line x1={x0} x2={x0} y1={M.t} y2={H - M.b} className="grid-line" />
              <line x1={x1} x2={x1} y1={M.t} y2={H - M.b} className="grid-line" />
              {list.map((p, i) => {
                const a = p.rank_base ?? maxRank;
                const b = p.rank_new ?? maxRank;
                const moved = a !== b;
                const color = !p.rank_base ? "var(--fact)" : !p.rank_new ? "var(--reject)" : moved ? (m === "DE" ? "var(--de)" : "var(--in)") : "var(--concrete-300)";
                return (
                  <g key={p.id}>
                    <motion.line
                      className={`slope-line ${moved ? "moved" : ""}`}
                      stroke={color}
                      x1={x0}
                      x2={x1}
                      y1={y(a)}
                      initial={ok ? { y2: y(a), opacity: 0 } : false}
                      whileInView={{ y2: y(b), opacity: 1 }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.8, delay: ok ? 0.2 + i * 0.02 : 0, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <title>{`${p.title}: ${p.rank_base ?? "not selected"} → ${p.rank_new ?? "not selected"}`}</title>
                    </motion.line>
                    <circle cx={x0} cy={y(a)} r={2.2} fill={color} />
                    <circle cx={x1} cy={y(b)} r={2.2} fill={color} />
                  </g>
                );
              })}
              {[1, 5, 10, 15, 20, 25].map((t) => (
                <text key={t} x={x0 - 8} y={y(t) + 3} textAnchor="end" className="tick">
                  {t}
                </text>
              ))}
              <text x={x0 - 8} y={y(maxRank) + 3} textAnchor="end" className="tick">
                out
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Box from the 5th to the 95th percentile with median and mean markers (only summary statistics exist). */
export function BoxPlot({ p5, p50, p95, mean, domain = [0.8, 1] }: { p5: number; p50: number; p95: number; mean: number; domain?: [number, number] }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 480);
  const ok = useMotionOK();
  const H = 74;
  const x = scaleLinear().domain(domain).range([16, width - 16]);
  return (
    <div ref={ref}>
      <svg className="chart box-plot" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={`Kendall tau: 5th percentile ${p5}, median ${p50}, 95th percentile ${p95}, mean ${mean}`}>
        <line x1={x(domain[0])} x2={x(domain[1])} y1={48} y2={48} className="axis" />
        {x.ticks(5).map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={48} y2={52} className="axis" />
            <text x={x(t)} y={64} textAnchor="middle">
              {t.toFixed(2)}
            </text>
          </g>
        ))}
        <motion.rect x={x(p5)} y={18} width={x(p95) - x(p5)} height={22} fill="var(--model-tint)" stroke="var(--model)" strokeDasharray="4 2" style={{ transformOrigin: `${x(p50)}px 0px`, transformBox: "view-box" }} initial={ok ? { scaleX: 0 } : false} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.6 }} />
        <line x1={x(p50)} x2={x(p50)} y1={14} y2={44} stroke="var(--ink-900)" strokeWidth={2} />
        <circle cx={x(mean)} cy={29} r={3.5} fill="var(--signal-500)" stroke="var(--ink-900)" />
        <text x={x(p5)} y={12} textAnchor="middle">
          p5 {p5.toFixed(3)}
        </text>
        <text x={x(p95)} y={12} textAnchor="middle">
          p95 {p95.toFixed(3)}
        </text>
      </svg>
    </div>
  );
}
