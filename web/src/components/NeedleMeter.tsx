import { motion } from "motion/react";
import { useMotionOK } from "../hooks/motion";

/** Drawing-style semicircular meter with a needle, tick marks and an optional threshold mark. */
export default function NeedleMeter({ value, max = 100, threshold, label, display, tone = "model" }: { value: number; max?: number; threshold?: number; label: string; display: string; tone?: "model" | "fact" | "reject" }) {
  const ok = useMotionOK();
  const W = 190;
  const R = 74;
  const cx = W / 2;
  const cy = 88;
  const ang = (v: number) => Math.PI * (1 - Math.max(0, Math.min(max, v)) / max);
  const pt = (v: number, r: number) => [cx + r * Math.cos(ang(v)), cy - r * Math.sin(ang(v))] as const;
  const rot = -90 + (Math.max(0, Math.min(max, value)) / max) * 180;
  const ticks = Array.from({ length: 21 }, (_, i) => (i * max) / 20);
  return (
    <svg className={`needle ${tone}`} width={W} height={110} viewBox={`0 0 ${W} 110`} role="img" aria-label={`${label}: ${display}`}>
      <path d={`M${cx - R},${cy} A${R},${R} 0 0 1 ${cx + R},${cy}`} className="needle-arc" />
      {threshold !== undefined && <path d={`M${pt(threshold, R)[0]},${pt(threshold, R)[1]} A${R},${R} 0 0 1 ${cx + R},${cy}`} className="needle-zone" />}
      {ticks.map((t, i) => {
        const [x0, y0] = pt(t, R);
        const [x1, y1] = pt(t, R - (i % 5 === 0 ? 9 : 5));
        return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className="needle-tick" />;
      })}
      {[0, max / 2, max].map((t) => {
        const [x, y] = pt(t, R + 10);
        return (
          <text key={t} x={x} y={y + 3} textAnchor="middle" className="needle-num">
            {t}
          </text>
        );
      })}
      {threshold !== undefined && threshold !== max && (
        <text x={pt(threshold, R + 12)[0]} y={pt(threshold, R + 12)[1]} textAnchor="middle" className="needle-thr">
          {threshold}
        </text>
      )}
      <motion.g initial={ok ? { rotate: -90 } : false} animate={{ rotate: rot }} transition={ok ? { type: "spring", stiffness: 120, damping: 14 } : { duration: 0 }} style={{ originX: `${cx}px`, originY: `${cy}px`, transformBox: "view-box" }}>
        <line x1={cx} y1={cy} x2={cx} y2={cy - R + 12} className="needle-hand" />
      </motion.g>
      <circle cx={cx} cy={cy} r={4} className="needle-hub" />
      <text x={cx} y={cy + 20} textAnchor="middle" className="needle-val">
        {display}
      </text>
    </svg>
  );
}
