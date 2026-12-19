import { useEffect, useRef, useState } from "react";
import { useMotionOK } from "../hooks/motion";

const played = new Set<string>();

/** Counts up to `value` once per session for each `id`; afterwards, and under reduced motion, shows the value at once. */
export function CountUp({ id, value, format, duration = 900, start = true }: { id: string; value: number; format: (v: number) => string; duration?: number; start?: boolean }) {
  const ok = useMotionOK();
  const already = (() => {
    if (played.has(id)) return true;
    try {
      return window.sessionStorage.getItem(`radar.count.${id}`) === "1";
    } catch {
      return false;
    }
  })();
  const animate = ok && !already;
  const [shown, setShown] = useState(animate ? 0 : value);
  const raf = useRef(0);

  useEffect(() => {
    if (!animate) {
      setShown(value);
      return;
    }
    if (!start) return;
    played.add(id);
    try {
      window.sessionStorage.setItem(`radar.count.${id}`, "1");
    } catch {
      /* session storage unavailable: the module-level set still prevents replays */
    }
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      const eased = 1 - (1 - p) ** 3;
      setShown(value * eased);
      if (p < 1) raf.current = requestAnimationFrame(tick);
      else setShown(value);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, value]);

  return (
    <span className="num" data-final={format(value)}>
      <span className="sr-only">{format(value)}</span>
      <span aria-hidden="true">{format(shown)}</span>
    </span>
  );
}
