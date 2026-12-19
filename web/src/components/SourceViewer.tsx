import { useEffect, useMemo, useRef, useState } from "react";
import { useMotionOK } from "../hooks/motion";
import type { EvidenceSpan } from "../types";

interface Piece {
  text: string;
  quote: boolean;
  spans: number[];
  start: number;
}

/** The normalised snapshot with the fact quote and evidence spans marked at their exact offsets. */
export default function SourceViewer({ text, quote, spans, lit }: { text: string; quote: { char_start: number; char_end: number } | null; spans: EvidenceSpan[]; lit: number | null }) {
  const ok = useMotionOK();
  const box = useRef<HTMLDivElement>(null);
  const [swept, setSwept] = useState(!ok);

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

  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(".hl");
    if (box.current && el) box.current.scrollTop = Math.max(0, el.offsetTop - 60);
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

  return (
    <div className="source-viewer" ref={box} data-testid="quote-context" tabIndex={0} aria-label="Source snapshot, normalised, with the fact quote and evidence spans marked">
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
  );
}
