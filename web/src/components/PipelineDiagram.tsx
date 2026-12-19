import { useEffect, useRef } from "react";
import { useElementWidth, useMotionOK, useOnScreen } from "../hooks/motion";
import type { FunnelBand } from "../types";

const fmt = (n: number) => new Intl.NumberFormat("en-GB").format(n);

/**
 * Operations view of the pipeline: fetch → privacy → snapshot → gate → score → select, with the exact count on
 * every edge and every sink. The moving particles are illustrative only (spawn rate follows log10 of the edge count).
 */
export default function PipelineDiagram({ bands, selected, onSelect }: { bands: FunnelBand[]; selected?: string | null; onSelect: (key: string) => void }) {
  const ok = useMotionOK();
  const ref = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useElementWidth(ref, 1000);
  const onScreen = useOnScreen(ref);
  const b = Object.fromEntries(bands.map((x) => [x.key, x]));
  // out = notices leaving the stage (exact counts from /api/overview)
  const nodes = [
    { key: "fetched", title: "Fetch", sub: "TED + World Bank APIs", out: b.fetched?.count ?? 0 },
    { key: "privacy", title: "Privacy", sub: "drop awards to individuals", out: b.candidates?.count ?? 0 },
    { key: "candidates", title: "Snapshot", sub: "hash, redact, extract", out: b.candidates?.count ?? 0 },
    { key: "gate_passed", title: "Gate", sub: "ten checks G1–G10", out: b.gate_passed?.count ?? 0 },
    { key: "eligible", title: "Score", sub: "R, O, C · dedupe", out: b.eligible?.count ?? 0 },
    { key: "selected", title: "Select", sub: "top 25 per market", out: b.selected?.count ?? 0 },
  ];
  // the privacy step removes before snapshotting, the gate before scoring, and so on
  const sinkAt: Record<number, FunnelBand | undefined> = { 1: b.privacy, 3: b.gate, 4: b.relevance, 5: b.ranked_out };
  const H = 210;
  const nodeW = 132;
  const nodeH = 64;
  const y = 50;
  const gap = (width - nodeW * nodes.length) / (nodes.length - 1);
  const nx = (i: number) => i * (nodeW + gap);
  const midY = y + nodeH / 2;

  useEffect(() => {
    const c = canvas.current;
    if (!c || !ok || !onScreen) {
      c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    const color = getComputedStyle(c).getPropertyValue("--particle").trim() || "#f5c518";
    const segs = nodes.slice(0, -1).map((n, i) => ({ x0: nx(i) + nodeW, x1: nx(i + 1), rate: Math.log10(Math.max(10, n.out)) * 2.2 }));
    const parts: { s: number; t: number; v: number; j: number }[] = [];
    const acc = segs.map(() => 0);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      segs.forEach((sg, i) => {
        acc[i] += dt * sg.rate;
        while (acc[i] > 1) {
          acc[i] -= 1;
          parts.push({ s: i, t: 0, v: 0.55 + Math.random() * 0.35, j: Math.random() * 2 - 1 });
        }
      });
      ctx.clearRect(0, 0, width, H);
      ctx.fillStyle = color;
      for (let k = parts.length - 1; k >= 0; k--) {
        const p = parts[k];
        p.t += p.v * dt;
        if (p.t >= 1) {
          parts.splice(k, 1);
          continue;
        }
        const sg = segs[p.s];
        ctx.globalAlpha = 0.85 * Math.sin(Math.PI * p.t);
        ctx.fillRect(sg.x0 + (sg.x1 - sg.x0) * p.t, midY + p.j * 3, 2, 2);
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ok, onScreen, width]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (key: string) => ({
    role: "button" as const,
    tabIndex: 0,
    "aria-pressed": selected === key,
    onClick: () => onSelect(key),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelect(key);
      }
    },
  });

  return (
    <div className="pipeline" ref={ref} data-testid="pipeline">
      <svg viewBox={`0 0 ${width} ${H}`} width="100%" height={H} role="group" aria-label="Pipeline stages with exact counts">
        {nodes.slice(0, -1).map((_, i) => {
          const x0 = nx(i) + nodeW;
          const x1 = nx(i + 1);
          return (
            <g key={`e${i}`}>
              <line x1={x0} x2={x1} y1={midY} y2={midY} className="pl-edge" />
              <path d={`M${x1 - 6},${midY - 4} L${x1},${midY} L${x1 - 6},${midY + 4}`} className="pl-arrow" />
              <text x={(x0 + x1) / 2} y={midY - 10} textAnchor="middle" className="pl-count">
                {fmt(nodes[i].out)}
              </text>
            </g>
          );
        })}
        {nodes.map((n, i) => {
          const sink = sinkAt[i];
          return (
            <g key={n.key}>
              <g className={`pl-node ${selected === n.key ? "on" : ""} ${i === nodes.length - 1 ? "final" : ""}`} {...press(n.key)} aria-label={`${n.title}: ${fmt(n.out)} out. Show details`} data-band={n.key}>
                <rect x={nx(i)} y={y} width={nodeW} height={nodeH} rx={3} />
                <text x={nx(i) + 10} y={y + 16} className="pl-no">
                  {String(i + 1).padStart(2, "0")}
                </text>
                <text x={nx(i) + 10} y={y + 36} className="pl-title">
                  {n.title}
                </text>
                <text x={nx(i) + 10} y={y + 53} className="pl-sub">
                  {n.sub}
                </text>
                <text x={nx(i) + nodeW - 10} y={y + 16} textAnchor="end" className="pl-node-count">
                  {fmt(n.out)}
                </text>
              </g>
              {sink && (
                <g className={`pl-sink ${selected === sink.key ? "on" : ""}`} {...press(sink.key)} aria-label={`${fmt(-sink.count)} ${sink.label}. Show details`} data-band={sink.key}>
                  <line x1={nx(i) + nodeW / 2} x2={nx(i) + nodeW / 2} y1={y + nodeH} y2={y + nodeH + 30} className="pl-sink-line" />
                  <text x={nx(i) + nodeW / 2} y={y + nodeH + 48} textAnchor="middle" className="pl-sink-count">
                    −{fmt(-sink.count)}
                  </text>
                  <text x={nx(i) + nodeW / 2} y={y + nodeH + 64} textAnchor="middle" className="pl-sink-label">
                    {sink.key === "privacy" ? "privacy exclusions" : sink.key === "gate" ? "gate rejections" : sink.key === "relevance" ? "R < 40 / superseded" : "below top 25 / buyer cap"}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
      <canvas ref={canvas} className="pl-canvas" style={{ width: "100%", height: H }} aria-hidden="true" />
      <div className="flow-note mono">particles are illustrative; every count is exact · select a stage or a sink for details</div>
    </div>
  );
}
