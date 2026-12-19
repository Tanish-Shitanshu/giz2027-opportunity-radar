import * as RDialog from "@radix-ui/react-dialog";
import { scaleLog } from "d3-scale";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BAND_SHORT, BAND_TEXT } from "../lib/bands";
import { useElementWidth, useMotionOK, useOnScreen } from "../hooks/motion";
import type { FunnelBand } from "../types";

const fmt = (n: number) => new Intl.NumberFormat("en-GB").format(n);

interface Particle {
  x: number;
  j: number; // jitter across the band, -1..1
  seg: number; // current segment
  sink: number; // -1 = main flow, otherwise the sink index
  t: number; // progress along the sink curve
  v: number;
}

/**
 * Pipeline from every fetched notice to the 50 selected. Band heights use a log scale; removals peel down into
 * labelled sinks. The particles are illustrative motion only: their density per segment is proportional to
 * log10(count), and the printed counts are exact.
 */
export default function FlowFunnel({ bands, onSelect, selected, sheet = true }: { bands: FunnelBand[]; onSelect?: (key: string) => void; selected?: string | null; sheet?: boolean }) {
  const ok = useMotionOK();
  const ref = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useElementWidth(ref, 1000);
  const onScreen = useOnScreen(ref);
  const [open, setOpen] = useState<FunnelBand | null>(null);
  const stages = bands.filter((b) => !b.removed);
  const removals = bands.filter((b) => b.removed);
  const H = 300;
  const top = 46;
  const mid = top + 66;
  const sinkY = 238;
  const max = Math.max(...stages.map((s) => s.count));
  const h = useMemo(() => scaleLog().domain([10, max]).range([8, 104]).clamp(true), [max]);
  const colW = 6;
  const pad = 8;
  const xs = stages.map((_, i) => pad + (i * (width - 2 * pad - colW)) / (stages.length - 1));
  const sinkX = removals.map((_, i) => (xs[i] + colW + xs[i + 1]) / 2);
  const halfAt = (x: number) => {
    for (let i = 0; i < stages.length - 1; i++) {
      if (x <= xs[i + 1]) {
        const t = Math.max(0, (x - xs[i] - colW) / (xs[i + 1] - xs[i] - colW));
        return (h(stages[i].count) * (1 - t) + h(stages[i + 1].count) * t) / 2;
      }
    }
    return h(stages[stages.length - 1].count) / 2;
  };
  // share of particles that peel off at each gap, so that density follows log10(count)
  const peel = stages.slice(0, -1).map((s, i) => 1 - Math.log10(stages[i + 1].count) / Math.log10(s.count));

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
    const sinkColor = getComputedStyle(c).getPropertyValue("--particle-sink").trim() || "#f0605a";
    const parts: Particle[] = [];
    let raf = 0;
    let last = performance.now();
    let spawn = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      spawn += dt * 26;
      while (spawn > 1 && parts.length < 180) {
        spawn -= 1;
        parts.push({ x: xs[0], j: Math.random() * 2 - 1, seg: 0, sink: -1, t: 0, v: 70 + Math.random() * 40 });
      }
      ctx.clearRect(0, 0, width, H);
      for (let k = parts.length - 1; k >= 0; k--) {
        const p = parts[k];
        if (p.sink < 0) {
          p.x += p.v * dt;
          const gapX = sinkX[p.seg];
          if (gapX !== undefined && p.x >= gapX) {
            if (Math.random() < peel[p.seg]) {
              p.sink = p.seg;
              p.t = 0;
            } else p.seg++;
          }
          if (p.x > xs[xs.length - 1] + colW) {
            parts.splice(k, 1);
            continue;
          }
          const y = mid + p.j * (halfAt(p.x) - 2);
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.75;
          ctx.fillRect(p.x, y, 2, 2);
        } else {
          p.t += dt * 0.9;
          if (p.t >= 1) {
            parts.splice(k, 1);
            continue;
          }
          const sx = sinkX[p.sink];
          const y0 = mid + p.j * (halfAt(sx) - 2);
          const x = sx + p.j * 6 * p.t;
          const y = y0 + (sinkY - 22 - y0) * (p.t * p.t);
          ctx.fillStyle = sinkColor;
          ctx.globalAlpha = 0.8 * (1 - p.t * 0.6);
          ctx.fillRect(x, y, 2, 2);
        }
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ok, onScreen, width, stages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (b: FunnelBand) => {
    onSelect?.(b.key);
    if (sheet) setOpen(b);
  };
  const keyProps = (b: FunnelBand) => ({
    role: "button" as const,
    tabIndex: 0,
    "aria-label": `${fmt(Math.abs(b.count))} ${b.label}: show details`,
    "aria-pressed": selected === b.key,
    onClick: () => choose(b),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        choose(b);
      }
    },
  });

  return (
    <div className="flow" ref={ref} data-testid="funnel">
      <svg viewBox={`0 0 ${width} ${H}`} width="100%" height={H} role="group" aria-label="Pipeline from fetched notices to selected records">
        {stages.slice(0, -1).map((s, i) => {
          const x0 = xs[i] + colW;
          const x1 = xs[i + 1];
          const h0 = h(s.count) / 2;
          const h1 = h(stages[i + 1].count) / 2;
          const rm = removals[i];
          const sx = sinkX[i];
          return (
            <g key={`f-${s.key}`}>
              <path d={`M${x0},${mid - h0} C${(x0 + x1) / 2},${mid - h0} ${(x0 + x1) / 2},${mid - h1} ${x1},${mid - h1} L${x1},${mid + h1} C${(x0 + x1) / 2},${mid + h1} ${(x0 + x1) / 2},${mid + h0} ${x0},${mid + h0} Z`} className="flow-band" />
              {rm && (
                <g className={`flow-sink ${selected === rm.key ? "on" : ""}`} {...keyProps(rm)} data-band={rm.key}>
                  <path d={`M${sx - 3},${mid + halfAt(sx)} Q${sx - 3},${sinkY - 30} ${sx - 10},${sinkY - 22} L${sx + 10},${sinkY - 22} Q${sx + 3},${sinkY - 30} ${sx + 3},${mid + halfAt(sx)} Z`} className="sink-band" />
                  <rect x={sx - 62} y={sinkY - 22} width={124} height={50} rx={3} className="sink-box" />
                  <text x={sx} y={sinkY - 2} textAnchor="middle" className="sink-count">
                    −{fmt(-rm.count)}
                  </text>
                  <text x={sx} y={sinkY + 15} textAnchor="middle" className="sink-label">
                    {BAND_SHORT[rm.key] ?? rm.label}
                  </text>
                </g>
              )}
            </g>
          );
        })}
        {stages.map((s, i) => {
          const last = i === stages.length - 1;
          const anchor = i === 0 ? "start" : last ? "end" : "middle";
          const tx = i === 0 ? xs[i] : last ? xs[i] + colW : xs[i] + colW / 2;
          return (
            <g key={s.key} className={`flow-stage ${selected === s.key ? "on" : ""} ${last ? "final" : ""}`} {...keyProps(s)} data-band={s.key}>
              <rect x={xs[i] - 10} y={top - 40} width={colW + 20} height={H - 90} fill="transparent" />
              <rect x={xs[i]} y={mid - h(s.count) / 2} width={colW} height={h(s.count)} className="stage-bar" />
              <text x={tx} y={top - 24} textAnchor={anchor} className="stage-count">
                {fmt(s.count)}
              </text>
              <text x={tx} y={top - 8} textAnchor={anchor} className="stage-label">
                {BAND_SHORT[s.key] ?? s.label}
                {s.by_market ? ` · DE ${fmt(s.by_market.DE ?? 0)} / IN ${fmt(s.by_market.IN ?? 0)}` : ""}
              </text>
            </g>
          );
        })}
      </svg>
      <canvas ref={canvas} className="flow-canvas" style={{ width: "100%", height: H }} aria-hidden="true" />
      <div className="flow-note mono">flow is illustrative; counts are exact · band height on a log scale · select a stage for details</div>
      {sheet && (
        <RDialog.Root open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
          <RDialog.Portal>
            <RDialog.Overlay className="dialog-scrim" />
            <RDialog.Content className="side-sheet" aria-describedby={undefined}>
              {open && (
                <>
                  <div className="label-xs">Pipeline stage</div>
                  <RDialog.Title className="sheet-big">
                    {open.count < 0 ? "−" : ""}
                    {fmt(Math.abs(open.count))}
                  </RDialog.Title>
                  <p className="sheet-sub">{open.label}</p>
                  {open.by_market && (
                    <table className="kv">
                      <tbody>
                        {Object.entries(open.by_market).map(([m, n]) => (
                          <tr key={m}>
                            <td>
                              <span className={`mk ${m}`}>{m}</span>
                            </td>
                            <td className="num">{fmt(n)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {open.parts && (
                    <table className="kv">
                      <tbody>
                        {Object.entries(open.parts).map(([k, n]) => (
                          <tr key={k}>
                            <td>{k.replace(/_/g, " ")}</td>
                            <td className="num">{fmt(n)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <p style={{ marginTop: 12, color: "var(--t2)" }}>{BAND_TEXT[open.key]}</p>
                  <div className="row" style={{ marginTop: 16, display: "flex", gap: 8 }}>
                    <Link className="btn" to={`/audit?band=${open.key}#pipeline`} onClick={() => setOpen(null)}>
                      Open in Data & audit
                    </Link>
                    <RDialog.Close asChild>
                      <button type="button" className="btn ghost" aria-label="Close stage details">
                        <X size={14} aria-hidden="true" /> Close
                      </button>
                    </RDialog.Close>
                  </div>
                </>
              )}
            </RDialog.Content>
          </RDialog.Portal>
        </RDialog.Root>
      )}
    </div>
  );
}
