import { useEffect, useRef, useState } from "react";
import { useMotionOK, useOnScreen } from "../hooks/motion";
import { INDIA_CENTRE, NUTS1 } from "../lib/nuts1";

export interface StateMarker {
  code: string;
  count: number;
}

const toAngles = (lat: number, lng: number) => [Math.PI - ((lng * Math.PI) / 180 - Math.PI / 2), (lat * Math.PI) / 180] as const;

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl") || c.getContext("experimental-webgl"));
  } catch {
    return false;
  }
}

/** Dot-matrix globe (cobe): German records at state level, India as one country-level pulse. No borders. */
export default function Globe({ states, unplacedDE, india, onUnavailable }: { states: StateMarker[]; unplacedDE: number; india: number; onUnavailable: () => void }) {
  const ok = useMotionOK();
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(wrap);
  const [ready, setReady] = useState(false);
  const drag = useRef<{ x: number; phi: number } | null>(null);
  const offset = useRef(0);

  useEffect(() => {
    if (!hasWebGL()) {
      onUnavailable();
      return;
    }
    let globe: { destroy: () => void } | null = null;
    let cancelled = false;
    const size = 420;
    const de = toAngles(51.2, 10.4);
    const ind = toAngles(INDIA_CENTRE.lat, INDIA_CENTRE.lng);
    const still = toAngles(36, 44);
    let phi = ok ? de[0] : still[0];
    let theta = ok ? 0.35 : still[1] * 0.6;
    const t0 = performance.now();
    import("cobe").then(({ default: createGlobe }) => {
      if (cancelled || !canvas.current) return;
      const dark = document.documentElement.dataset.theme !== "drawing";
      const base = states.map((s) => ({ location: [NUTS1[s.code]?.lat ?? 0, NUTS1[s.code]?.lng ?? 0] as [number, number], size: 0.025 + 0.012 * s.count }));
      globe = createGlobe(canvas.current, {
        devicePixelRatio: 2,
        width: size * 2,
        height: size * 2,
        phi,
        theta,
        dark: dark ? 1 : 0,
        diffuse: 1.1,
        mapSamples: 16000,
        mapBrightness: dark ? 6 : 3,
        baseColor: dark ? [0.35, 0.45, 0.5] : [0.95, 0.95, 0.93],
        markerColor: [0.96, 0.77, 0.09],
        glowColor: dark ? [0.25, 0.45, 0.55] : [0.8, 0.85, 0.88],
        markers: [...base, { location: [INDIA_CENTRE.lat, INDIA_CENTRE.lng], size: 0.08 }],
        onRender: (state) => {
          if (ok) {
            const t = (performance.now() - t0) / 1000;
            // ease between facing Germany and facing India, about every 6 s
            const k = (1 - Math.cos((Math.PI * t) / 6)) / 2;
            const target = de[0] + (ind[0] - de[0]) * k;
            if (!drag.current) phi += (target + offset.current - phi) * 0.05;
            theta += ((k > 0.5 ? ind[1] * 0.6 : 0.35) - theta) * 0.03;
            const pulse = 0.06 + 0.035 * (0.5 + 0.5 * Math.sin(t * 3));
            state.markers = [...base, { location: [INDIA_CENTRE.lat, INDIA_CENTRE.lng], size: pulse }];
          }
          state.phi = drag.current ? drag.current.phi : phi;
          state.theta = theta;
          state.width = size * 2;
          state.height = size * 2;
        },
      });
      setReady(true);
    });
    return () => {
      cancelled = true;
      globe?.destroy();
    };
  }, [ok, states, onUnavailable]);

  const total = states.reduce((s, m) => s + m.count, 0);
  return (
    <div className="globe" ref={wrap} data-testid="globe" data-ready={ready} data-motion={ok && onScreen ? "on" : "still"}>
      <canvas
        ref={canvas}
        width={840}
        height={840}
        style={{ width: 420, height: 420, cursor: ok ? "grab" : "default" }}
        aria-hidden="true"
        onPointerDown={(e) => {
          if (!ok) return;
          drag.current = { x: e.clientX, phi: 0 };
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) {
            offset.current += (e.clientX - drag.current.x) / 140;
            drag.current.x = e.clientX;
          }
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
      <ul className="globe-legend" data-testid="globe-markers" aria-label="Markers on the globe">
        <li data-kind="DE-states" data-count={states.length}>
          <span className="g-dot" aria-hidden="true" /> Germany: {total} records in {states.length} states <span className="muted">(approximate, state level)</span>
        </li>
        {states.map((s) => (
          <li key={s.code} className="sr-only" data-kind="DE-state" data-code={s.code} data-count={s.count}>
            {NUTS1[s.code]?.state ?? s.code}: {s.count}
          </li>
        ))}
        <li data-kind="IN-country" data-count={india}>
          <span className="g-dot g-pulse" aria-hidden="true" /> India: {india} records · region not published <span className="muted">(one country-level pulse)</span>
        </li>
        {unplacedDE > 0 && <li data-kind="DE-unplaced">{unplacedDE} German records: region not published</li>}
      </ul>
    </div>
  );
}
