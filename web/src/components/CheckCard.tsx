/* G1-G10 check cards: a popover anchored to a check cell that shows what the check asks, the real values it compared and why it exists. */
import * as Popover from "@radix-ui/react-popover";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CHECK_LABEL, dateTime } from "../format";
import { useMotionOK } from "../hooks/motion";
import type { GateCheck, RecordDetail } from "../types";

const ASK: Record<string, string> = {
  G1_SOURCE_ALLOWLIST: "Is the source URL https and on a host this source is allowed to cite?",
  G2_SNAPSHOT_INTEGRITY: "Does the stored snapshot still hash to the SHA-256 recorded when it was captured?",
  G3_QUOTE_PRESENT: "Is the fact quote an exact substring of the normalised snapshot?",
  G4_QUOTE_LENGTH: "Is the quote between 8 and 60 words long?",
  G5_QUOTE_UNEDITED: "Is the quote free of ellipses and square brackets, the marks of an edited quote?",
  G6_QUOTE_NO_PII: "Is the quote free of e-mail addresses, phone numbers and personal names?",
  G7_DATE_IN_WINDOW: "Is the publication date inside the 12-month window and written in the source?",
  G8_FIELD_GROUNDING: "Does every fact field value appear in the snapshot?",
  G9_EVIDENCE_BINDING: "Is every evidence span an exact substring that contains the keyword it supports?",
  G10_URL_REACHABLE: "Did the source URL answer, and was the notice confirmed by the official source?",
  G3_LIVE_SOURCE: "Is the quote found in the freshly fetched live source?",
};

const EXISTS: Record<string, string> = {
  G1_SOURCE_ALLOWLIST: "A quote is only as good as where it came from. Only official procurement portals count.",
  G2_SNAPSHOT_INTEGRITY: "Every later check reads the snapshot. If it changed after capture, nothing downstream can be trusted.",
  G3_QUOTE_PRESENT: "This is the core rule: no paraphrase, no close match. A model that invents a sentence fails here.",
  G4_QUOTE_LENGTH: "Very short quotes match by accident; very long ones hide what they prove.",
  G5_QUOTE_UNEDITED: "An ellipsis or bracket means someone edited the words, so the quote is no longer verbatim.",
  G6_QUOTE_NO_PII: "Shipped records must not carry personal data, even when the public notice does.",
  G7_DATE_IN_WINDOW: "The brief asks for the last 12 months. The date must also be in the source, not inferred.",
  G8_FIELD_GROUNDING: "Buyer, winners, value and codes are facts only if the source says them.",
  G9_EVIDENCE_BINDING: "Scores lean on evidence spans; each must be real text that contains its keyword.",
  G10_URL_REACHABLE: "A reviewer must be able to open the notice and see the same text.",
  G3_LIVE_SOURCE: "Confirms the quote against the source as it is today, not only the stored copy.",
};

const short = (code: string) => code.split("_")[0];
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();

function Row({ k, children, ok }: { k: string; children: React.ReactNode; ok?: boolean | null }) {
  return (
    <div className="cc-row">
      <span className="cc-k">{k}</span>
      <span className="cc-v">{children}</span>
      {ok !== undefined && ok !== null && <span className={`cc-tick ${ok ? "y" : "n"}`} aria-label={ok ? "yes" : "no"}>{ok ? "✓" : "✗"}</span>}
    </div>
  );
}

function dateVariants(iso: string): string[] {
  const [y, m, d] = iso.slice(0, 10).split("-");
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1];
  return [`${y}-${m}-${d}`, `${d}-${mon}-${y}`, `${d}/${m}/${y}`, `${y}/${m}/${d}`, `${d}.${m}.${y}`];
}

