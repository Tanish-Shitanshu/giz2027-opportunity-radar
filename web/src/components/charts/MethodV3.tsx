import { scaleLinear } from "d3-scale";
import { motion } from "motion/react";
import { useMemo, useRef } from "react";
import { useElementWidth, useMotionOK } from "../../hooks/motion";

/** One histogram whose bars morph between two versions of the AI-witness distribution. */
export function MorphHistogram({ edges, counts, median, label, version, yMax }: { edges: number[]; counts: number[]; median: number; label: string; version: string; yMax: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 560);
  const ok = useMotionOK();
  const H = 220;
  const M = { l: 44, r: 10, t: 16, b: 34 };
  const x = scaleLinear().domain([edges[0], edges[edges.length - 1]]).range([M.l, width - M.r]);
  const y = scaleLinear().domain([0, yMax]).range([H - M.b, M.t]);
  const bw = x(edges[1]) - x(edges[0]);
  return (
    <div ref={ref} data-testid="witness-histogram" data-version={version}>
      <svg className="chart" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={`${label}: AI witness histogram, median ${median}`}>
        {y.ticks(4).map((t) => (
          <g key={t}>
            <line x1={M.l} x2={width - M.r} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={M.l - 6} y={y(t) + 3} textAnchor="end" className="tick">
              {t}
            </text>
          </g>
        ))}
        {counts.map((n, i) => (
          <motion.rect
            key={i}
            className="bar new"
            x={x(edges[i]) + 1}
            width={Math.max(1, bw - 2)}
            initial={false}
            animate={{ y: y(n), height: y(0) - y(n) }}
            transition={ok ? { type: "spring", stiffness: 220, damping: 26, delay: i * 0.012 } : { duration: 0 }}
          >
            <title>{`${label}: ${n} candidates with witness ${edges[i]}-${edges[i + 1]}`}</title>
          </motion.rect>
        ))}
        <motion.g initial={false} animate={{ x: x(median) }} transition={ok ? { type: "spring", stiffness: 220, damping: 26 } : { duration: 0 }}>
          <line x1={0} x2={0} y1={M.t - 6} y2={H - M.b} className="median-line" />
          <text x={6} y={M.t + 4} className="median-label">
            median {median}
          </text>
        </motion.g>
        {[0, 0.1, 0.2, 0.3, 0.4].map((t) => (
          <text key={t} x={x(t)} y={H - M.b + 15} textAnchor="middle" className="tick">
            {t.toFixed(1)}
          </text>
        ))}
        <text x={width - M.r} y={H - 4} textAnchor="end">
          AI witness value (cap 0.40) · candidates per bin
        </text>
        <text x={8} y={M.t - 4} className="tick">
          n
        </text>
      </svg>
    </div>
  );
}

/** Every per-run Kendall tau (both markets) as a stacked dot strip, with the published summary marked. */
export function TauDots({ values, summary }: { values: number[]; summary: { mean: number; p5: number; p50: number; p95: number } }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 560);
  const ok = useMotionOK();
  const H = 170;
  const base = H - 30;
  const lo = Math.floor(Math.min(...values) * 100) / 100;
  const x = scaleLinear().domain([lo, 1]).range([12, width - 12]);
  const dots = useMemo(() => {
    const step = 3.2;
    const stacks = new Map<number, number>();
    return [...values]
      .sort((a, b) => a - b)
      .map((v) => {
        const col = Math.round(x(v) / step);
        const n = stacks.get(col) ?? 0;
        stacks.set(col, n + 1);
        return { cx: col * step, cy: base - 4 - n * step, v };
      });
  }, [values, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = Math.min(...dots.map((d) => d.cy));
  const scale = top < 14 ? (base - 18) / (base - top) : 1;
  return (
    <div ref={ref} data-testid="tau-dots">
      <svg className="chart" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={`${values.length} Kendall tau values from the sensitivity runs; mean ${summary.mean}, 5th to 95th percentile ${summary.p5} to ${summary.p95}`}>
        <rect x={x(summary.p5)} y={8} width={x(summary.p95) - x(summary.p5)} height={base - 8} className="tau-band" />
        <motion.g initial={ok ? { opacity: 0 } : false} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ duration: 0.8 }}>
          {dots.map((d, i) => (
            <circle key={i} cx={d.cx} cy={base - (base - d.cy) * scale} r={1.25} className="tau-dot" />
          ))}
        </motion.g>
        <line x1={x(lo)} x2={x(1)} y1={base} y2={base} className="axis" />
        {x.ticks(6).map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={base} y2={base + 4} className="axis" />
            <text x={x(t)} y={base + 16} textAnchor="middle" className="tick">
              {t.toFixed(2)}
            </text>
          </g>
        ))}
        {(
          [
            ["p5", summary.p5],
            ["p95", summary.p95],
          ] as const
        ).map(([k, v]) => (
          <text key={k} x={x(v)} y={6} textAnchor="middle" className="tick">
            {k} {v.toFixed(3)}
          </text>
        ))}
        <line x1={x(summary.mean)} x2={x(summary.mean)} y1={10} y2={base} className="median-line" />
        <text x={x(summary.mean) + 5} y={22} className="median-label">
          mean {summary.mean.toFixed(3)}
        </text>
      </svg>
    </div>
  );
}

/** Tiny rank history line for one record (lower rank = higher on the chart). */
export function RankSpark({ ranks, max = 25 }: { ranks: number[]; max?: number }) {
  const w = 40;
  const h = 14;
  if (ranks.length < 2) return <svg width={w} height={h} aria-hidden="true" />;
  const pts = ranks.map((r, i) => `${(i / (ranks.length - 1)) * (w - 2) + 1},${((r - 1) / (max - 1)) * (h - 2) + 1}`).join(" ");
  return (
    <svg width={w} height={h} aria-hidden="true" className="spark">
      <polyline points={pts} />
    </svg>
  );
}

/** Minimal YAML highlighter: comments, keys, numbers, strings. Returns spans; text content is unchanged. */
export function YamlView({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <pre className="yaml hl-yaml">
      {lines.map((line, i) => {
        const c = line.indexOf("#");
        const code = c >= 0 && !/['"][^'"]*#/.test(line) ? line.slice(0, c) : line;
        const comment = code.length < line.length ? line.slice(code.length) : "";
        const m = code.match(/^(\s*-?\s*)([A-Za-z0-9_.\-]+)(:)(.*)$/);
        return (
          <span key={i}>
            {m ? (
              <>
                {m[1]}
                <span className="y-key">{m[2]}</span>
                {m[3]}
                {m[4].split(/(\b\d+(?:\.\d+)?\b|"[^"]*"|'[^']*')/).map((tok, k) =>
                  /^\d/.test(tok) ? (
                    <span key={k} className="y-num">
                      {tok}
                    </span>
                  ) : /^["']/.test(tok) ? (
                    <span key={k} className="y-str">
                      {tok}
                    </span>
                  ) : (
                    tok
                  ),
                )}
              </>
            ) : (
              code
            )}
            {comment && <span className="y-com">{comment}</span>}
            {"\n"}
          </span>
        );
      })}
    </pre>
  );
}
