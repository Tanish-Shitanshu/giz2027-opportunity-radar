/* Original isometric construction line art: single-weight strokes, no fills except light hatching. Decorative only. */
import { useState } from "react";
import { useMotionOK } from "../hooks/motion";

function drawOnce(): boolean {
  try {
    if (window.sessionStorage.getItem("radar.art")) return false;
    window.sessionStorage.setItem("radar.art", "1");
    return true;
  } catch {
    return false;
  }
}

/** Wall formwork panels with ties, a slab on falsework props and a crane jib. Sketches itself once per session. */
export function HeroScene({ className = "" }: { className?: string }) {
  const ok = useMotionOK();
  const [draw] = useState(() => ok && drawOnce());
  // isometric helpers: x right-down, y left-down, z up
  const P = (x: number, y: number, z: number) => [300 + (x - y) * 0.866 * 10, 260 + (x + y) * 0.5 * 10 - z * 10] as const;
  const path = (pts: (readonly [number, number])[], close = false) => "M" + pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" L") + (close ? " Z" : "");
  const panels = Array.from({ length: 4 }, (_, i) => i * 6);
  const props = [0, 5, 10, 15, 20];
  return (
    <svg className={`line-art hero-scene ${draw ? "draw" : ""} ${className}`} viewBox="0 0 620 420" aria-hidden="true" focusable="false">
      <g className="la-cyan">
        {/* wall formwork: four panels with walers and tie points */}
        {panels.map((x) => (
          <g key={`p${x}`}>
            <path pathLength={1} d={path([P(x, 0, 0), P(x + 6, 0, 0), P(x + 6, 0, 12), P(x, 0, 12)], true)} />
            <path pathLength={1} d={path([P(x, 0, 4), P(x + 6, 0, 4)])} />
            <path pathLength={1} d={path([P(x, 0, 8), P(x + 6, 0, 8)])} />
            {[1.5, 4.5].map((t) => [2, 6, 10].map((z) => <circle key={`${t}-${z}`} cx={P(x + t, 0, z)[0]} cy={P(x + t, 0, z)[1]} r={1.4} />))}
          </g>
        ))}
        {/* back face of the wall form, showing the tie depth */}
        <path pathLength={1} d={path([P(0, 0, 12), P(0, -2, 12), P(24, -2, 12), P(24, 0, 12)])} />
        {/* slab on falsework props */}
        <path pathLength={1} d={path([P(2, 6, 9), P(22, 6, 9), P(22, 16, 9), P(2, 16, 9)], true)} />
        <path pathLength={1} d={path([P(2, 16, 9), P(2, 16, 8), P(22, 16, 8), P(22, 6, 8), P(22, 6, 9)])} />
        {props.map((x) =>
          [7, 15].map((y) => (
            <g key={`f${x}-${y}`}>
              <path pathLength={1} d={path([P(x + 2, y, 0), P(x + 2, y, 8)])} />
              <path pathLength={1} d={path([P(x + 1.4, y, 0), P(x + 2.6, y, 0)])} />
            </g>
          )),
        )}
        <path pathLength={1} d={path([P(2, 7, 4), P(22, 7, 4)])} />
        <path pathLength={1} d={path([P(2, 15, 4), P(22, 15, 4)])} />
      </g>
      <g className="la-ink">
        {/* crane: lattice tower and jib */}
        <path pathLength={1} d={path([P(30, -6, 0), P(30, -6, 30)])} />
        <path pathLength={1} d={path([P(32, -6, 0), P(32, -6, 30)])} />
        {Array.from({ length: 10 }, (_, i) => (
          <path key={`l${i}`} pathLength={1} d={path([P(30, -6, i * 3), P(32, -6, i * 3 + 3)])} />
        ))}
        <path pathLength={1} d={path([P(4, -6, 30), P(40, -6, 30)])} />
        <path pathLength={1} d={path([P(4, -6, 32), P(40, -6, 32)])} />
        <path pathLength={1} d={path([P(31, -6, 30), P(31, -6, 35), P(4, -6, 32)])} />
        <path pathLength={1} d={path([P(31, -6, 35), P(40, -6, 32)])} />
        <path pathLength={1} d={path([P(12, -6, 30), P(12, -6, 18)])} />
        <path pathLength={1} d={path([P(10.6, -6, 18), P(13.4, -6, 18), P(12, -6, 16.6)], true)} />
      </g>
      {/* light hatching on the slab edge */}
      <g className="la-hatch">
        {Array.from({ length: 12 }, (_, i) => (
          <path key={`h${i}`} d={path([P(3 + i * 1.6, 16, 8), P(4 + i * 1.6, 16, 9)])} />
        ))}
      </g>
    </svg>
  );
}

const G = { fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

export function BridgePier({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="glyph">
      <path {...G} d="M2 7h20M2 9.5h20M9 9.5v12M15 9.5v12M7.5 21.5h9M9 13h6M9 17h6" />
    </svg>
  );
}

export function WaterTank({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="glyph">
      <ellipse {...G} cx="12" cy="5" rx="8" ry="2.5" />
      <path {...G} d="M4 5v12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5V5M4 11c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5" />
    </svg>
  );
}

export function BuildingFrame({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="glyph">
      <path {...G} d="M4 21.5V3.5M12 21.5V3.5M20 21.5V3.5M2.5 21.5h19M4 9.5h16M4 15.5h16M4 3.5h16" />
    </svg>
  );
}

export function FormworkPanel({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="glyph">
      <rect {...G} x="3.5" y="2.5" width="17" height="19" />
      <path {...G} d="M3.5 9h17M3.5 15h17" />
      <circle cx="8" cy="5.8" r="0.9" fill="currentColor" />
      <circle cx="16" cy="5.8" r="0.9" fill="currentColor" />
      <circle cx="8" cy="12" r="0.9" fill="currentColor" />
      <circle cx="16" cy="12" r="0.9" fill="currentColor" />
      <circle cx="8" cy="18.2" r="0.9" fill="currentColor" />
      <circle cx="16" cy="18.2" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function StampGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="glyph">
      <circle {...G} cx="12" cy="12" r="9.5" />
      <circle {...G} cx="12" cy="12" r="7" strokeDasharray="1.6 1.6" />
      <path {...G} d="M8.2 12.3l2.6 2.5 5-5.4" />
    </svg>
  );
}

/** Glyph for a segment label (bridge pier, water tank, building frame, otherwise a formwork panel). */
export function SegmentGlyph({ segment, size = 16 }: { segment: string | null | undefined; size?: number }) {
  const s = (segment ?? "").toLowerCase();
  if (s.startsWith("bridge")) return <BridgePier size={size} />;
  if (s.startsWith("water")) return <WaterTank size={size} />;
  if (s.includes("building")) return <BuildingFrame size={size} />;
  return <FormworkPanel size={size} />;
}
