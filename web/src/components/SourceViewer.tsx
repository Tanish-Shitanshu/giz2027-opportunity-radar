import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMotionOK } from "../hooks/motion";
import type { EvidenceSpan } from "../types";

interface Piece {
  text: string;
  quote: boolean;
  spans: number[];
  start: number;
}

interface Mark {
  key: string;
  kind: "quote" | "span";
  id: number | null;
  top: number;
  height: number;
  label: string;
}

/** The normalised snapshot with the fact quote and evidence spans marked at their exact offsets, plus a minimap. */
export default function SourceViewer({ text, quote, spans, lit, maxHeight = 420 }: { text: string; quote: { char_start: number; char_end: number } | null; spans: EvidenceSpan[]; lit: number | null; maxHeight?: number }) {
  const ok = useMotionOK();
  const box = useRef<HTMLDivElement>(null);
  const [swept, setSwept] = useState(!ok);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [view, setView] = useState({ top: 0, height: 1 });

  const pieces = useMemo(() => {
    const cuts = new Set<number>([0, text.length]);
    if (quote) {
      cuts.add(quote.char_start);
      cuts.add(quote.char_end);
    }
    for (const s of spans) {
      cuts.add(s.char_start);
      cuts.add(s.char_end);
    }
    const sorted = [...cuts].filter((c) => c >= 0 && c <= text.length).sort((a, b) => a - b);
    const out: Piece[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (a === b) continue;
      out.push({
        text: text.slice(a, b),
        start: a,
        quote: !!quote && a >= quote.char_start && b <= quote.char_end,
        spans: spans.filter((s) => a >= s.char_start && b <= s.char_end).map((s) => s.id),
      });
    }
    return out;
  }, [text, quote, spans]);

  const syncView = () => {
    const el = box.current;
    if (!el) return;
    const h = el.scrollHeight || 1;
    setView({ top: el.scrollTop / h, height: Math.min(1, el.clientHeight / h) });
  };

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const h = el.scrollHeight || 1;
    const out: Mark[] = [];
    const measure = (sel: string, key: string, kind: Mark["kind"], id: number | null, label: string) => {
      const nodes = Array.from(el.querySelectorAll<HTMLElement>(sel));
      if (!nodes.length) return;
      const top = Math.min(...nodes.map((n) => n.offsetTop));
      const bottom = Math.max(...nodes.map((n) => n.offsetTop + n.offsetHeight));
      out.push({ key, kind, id, top: top / h, height: Math.max(0.012, (bottom - top) / h), label });
    };
    measure(".hl", "quote", "quote", null, "fact quote");
    for (const s of spans) measure(`.span.s${s.id}`, `s${s.id}`, "span", s.id, `evidence span ${s.id}: ${s.supports}`);
    setMarks(out);
    syncView();
  }, [pieces, spans]);

  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(".hl");
    if (box.current && el) box.current.scrollTop = Math.max(0, el.offsetTop - 60);
    syncView();
    if (!ok) {
      setSwept(true);
      return;
    }
    setSwept(false);
    const t = window.setTimeout(() => setSwept(true), 350);
    return () => window.clearTimeout(t);
  }, [pieces, ok]);

  useEffect(() => {
    if (lit === null || !box.current) return;
    const el = box.current.querySelector<HTMLElement>(`.span.s${lit}`);
    if (el) box.current.scrollTop = Math.max(0, el.offsetTop - 60);
  }, [lit]);

  const jump = (m: Mark) => {
    const el = box.current;
    if (el) el.scrollTop = Math.max(0, m.top * el.scrollHeight - 40);
  };

  return (
    <div className="viewer-wrap">
      <div className="source-viewer" ref={box} data-testid="quote-context" tabIndex={0} aria-label="Source snapshot, normalised, with the fact quote and evidence spans marked" style={{ maxHeight }} onScroll={syncView}>
        {pieces.map((p) => {
          if (!p.quote && p.spans.length === 0) return <span key={p.start}>{p.text}</span>;
          const cls = [p.quote ? `hl ${swept ? "swept" : ""}` : "", ...p.spans.map((id) => `span s${id}`), lit !== null && p.spans.includes(lit) ? "lit" : ""].join(" ");
          return (
            <span key={p.start} className={cls} data-spans={p.spans.join(",")}>
              {p.text}
            </span>
          );
        })}
      </div>
      <div className="minimap" data-testid="minimap" aria-label="Minimap of the marked passages" role="group">
        <span className="mm-view" style={{ top: `${view.top * 100}%`, height: `${view.height * 100}%` }} aria-hidden="true" />
        {marks.map((m) => (
          <button
            key={m.key}
            type="button"
            className={`mm-mark ${m.kind} ${m.id !== null ? `s${m.id}` : ""} ${lit !== null && m.id === lit ? "lit" : ""}`}
            style={{ top: `${m.top * 100}%`, height: `${m.height * 100}%` }}
            onClick={() => jump(m)}
            aria-label={`Scroll to the ${m.label}`}
            data-mark={m.key}
          />
        ))}
      </div>
    </div>
  );
}
