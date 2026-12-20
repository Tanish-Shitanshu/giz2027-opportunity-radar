import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../state";

interface Stop {
  title: string;
  text: string;
  path: string;
  target: string;
}

const fmt = (n: number) => new Intl.NumberFormat("en-GB").format(n);

/** A seven-stop spotlight walkthrough that follows the demo script. */
export default function Tour({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { overview } = useApp();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const topId = overview?.top_record ?? "";
  const stops: Stop[] = useMemo(() => {
    const f = Object.fromEntries((overview?.funnel ?? []).map((b) => [b.key, b.count]));
    return [
      { title: "The scope", text: "Each blip is one of the 50 verified notices. Nearer the centre means a higher opportunity score; Germany is on the left, India on the right.", path: "/", target: "scope" },
      {
        title: "The funnel",
        text: f.fetched ? `${fmt(f.fetched)} notices fetched, ${fmt(-f.privacy)} excluded for privacy, ${fmt(-f.gate)} rejected by the gate, ${fmt(f.eligible)} eligible, 25 + 25 selected.` : "From every fetched notice to the 25 + 25 selected.",
        path: "/",
        target: "funnel",
      },
      { title: "Sort and filter", text: "Click a column header: rows slide to their new place. Every filter lives in the URL, so Back and Forward work.", path: "/radar", target: "radar-table" },
      { title: "The inspection strip", text: "Opening a record replays its ten gate checks in sequence. Click any cell to see what it compared.", path: `/records/${topId}`, target: "inspection" },
      { title: "Relevance, assembled", text: "Three witnesses combine by noisy-OR. Hover one to light up its evidence in the source. The AI witness is capped at 0.40.", path: `/records/${topId}`, target: "relevance" },
      { title: "An attack the gate catches", text: "One changed letter: WU-Beton becomes WU-Eeton. Fuzzy matching would accept it; the gate rejects it at G3.", path: `/gate-lab?record=${topId}&attack=char_substitution`, target: "chardiff" },
      { title: "v1.0.0 vs v1.1.0", text: "Same facts, only the two semantic anchors changed. See how the AI witness spread out and which ranks moved.", path: "/method", target: "comparison" },
    ];
  }, [overview]);

  const stop = stops[i];

  useEffect(() => {
    navigate(stop.path, stop.path.startsWith("/records/") ? { state: { fromList: false } } : undefined);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  const measure = useCallback(() => {
    const el = document.querySelector<HTMLElement>(`[data-tour="${stop.target}"]`);
    if (!el) return false;
    // Present mode zooms the body; the tour layer lives inside it, so convert to unzoomed CSS pixels
    const z = Number(getComputedStyle(document.body).zoom) || 1;
    const r = el.getBoundingClientRect();
    setRect(new DOMRect(r.left / z, r.top / z, r.width / z, r.height / z));
    return true;
  }, [stop.target]);

  useLayoutEffect(() => {
    setRect(null);
    let tries = 0;
    let timer = 0;
    const find = () => {
      const el = document.querySelector<HTMLElement>(`[data-tour="${stop.target}"]`);
      if (el) {
        el.scrollIntoView({ block: "center", behavior: "auto" });
        window.setTimeout(measure, 60);
        return;
      }
      if (tries++ < 60) timer = window.setTimeout(find, 100);
    };
    find();
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [stop.target, measure]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setI((x) => Math.min(stops.length - 1, x + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setI((x) => Math.max(0, x - 1));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, stops.length]);

  const zoom = Number(getComputedStyle(document.body).zoom) || 1;
  const vw = window.innerWidth / zoom;
  const vh = window.innerHeight / zoom;
  const pad = 6;
  const hole = rect ? { left: Math.max(4, rect.left - pad), top: Math.max(4, rect.top - pad), width: Math.min(vw - 8, rect.width + 2 * pad), height: Math.min(vh - 8, rect.height + 2 * pad) } : null;
  let card = { left: vw / 2 - 170, top: vh / 2 - 80 };
  if (hole) {
    const below = hole.top + hole.height + 12;
    const right = hole.left + hole.width + 12;
    if (below + 170 < vh) card = { left: Math.min(vw - 352, Math.max(12, hole.left)), top: below };
    else if (right + 352 < vw) card = { left: right, top: Math.max(12, Math.min(vh - 200, hole.top)) };
    else if (hole.top - 182 > 0) card = { left: Math.min(vw - 352, Math.max(12, hole.left)), top: hole.top - 182 };
    else card = { left: Math.min(vw - 352, Math.max(12, hole.left + 16)), top: Math.max(12, hole.top + 16) };
  }

  return (
    <div className="tour-layer" data-testid="tour">
      {hole ? <div className="tour-hole" style={hole} /> : <div className="tour-hole" style={{ left: vw / 2, top: vh / 2, width: 0, height: 0 }} />}
      <div className="tour-card" role="dialog" aria-modal="false" aria-labelledby="tour-title" style={card} data-stop={i + 1}>
        <div className="tour-progress" aria-hidden="true">
          <i style={{ transform: `scaleX(${(i + 1) / stops.length})` }} />
        </div>
        <div className="label-xs">
          Tour · {i + 1} / {stops.length}
        </div>
        <h2 id="tour-title">{stop.title}</h2>
        <p>{stop.text}</p>
        <div className="tour-foot">
          <span className="dots" aria-hidden="true">
            {stops.map((_, k) => (
              <i key={k} className={k <= i ? "on" : ""} />
            ))}
          </span>
          <button type="button" className="btn on-dark" onClick={() => setI((x) => Math.max(0, x - 1))} disabled={i === 0}>
            Back
          </button>
          {i < stops.length - 1 ? (
            <button type="button" className="btn signal" onClick={() => setI((x) => x + 1)} autoFocus>
              Next
            </button>
          ) : (
            <button type="button" className="btn signal" onClick={onClose} autoFocus>
              Finish
            </button>
          )}
          <button type="button" className="btn on-dark" onClick={onClose} aria-label="Close the tour">
            Esc
          </button>
        </div>
      </div>
    </div>
  );
}
