import { useMemo, useRef, useState } from "react";
import { STAGE_LABEL, score } from "../format";
import { useMotionOK, useOnScreen } from "../hooks/motion";
import type { Summary } from "../types";

/** Radar scope: every blip is one shipped record, placed deterministically from its scores. */

const W = 760;
const H = 660;
const CX = W / 2;
const CY = H / 2;
const R = 290;
const PERIOD = 8; // seconds per revolution
const GAMMA = 0.5; // radius = R * sqrt((100 - O) / 60), so the strong German cluster is not crushed into the centre
const PAD = 7; // degrees kept clear on each side of the market divider
const RINGS = [90, 80, 70, 60, 50, 40];

const SHORT: Record<string, string> = {
  "Bridges & tunnels": "Bridges & tunnels",
  "Energy & industrial": "Energy & industrial",
  "Non-residential buildings": "Non-residential",
  "Residential buildings": "Residential",
  "Water & wastewater": "Water",
  Unclassified: "Unclassified",
  "Roads & rail": "Roads & rail",
};

export function radiusFor(o: number): number {
  const c = Math.min(100, Math.max(40, o));
  return R * ((100 - c) / 60) ** GAMMA;
}

/** Angle in degrees, clockwise from 12 o'clock. */
function point(theta: number, r: number): [number, number] {
  const a = (theta * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
}

function wedge(theta0: number, theta1: number, r: number): string {
  const [x0, y0] = point(theta0, r);
  const [x1, y1] = point(theta1, r);
  const large = Math.abs(theta1 - theta0) > 180 ? 1 : 0;
  return `M${CX},${CY} L${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} Z`;
}

interface Placed {
  row: Summary;
  theta: number;
  r: number;
  x: number;
  y: number;
  size: number;
  hit: number;
}

export function layout(rows: Summary[], segments: string[]): { placed: Placed[]; sectors: { market: string; segment: string; from: number; to: number }[] } {
  const width = (180 - 2 * PAD) / Math.max(1, segments.length);
  const sectors: { market: string; segment: string; from: number; to: number }[] = [];
  const placed: Placed[] = [];
  for (const market of ["DE", "IN"]) {
    segments.forEach((seg, i) => {
      // IN fills the right half clockwise from the top; DE mirrors it on the left half.
      const from = market === "IN" ? PAD + i * width : 360 - PAD - (i + 1) * width;
      sectors.push({ market, segment: seg, from, to: from + width });
      const group = rows
        .filter((r) => r.market === market && (r.segment ?? "Unclassified") === seg)
        .sort((a, b) => (b.opportunity ?? 0) - (a.opportunity ?? 0) || (a.id < b.id ? -1 : 1));
      // zig-zag the angular slots so neighbours in angle have different radii
      const order: number[] = [];
      for (let lo = 0, hi = group.length - 1; lo <= hi; lo++, hi--) {
        order.push(lo);
        if (hi !== lo) order.push(hi);
      }
      order.forEach((gi, slot) => {
        const row = group[gi];
        const theta = from + ((slot + 0.5) / group.length) * width;
        const r = radiusFor(row.opportunity ?? 40);
        const [x, y] = point(theta, r);
        const rel = Math.min(100, Math.max(40, row.relevance ?? 40));
        placed.push({ row, theta, r, x, y, size: 2.5 + (3.5 * (rel - 40)) / 60, hit: 0 });
      });
    });
  }
  // hit areas never overlap: at most half the distance to the nearest neighbour
  for (const p of placed) {
    let nn = Infinity;
    for (const q of placed) if (q !== p) nn = Math.min(nn, Math.hypot(p.x - q.x, p.y - q.y));
    p.hit = Math.max(p.size, Math.min(p.size + 6, nn / 2));
  }
  placed.sort((a, b) => (b.row.opportunity ?? 0) - (a.row.opportunity ?? 0) || (a.row.id < b.row.id ? -1 : 1));
  return { placed, sectors };
}

export default function Scope({ rows, segments, dimmed, onOpen, label = "Radar scope of the 50 verified records" }: { rows: Summary[]; segments: string[]; dimmed?: Set<string>; onOpen: (id: string) => void; label?: string }) {
  const ok = useMotionOK();
  const wrap = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(wrap);
  const [hover, setHover] = useState<Placed | null>(null);
  const { placed, sectors } = useMemo(() => layout(rows, segments), [rows, segments]);
  const running = ok && onScreen;

  return (
    <div className="scope" ref={wrap} data-testid="scope">
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={label} className={running ? "running" : "paused"} data-animating={running ? "true" : "false"}>
        <defs>
          <radialGradient id="scope-glass" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#1d2a31" />
            <stop offset="100%" stopColor="#111a1e" />
          </radialGradient>
        </defs>
        <circle cx={CX} cy={CY} r={R} fill="url(#scope-glass)" stroke="var(--on-dark-line)" />
        {sectors.map((s) => (
          <path key={`${s.market}-${s.segment}`} d={wedge(s.from, s.to, R)} className="sector" />
        ))}
        {RINGS.map((o) => (
          <circle key={o} cx={CX} cy={CY} r={radiusFor(o)} className={o === 40 ? "ring edge" : "ring"} />
        ))}
        <line x1={CX} y1={CY - R - 14} x2={CX} y2={CY + R + 14} className="divider" />
        {RINGS.map((o) => (
          <text key={`l${o}`} x={CX + 4} y={CY - radiusFor(o) - 3} className="ring-label">
            {o}
          </text>
        ))}
        <text x={CX + 4} y={CY - 4} className="ring-label">100</text>
        <text x={CX - 12} y={22} className="market-label" textAnchor="end">DE · TED</text>
        <text x={CX + 12} y={22} className="market-label">IN · World Bank</text>
        <text x={CX} y={H - 6} className="axis-note" textAnchor="middle">radius: opportunity, 100 at the centre to 40 at the edge (square-root scale)</text>
        {sectors
          .filter((s) => s.market === "IN" || s.market === "DE")
          .map((s) => {
            const mid = (s.from + s.to) / 2;
            const [x, y] = point(mid, R + 14);
            const anchor = s.market === "IN" ? "start" : "end";
            return (
              <text key={`t-${s.market}-${s.segment}`} x={x} y={y + 4} textAnchor={anchor} className="sector-label">
                {SHORT[s.segment] ?? s.segment}
              </text>
            );
          })}
        <g className="sweep" style={{ animationDuration: `${PERIOD}s` }} aria-hidden="true">
          {Array.from({ length: 14 }).map((_, i) => (
            <path key={i} d={wedge(-(i + 1) * 2.4, -i * 2.4, R)} fill="var(--signal-500)" fillOpacity={0.2 * (1 - i / 14)} />
          ))}
          <line x1={CX} y1={CY} x2={CX} y2={CY - R} stroke="var(--signal-500)" strokeWidth="1.5" />
        </g>
        <circle cx={CX} cy={CY} r={2.5} fill="var(--signal-500)" />
        {placed.map((p, i) => {
          const dim = dimmed?.has(p.row.id);
          const band = p.row.confidence_band ?? "low";
          const color = p.row.market === "DE" ? "var(--de-blip)" : "var(--in-blip)";
          return (
            <g
              key={p.row.id}
              className={`blip ${dim ? "dim" : ""}`}
              role="link"
              tabIndex={dim ? -1 : 0}
              aria-label={`${p.row.market} rank ${i + 1}: ${p.row.title_original}. Opportunity ${score(p.row.opportunity)}, relevance ${score(p.row.relevance)}, confidence ${band}`}
              data-id={p.row.id}
              onMouseEnter={() => setHover(p)}
              onMouseLeave={() => setHover((h) => (h?.row.id === p.row.id ? null : h))}
              onFocus={() => setHover(p)}
              onBlur={() => setHover((h) => (h?.row.id === p.row.id ? null : h))}
              onClick={() => onOpen(p.row.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpen(p.row.id);
                }
              }}
            >
              <circle cx={p.x} cy={p.y} r={p.hit} fill="transparent" />
              <circle
                className="flare"
                cx={p.x}
                cy={p.y}
                r={p.size + 3}
                style={{ animationDuration: `${PERIOD}s`, animationDelay: `${(((p.theta % 360) + 360) % 360) / 360 * PERIOD}s`, transformOrigin: `${p.x}px ${p.y}px` }}
              />
              <circle className="score-ring" cx={p.x} cy={p.y} r={p.size + 2.5} />
              <circle className={`core ${band}`} cx={p.x} cy={p.y} r={p.size} style={{ ["--c" as string]: color }} />
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="scope-tip" role="tooltip" style={{ left: `${(hover.x / W) * 100}%`, top: `${(hover.y / H) * 100}%` }}>
          <div className="tip-head">
            <span className={`mk ${hover.row.market}`}>{hover.row.market}</span>
            <span className="mono">{hover.row.id}</span>
          </div>
          <div className="tip-title">{hover.row.title_original}</div>
          <div className="tip-buyer">{hover.row.buyer ?? "buyer not published"}</div>
          <div className="tip-scores mono">
            <span>R {score(hover.row.relevance)}</span>
            <span>O {score(hover.row.opportunity)}</span>
            <span>C {score(hover.row.confidence, 2)}</span>
            <span>{hover.row.stage ? STAGE_LABEL[hover.row.stage] : ""}</span>
          </div>
        </div>
      )}
      <div className="sr-only">
      <table>
        <caption>Records on the radar, by opportunity</caption>
        <thead>
          <tr>
            <th>Rank</th>
            <th>Market</th>
            <th>Title</th>
            <th>Opportunity</th>
            <th>Relevance</th>
            <th>Confidence</th>
          </tr>
        </thead>
        <tbody>
          {placed.map((p, i) => (
            <tr key={p.row.id}>
              <td>{i + 1}</td>
              <td>{p.row.market}</td>
              <td>{p.row.title_original}</td>
              <td>{score(p.row.opportunity)}</td>
              <td>{score(p.row.relevance)}</td>
              <td>{p.row.confidence_band}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

export function ScopeLegend() {
  return (
    <ul className="scope-legend" aria-label="How to read the scope">
      <li>
        <svg width="18" height="12" aria-hidden="true">
          <circle cx="5" cy="6" r="2.5" fill="var(--de-blip)" />
          <circle cx="13" cy="6" r="4.5" fill="var(--de-blip)" />
        </svg>
        size = relevance
      </li>
      <li>
        <svg width="34" height="12" aria-hidden="true">
          <circle cx="5" cy="6" r="4" fill="var(--in-blip)" />
          <circle cx="17" cy="6" r="4" fill="var(--in-blip)" fillOpacity="0.45" />
          <circle cx="29" cy="6" r="3.5" fill="none" stroke="var(--in-blip)" strokeWidth="1.5" />
        </svg>
        fill = confidence high / medium / low
      </li>
      <li>
        <svg width="14" height="12" aria-hidden="true">
          <circle cx="7" cy="6" r="5" fill="none" stroke="var(--model-on-dark)" strokeDasharray="2 2" />
        </svg>
        dashed ring = model score
      </li>
    </ul>
  );
}
