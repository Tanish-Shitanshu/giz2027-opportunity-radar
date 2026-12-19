import { CornerDownLeft, FileText, LayoutDashboard, Search } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { score } from "../format";
import { useMotionOK } from "../hooks/motion";
import type { Summary } from "../types";

interface Item {
  kind: "page" | "record";
  id: string;
  title: string;
  sub: string;
  to: string;
  hay: string;
}

const PAGES: Item[] = [
  { kind: "page", id: "p-overview", title: "Overview", sub: "Radar scope, headline numbers, pipeline", to: "/", hay: "overview home scope kpi funnel" },
  { kind: "page", id: "p-radar", title: "Radar", sub: "Table, scope and market comparison of the 50 records", to: "/radar", hay: "radar table records list filter export" },
  { kind: "page", id: "p-gate", title: "Gate Lab", sub: "Attack a quote and watch the citation gate", to: "/gate-lab", hay: "gate lab red team attack quote hallucination" },
  { kind: "page", id: "p-method", title: "Method", sub: "Formulas, playgrounds, v1.0.0 vs v1.1.0, sensitivity", to: "/method", hay: "method formula config sensitivity ablation what-if" },
  { kind: "page", id: "p-audit", title: "Data & audit", sub: "Sources, pipeline, rejections, privacy, audit log", to: "/audit", hay: "data audit sources verification log privacy" },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Substring matches rank first (earlier is better); otherwise every query character must appear in order. */
function rank(hay: string, q: string): number {
  const i = hay.indexOf(q);
  if (i >= 0) return 1000 - i;
  let pos = 0;
  for (const ch of q) {
    pos = hay.indexOf(ch, pos);
    if (pos < 0) return -1;
    pos++;
  }
  return 100 - pos / 10;
}

export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const ok = useMotionOK();
  const [q, setQ] = useState("");
  const [records, setRecords] = useState<Summary[]>([]);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    input.current?.focus();
    api<{ items: Summary[] }>("/api/records").then((d) => setRecords(d.items)).catch(() => setRecords([]));
    return () => prev?.focus?.();
  }, []);

  const items = useMemo(() => {
    const recs: Item[] = records.map((r) => ({
      kind: "record",
      id: r.id,
      title: r.title_original,
      sub: `${r.id} · ${r.buyer ?? "buyer not published"} · O ${score(r.opportunity)}`,
      to: `/records/${encodeURIComponent(r.id)}`,
      hay: fold([r.id, r.title_original, r.title_en ?? "", r.buyer ?? "", r.winners.join(" "), r.segment ?? ""].join(" ")),
    }));
    const needle = fold(q.trim());
    if (!needle) return [...PAGES, ...recs.slice(0, 8)];
    return [...PAGES, ...recs]
      .map((it) => ({ it, s: rank(fold(it.title) + " " + it.hay, needle) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 30)
      .map((x) => x.it);
  }, [q, records]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (it: Item | undefined) => {
    if (!it) return;
    onClose();
    navigate(it.to, it.kind === "record" ? { state: { fromList: true } } : undefined);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(items[active]);
    }
  };

  const pages = items.filter((i) => i.kind === "page");
  const recs = items.filter((i) => i.kind === "record");
  let idx = -1;
  const row = (it: Item) => {
    idx++;
    const i = idx;
    return (
      <li
        key={it.id}
        id={`pal-${i}`}
        role="option"
        aria-selected={i === active}
        data-index={i}
        className="palette-item"
        onMouseMove={() => setActive(i)}
        onClick={() => go(it)}
      >
        {it.kind === "page" ? <LayoutDashboard size={16} aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />}
        <span style={{ minWidth: 0 }}>
          <span className="t">{it.title}</span>
          <span className="sub">{it.sub}</span>
        </span>
        {i === active && <CornerDownLeft size={14} aria-hidden="true" />}
      </li>
    );
  };

  return (
    <div className="palette-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        initial={ok ? { opacity: 0, y: -8, scale: 0.98 } : false}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.16 }}
        onKeyDown={onKey}
      >
        <div className="palette-input">
          <Search size={16} aria-hidden="true" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search records by title, buyer or id, or jump to a page"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items.length ? `pal-${active}` : undefined}
            aria-label="Search records and pages"
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="palette-list" id="palette-list" role="listbox" aria-label="Results" ref={list}>
          {items.length === 0 && <li className="group">No record or page matches “{q}”.</li>}
          {pages.length > 0 && (
            <li className="group" role="presentation">
              Pages
            </li>
          )}
          {pages.map(row)}
          {recs.length > 0 && (
            <li className="group" role="presentation">
              Records
            </li>
          )}
          {recs.map(row)}
        </ul>
        <div className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>Enter</kbd> open
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </div>
      </motion.div>
    </div>
  );
}
