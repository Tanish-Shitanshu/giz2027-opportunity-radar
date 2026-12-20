import { scaleLinear } from "d3-scale";
import { useMemo, useRef } from "react";
import { score } from "../format";
import { useElementWidth, useMotionOK } from "../hooks/motion";
import type { Summary } from "../types";

/** Real opportunity scores as dots on a 0-100 axis, dodged vertically so none overlap. Hidden ids fade out. */
/** `encode`: dot radius from relevance and a ring for high confidence (a dashed ring for medium). */
export default function Beeswarm({ rows, market, hidden, height = 56, onOpen, axis = true, label, encode = false }: { rows: Summary[]; market: "DE" | "IN"; hidden?: Set<string>; height?: number; onOpen?: (id: string) => void; axis?: boolean; label?: string; encode?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 600);
  const ok = useMotionOK();
  const r = encode ? 5.6 : 3.6;
  const rad = (d: Summary) => (encode ? 2.2 + ((d.relevance ?? 0) / 100) * 3.4 : 3.6);
  const x = scaleLinear().domain([0, 100]).range([10, width - 10]);
  const mid = (height - (axis ? 18 : 0)) / 2;
  const pts = useMemo(() => {
    const list = rows.filter((d) => d.market === market && d.opportunity !== null).sort((a, b) => (a.opportunity ?? 0) - (b.opportunity ?? 0));
    const placed: { d: Summary; cx: number; cy: number }[] = [];
    for (const d of list) {
      const cx = x(d.opportunity ?? 0);
      let k = 0;
      let cy = mid;
      // try offsets 0, +1, -1, +2, -2 ... rows until free
      for (;;) {
        const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (r * 2 + 1);
        cy = mid + off;
        if (!placed.some((p) => Math.hypot(p.cx - cx, p.cy - cy) < r * 2 + 0.5)) break;
        k++;
        if (k > 20) break;
      }
      placed.push({ d, cx, cy });
    }
    return placed;
  }, [rows, market, width, height, encode]); // eslint-disable-line react-hooks/exhaustive-deps
  const color = market === "DE" ? "var(--de)" : "var(--in)";
  const shown = pts.filter((p) => !hidden?.has(p.d.id));
  const med = shown.length ? [...shown].sort((a, b) => (a.d.opportunity ?? 0) - (b.d.opportunity ?? 0))[Math.floor((shown.length - 1) / 2)].d.opportunity ?? 0 : null;
  return (
    <div ref={ref} className="swarm" data-testid={`swarm-${market}`}>
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label ?? `${market}: ${shown.length} of ${pts.length} records shown, opportunity ${med !== null ? `median ${med.toFixed(1)}` : "none"}`}>
        {axis && (
          <g className="swarm-axis">
            <line x1={x(0)} x2={x(100)} y1={height - 16} y2={height - 16} />
            {[0, 20, 40, 60, 80, 100].map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={height - 16} y2={height - 12} />
                <text x={x(t)} y={height - 2} textAnchor="middle">
                  {t}
                </text>
              </g>
            ))}
          </g>
        )}
        {med !== null && <line className="swarm-median" x1={x(med)} x2={x(med)} y1={2} y2={height - (axis ? 16 : 0)} />}
        {pts.map((p, i) => {
          const off = hidden?.has(p.d.id);
          return (
            <circle
              key={p.d.id}
              className={`swarm-dot ${off ? "off" : ""} ${ok ? "" : "static"} ${encode ? `enc ${p.d.confidence_band ?? ""}` : ""}`}
              cx={p.cx}
              cy={p.cy}
              r={rad(p.d)}
              data-band={encode ? p.d.confidence_band ?? "" : undefined}
              fill={color}
              style={{ transformOrigin: `${p.cx}px ${p.cy}px`, ...(encode ? { animationDelay: `${Math.min(i, 30) * 18}ms` } : {}) }}
              onClick={onOpen && !off ? () => onOpen(p.d.id) : undefined}
            >
              <title>{`${p.d.id} · O ${score(p.d.opportunity)}${encode ? ` · R ${score(p.d.relevance)} · C ${p.d.confidence_band ?? "-"}` : ""} · ${p.d.title_original}`}</title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}