function Compared({ c, detail, quote, snapshot }: { c: GateCheck; detail: RecordDetail; quote: string; snapshot: string | null }) {
  const r = detail.record;
  const d = c.detail || "";
  switch (c.code) {
    case "G1_SOURCE_ALLOWLIST": {
      const host = /host ([^;]+);/.exec(d)?.[1] ?? "";
      const allowed = (/allowed: (.*)$/.exec(d)?.[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      return (
        <>
          <Row k="host">
            <span className="mono">{host}</span>
          </Row>
          <div className="cc-k">allowlist for {r.source.name}</div>
          <ul className="cc-list">
            {allowed.map((h) => (
              <li key={h} className={h === host ? "hit" : ""}>
                <span className="mono">{h}</span> {h === host && <span className="cc-tick y">✓ match</span>}
              </li>
            ))}
          </ul>
        </>
      );
    }
    case "G2_SNAPSHOT_INTEGRITY": {
      const recomputed = /sha256 ([0-9a-f]+)/.exec(d)?.[1] ?? "";
      const recorded = r.source.snapshot_sha256_redacted;
      return (
        <>
          <Row k="recorded">
            <span className="mono">{recorded.slice(0, 12)}</span>
          </Row>
          <Row k="recomputed" ok={recomputed.slice(0, 12) === recorded.slice(0, 12) && c.passed}>
            <span className="mono">{recomputed.slice(0, 12)}</span>
          </Row>
          <p className="cc-note">first 12 of 64 hex digits; the gate compares all 64</p>
        </>
      );
    }
    case "G3_QUOTE_PRESENT":
    case "G3_LIVE_SOURCE": {
      const m = /offset (\d+)-(\d+)/.exec(d);
      const qc = detail.quote_context;
      const same = qc && norm(quote) === norm(r.facts.fact_quote?.text ?? "");
      return (
        <>
          {m ? (
            <Row k="offsets" ok={c.passed}>
              <span className="mono" data-testid="cc-offsets">
                {m[1]}–{m[2]}
              </span>
            </Row>
          ) : (
            <Row k="result" ok={c.passed}>
              {d}
            </Row>
          )}
          {same && qc ? (
            <blockquote className="cc-excerpt">
              …{qc.before.slice(-70)}
              <mark className="cc-sweep">{qc.match}</mark>
              {qc.after.slice(0, 70)}…
            </blockquote>
          ) : (
            <blockquote className="cc-excerpt">
              <span className={c.passed ? "" : "cc-bad"}>“{quote}”</span>
            </blockquote>
          )}
        </>
      );
    }
    case "G4_QUOTE_LENGTH": {
      const words = Number(/(\d+) words/.exec(d)?.[1] ?? 0);
      const max = Math.max(80, words + 5);
      const pct = (v: number) => `${(v / max) * 100}%`;
      return (
        <>
          <Row k="words" ok={c.passed}>
            <span className="mono">{words}</span> (allowed 8–60)
          </Row>
          <div className="cc-range" role="img" aria-label={`${words} words on a scale from 0 to ${max}; allowed band 8 to 60`}>
            <span className="band" style={{ left: pct(8), width: `calc(${pct(60)} - ${pct(8)})` }} />
            <span className={`mark ${c.passed ? "" : "bad"}`} style={{ left: pct(Math.min(words, max)) }} />
            <span className="lab" style={{ left: pct(8) }}>8</span>
            <span className="lab" style={{ left: pct(60) }}>60</span>
          </div>
        </>
      );
    }
    case "G5_QUOTE_UNEDITED": {
      const tokens: [string, RegExp][] = [
        ["...", /\.\.\./g],
        ["…", /…/g],
        ["[", /\[/g],
        ["]", /\]/g],
      ];
      return (
        <ul className="cc-list">
          {tokens.map(([t, re]) => {
            const n = (quote.match(re) ?? []).length;
            return (
              <li key={t} className={n ? "miss" : ""}>
                <span className="mono">{t}</span> <span className="cc-v">{n} found</span> <span className={`cc-tick ${n ? "n" : "y"}`}>{n ? "✗" : "✓"}</span>
              </li>
            );
          })}
        </ul>
      );
    }
    case "G6_QUOTE_NO_PII": {
      const found = (/patterns found: (.*)$/.exec(d)?.[1] ?? "").split(",").map((s) => s.trim());
      const pats = [
        ["email", "e-mail address, including [at] and (at)"],
        ["phone", "phone: labelled, international, Indian mobile, German landline"],
        ["name", "honorific + name (Mr, Dr, Shri, Herr, Frau …), companies excepted"],
      ];
      return (
        <ul className="cc-list">
          {pats.map(([k, label]) => {
            const hit = found.includes(k);
            return (
              <li key={k} className={hit ? "miss" : ""}>
                <span>{label}</span> <span className={`cc-tick ${hit ? "n" : "y"}`}>{hit ? "✗ found" : "✓ none"}</span>
              </li>
            );
          })}
        </ul>
      );
    }
    case "G7_DATE_IN_WINDOW": {
      const m = /(\d{4}-\d{2}-\d{2}) in \[(\d{4}-\d{2}-\d{2}), (\d{4}-\d{2}-\d{2})\]: (True|False); present in snapshot: (True|False)/.exec(d);
      if (!m) return <p>{d}</p>;
      const [, pub, start, end, inWin, present] = m;
      const t = (s: string) => new Date(`${s}T00:00:00Z`).getTime();
      const pos = Math.max(0, Math.min(1, (t(pub) - t(start)) / (t(end) - t(start))));
      return (
        <>
          <div className="cc-timeline" role="img" aria-label={`Published ${pub}, window ${start} to ${end}`}>
            {Array.from({ length: 13 }, (_, i) => (
              <span key={i} className="tick" style={{ left: `${(i / 12) * 100}%` }} />
            ))}
            <span className={`mark ${inWin === "True" ? "" : "bad"}`} style={{ left: `${pos * 100}%` }} />
            <span className="lab" style={{ left: 0 }}>{start}</span>
            <span className="lab end" style={{ right: 0 }}>{end}</span>
          </div>
          <Row k="published" ok={inWin === "True"}>
            <span className="mono">{pub}</span> in window
          </Row>
          <Row k="in source" ok={present === "True"}>
            written in the snapshot
          </Row>
        </>
      );
    }
    case "G8_FIELD_GROUNDING": {
      const f = r.facts as RecordDetail["record"]["facts"] & { procurement_group?: string | null };
      const missing = new Set((/not grounded: (.*)$/.exec(d)?.[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
      const rows: [string, string, string[]][] = [];
      const add = (name: string, v: unknown, variants?: string[]) => {
        if (v === null || v === undefined || v === "") return;
        rows.push([name, String(v), variants ?? [norm(String(v))]]);
      };
      add("title_original", f.title_original);
      add("title_en", f.title_en?.text);
      add("buyer", f.buyer);
      add("notice_type", f.notice_type);
      add("procurement_method", f.procurement_method);
      add("reference", f.reference);
      add("region", f.location?.region);
      add("project", f.project);
      add("contract_nature", f.contract_nature);
      add("procurement_group", f.procurement_group);
      f.winners.forEach((w, i) => add(`winners[${i}]`, w));
      f.cpv_codes.forEach((c2, i) => add(`cpv_codes[${i}]`, c2));
      if (f.value?.amount !== null && f.value?.amount !== undefined) add("value.amount", f.value.amount, [String(f.value.amount), f.value.amount.toLocaleString("en-US")]);
      add("value.currency", f.value?.currency);
      if (f.publication_date) add("publication_date", f.publication_date, dateVariants(f.publication_date));
      if (f.deadline) add("deadline", f.deadline, dateVariants(f.deadline));
      return (
        <table className="cc-table" data-testid="cc-fields">
          <thead>
            <tr>
              <th>field</th>
              <th>value</th>
              <th>at</th>
              <th aria-label="found" />
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, v, variants]) => {
              const at = snapshot === null ? null : variants.map((x) => snapshot.indexOf(x)).find((i) => i >= 0) ?? -1;
              const okField = !missing.has(name);
              return (
                <tr key={name} data-field={name}>
                  <td className="mono">{name}</td>
                  <td className="v" title={v}>{v}</td>
                  <td className="mono">{at === null ? "…" : at >= 0 ? at : "norm."}</td>
                  <td className={`cc-tick ${okField ? "y" : "n"}`}>{okField ? "✓" : "✗"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      );
    }
    case "G9_EVIDENCE_BINDING": {
      const failed = d.includes("span ") && !c.passed ? d : "";
      return (
        <ul className="cc-list spans">
          {r.facts.evidence_spans.map((s) => {
            const term = s.supports.split(":").pop() ?? "";
            const i = s.text.toLowerCase().indexOf(term.toLowerCase());
            const bad = failed.includes(`span ${s.id}:`);
            return (
              <li key={s.id} className={bad ? "miss" : ""} data-span={s.id}>
                <div className="cc-row">
                  <span className="cc-k">span {s.id}</span>
                  <span className="cc-v">
                    keyword <b>{term}</b> · <span className="mono">{s.char_start}–{s.char_end}</span>
                  </span>
                  <span className={`cc-tick ${bad ? "n" : "y"}`}>{bad ? "✗" : "✓"}</span>
                </div>
                <div className="cc-span-text">
                  {i >= 0 ? (
                    <>
                      {s.text.slice(Math.max(0, i - 50), i)}
                      <mark>{s.text.slice(i, i + term.length)}</mark>
                      {s.text.slice(i + term.length, i + term.length + 50)}
                    </>
                  ) : (
                    s.text.slice(0, 100)
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      );
    }
    case "G10_URL_REACHABLE": {
      const u = r.source.url_check as RecordDetail["record"]["source"]["url_check"] & { method?: string };
      return (
        <>
          <Row k="url">
            <span className="mono cc-url">{r.source.url}</span>
          </Row>
          <Row k="status" ok={c.passed}>
            <span className="mono">{u.status ?? "-"}</span> {u.content_confirmed ? "· content confirmed" : ""}
          </Row>
          <Row k="checked">
            <span className="mono">{dateTime(u.checked_at)}</span>
          </Row>
          {u.method && <Row k="method">{u.method}</Row>}
          {u.note && <p className="cc-note">{u.note}</p>}
        </>
      );
    }
    default:
      return <p>{d}</p>;
  }
}

/** State for one set of cells: which card is open and the cell elements to anchor to. */
export function useCheckCards() {
  const [open, setOpen] = useState<string | null>(null);
  const anchors = useRef<Record<string, HTMLElement | null>>({});
  const cellProps = (code: string) => ({
    ref: (el: HTMLElement | null) => {
      anchors.current[code] = el;
    },
    "aria-haspopup": "dialog" as const,
    "aria-expanded": open === code,
    "data-card-cell": code,
    onClick: () => setOpen((o) => (o === code ? null : code)),
  });
  return { open, setOpen, anchors, cellProps };
}

export function CheckCardPopover({ checks, detail, quote, state, container, className = "" }: { checks: GateCheck[]; detail: RecordDetail; quote: string; state: ReturnType<typeof useCheckCards>; container?: HTMLElement | null; className?: string }) {
  const { open, setOpen, anchors } = state;
  const ok = useMotionOK();
  const [dir, setDir] = useState(0);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const last = useRef<string | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const idx = checks.findIndex((c) => c.code === open);
  const c = idx >= 0 ? checks[idx] : null;
  if (open) last.current = open;

  useEffect(() => {
    if (open !== "G8_FIELD_GROUNDING" || snapshot !== null) return;
    fetch(`/api/records/${encodeURIComponent(detail.record.id)}/snapshot?normalized=true`)
      .then((res) => (res.ok ? res.text() : ""))
      .then(setSnapshot)
      .catch(() => setSnapshot(""));
  }, [open, snapshot, detail.record.id]);

  const anchorRef = useMemo(() => ({ current: (open && anchors.current[open]) || null }), [open, anchors]);

  const step = (delta: number) => {
    if (idx < 0) return;
    setDir(delta);
    setOpen(checks[(idx + delta + checks.length) % checks.length].code);
  };
  const refocus = useRef(false);
  const close = () => setOpen(null);
  useEffect(() => {
    if (open || !refocus.current) return;
    refocus.current = false;
    const code = last.current;
    if (code) anchors.current[code]?.focus();
  }, [open, anchors]);
  const state_ = !c ? "" : c.skipped ? "skip" : c.passed ? "pass" : "fail";

  return (
    <Popover.Root open={!!c} onOpenChange={(o) => !o && close()}>
      {anchorRef.current && <Popover.Anchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />}
      <Popover.Portal container={container ?? undefined}>
        {c && (
          <Popover.Content
            ref={content}
            className={`ccard ${ok ? "anim" : ""} ${className}`}
            side="bottom"
            align="center"
            sideOffset={12}
            collisionPadding={12}
            tabIndex={-1}
            aria-labelledby="ccard-title"
            data-testid="check-card"
            data-code={c.code}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              content.current?.focus();
            }}
            onCloseAutoFocus={(e) => e.preventDefault()}
            onEscapeKeyDown={() => {
              refocus.current = true;
            }}
            onInteractOutside={(e) => {
              const cell = open ? anchors.current[open] : null;
              if (cell && e.target instanceof Node && cell.contains(e.target)) e.preventDefault();
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                step(1);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                step(-1);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                refocus.current = true;
                close();
              }
            }}
          >
            <Popover.Arrow asChild>
              <span className="ccard-line" aria-hidden="true" />
            </Popover.Arrow>
            <motion.div key={c.code} initial={ok && dir ? { x: dir * 28, opacity: 0 } : false} animate={{ x: 0, opacity: 1 }} transition={{ duration: ok ? 0.18 : 0 }}>
              <header className="cc-head">
                <span className="cc-code mono">{short(c.code)}</span>
                <span className="cc-name" id="ccard-title">
                  {CHECK_LABEL[c.code] ?? c.code}
                </span>
                <span className={`cc-stamp ${state_}`} data-testid="cc-stamp">
                  {state_ === "pass" ? "PASS" : state_ === "fail" ? "FAIL" : "SKIP"}
                </span>
              </header>
              <div className="cc-reason mono">reason code {c.code}</div>
              <section>
                <h4>What it asks</h4>
                <p>{ASK[c.code] ?? c.code}</p>
              </section>
              <section className="cc-compared" data-testid="cc-compared">
                <h4>What was compared</h4>
                <Compared c={c} detail={detail} quote={quote} snapshot={snapshot} />
                {c.warning && <p className="cc-warn">{c.warning}</p>}
              </section>
              <section>
                <h4>Why this check exists</h4>
                <p>{EXISTS[c.code] ?? ""}</p>
              </section>
            </motion.div>
            <footer className="cc-foot">
              <button type="button" className="cc-nav" onClick={() => step(-1)} aria-label="Previous check">
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <span className="mono">
                {idx + 1}/{checks.length}
              </span>
              <button type="button" className="cc-nav" onClick={() => step(1)} aria-label="Next check">
                <ChevronRight size={14} aria-hidden="true" />
              </button>
              <span className="cc-hint">
                <kbd>←</kbd> <kbd>→</kbd> step · <kbd>Esc</kbd> close
              </span>
              <Popover.Close className="cc-nav" aria-label="Close check card" onClick={() => (refocus.current = true)}>
                <X size={14} aria-hidden="true" />
              </Popover.Close>
            </footer>
          </Popover.Content>
        )}
      </Popover.Portal>
    </Popover.Root>
  );
}
