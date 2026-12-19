import { Award, Check, Columns2, FileText, Hammer, Radar as RadarIcon, Ruler, SearchX, Table2, TimerOff, X } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, download } from "../api";
import Scope, { ScopeLegend } from "../components/Scope";
import { PageHead } from "../components/Shell";
import { EmptyState, ErrorState, Highlight, SkeletonRows } from "../components/ui";
import { DEFAULTS, activeFilterCount, applyFilters, exportQuery, facetCount, readFilters, writeFilters, type FilterState } from "../filters";
import { STAGE_LABEL, STAGE_SHORT, dateCompact, dateShort, eur, score } from "../format";
import { useMotionOK } from "../hooks/motion";
import { useApp, useDebounced, useTitle } from "../state";
import type { Status, Summary } from "../types";
import RecordDrawer from "./RecordDrawer";

const PAGE_SIZE = 100;
const STATUS_CYCLE: Status[] = ["new", "reviewed", "discarded"];

const STAGE_ICON: Record<string, typeof Award> = {
  award: Award,
  direct_open: Hammer,
  tender_open: FileText,
  tender_expired: TimerOff,
  planning: Ruler,
};

interface Column {
  key: keyof Summary | "party";
  label: string;
  sortKey?: keyof Summary;
  num?: boolean;
  title?: string;
}

const COLUMNS: Column[] = [
  { key: "opportunity", label: "Opportunity", sortKey: "opportunity", num: true, title: "O, 0-100: is this worth chasing now? Weighted product of relevance, size fit, timing and actionability. Model output." },
  { key: "relevance", label: "Relevance", sortKey: "relevance", num: true, title: "R, 0-100: does this project need formwork? Noisy-OR of category, keyword and capped AI witnesses. Model output." },
  { key: "confidence", label: "Confidence", sortKey: "confidence", title: "C, 0-1: coverage of inputs times agreement between the relevance witnesses" },
  { key: "title_original", label: "Title", sortKey: "title_original" },
  { key: "market", label: "Mkt", sortKey: "market", title: "Market: DE (TED) or IN (World Bank)" },
  { key: "segment", label: "Segment", sortKey: "segment" },
  { key: "stage", label: "Stage", sortKey: "stage" },
  { key: "party", label: "Buyer → Winner", sortKey: "buyer" },
  { key: "value_eur", label: "Value", sortKey: "value_eur", num: true, title: "Contract value converted to EUR with ECB reference rates" },
  { key: "publication_date", label: "Published", sortKey: "publication_date" },
  { key: "status", label: "Status", sortKey: "status" },
];

const CHIP_LABEL: Partial<Record<keyof FilterState, string>> = {
  market: "Market",
  segment: "Segment",
  stage: "Stage",
  status: "Status",
  demand_type: "Demand",
  confidence: "Confidence",
  min_r: "R ≥",
  min_o: "O ≥",
  q: "Search",
};

function MiniBar({ value, kind }: { value: number | null; kind: "o" | "r" }) {
  return (
    <span className={`minibar ${kind}`} aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} className="grow-in" />
    </span>
  );
}

function ConfPill({ band, value }: { band: string | null; value: number | null }) {
  if (!band) return <>-</>;
  return (
    <span className={`conf-pill ${band}`} title={`${band} confidence (C ${score(value, 2)})`}>
      <span className="segs" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="v">{score(value, 2)}</span>
      <span className="sr-only">{band}</span>
    </span>
  );
}

export default function RadarPage() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const ok = useMotionOK();
  const { meta, reviewer, toast, openReviewerDialog } = useApp();
  const filters = useMemo(() => readFilters(sp), [sp]);
  useTitle(id ? "Record" : "Radar");

  const [rows, setRows] = useState<Summary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [qDraft, setQDraft] = useState(filters.q);
  const [peek, setPeek] = useState<string | null>(null);
  const [linked, setLinked] = useState<number | null>(null);
  const peekTimer = useRef(0);
  const debouncedQ = useDebounced(qDraft, 150);
  const searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLTableSectionElement>(null);
  const firstPaint = useRef(true);

  const update = useCallback(
    (patch: Partial<FilterState>, opts?: { replace?: boolean }) => {
      const next = { ...readFilters(new URLSearchParams(window.location.search)), ...patch };
      if (!("page" in patch)) next.page = 1;
      setSp(writeFilters(next), { replace: opts?.replace });
    },
    [setSp],
  );

  useEffect(() => setQDraft(filters.q), [filters.q]);
  useEffect(() => {
    if (debouncedQ !== filters.q) update({ q: debouncedQ }, { replace: true });
  }, [debouncedQ]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(() => {
    setError(null);
    setRows(null);
    const scope = filters.scope;
    api<{ items: Summary[] }>(`/api/records?scope=${scope}&sort=opportunity&dir=desc`)
      .then((d) => {
        setRows(d.items);
        setLoadedScope(scope);
      })
      .catch((e: Error) => setError(e.message));
  }, [filters.scope]);
  useEffect(() => {
    if (loadedScope !== filters.scope) load();
  }, [filters.scope, loadedScope, load]);
  useEffect(() => {
    if (rows) {
      const t = window.setTimeout(() => (firstPaint.current = false), 700);
      return () => window.clearTimeout(t);
    }
  }, [rows]);

  const view = useMemo(() => (rows ? applyFilters(rows, filters) : []), [rows, filters]);
  const pages = Math.max(1, Math.ceil(view.length / PAGE_SIZE));
  const page = Math.min(filters.page, pages);
  const pageRows = filters.scope === "all" ? view.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : view;
  const count = (key: keyof FilterState, value: string) => (rows ? facetCount(rows, filters, key, value) : 0);

  const openRecord = useCallback(
    (rid: string) => navigate({ pathname: `/records/${rid}`, search: location.search }, { state: { fromList: true } }),
    [navigate, location.search],
  );

  const setStatus = useCallback(
    async (row: Summary, status: Status, note?: string) => {
      if (!reviewer) {
        openReviewerDialog();
        return;
      }
      const previous = row.status;
      setRows((rs) => rs?.map((r) => (r.id === row.id ? { ...r, status } : r)) ?? rs);
      try {
        await api(`/api/records/${row.id}/status`, { method: "PATCH", body: JSON.stringify({ status, reviewer, note }) });
        setSaved(row.id);
        window.setTimeout(() => setSaved((s) => (s === row.id ? null : s)), 1400);
        if (note !== "undo") {
          toast({ message: `${row.id} marked ${status}`, actionLabel: "Undo", onAction: () => void setStatus({ ...row, status }, previous, "undo") });
        } else {
          toast({ message: `${row.id} restored to ${status}` }, 3000);
        }
      } catch (e) {
        setRows((rs) => rs?.map((r) => (r.id === row.id ? { ...r, status: previous } : r)) ?? rs);
        toast({ message: `Status not saved: ${(e as Error).message}`, tone: "error" }, 7000);
      }
    },
    [reviewer, openReviewerDialog, toast],
  );

  const doExport = useCallback(
    async (format: "csv" | "json") => {
      setExporting(format);
      try {
        const { filename, count: n } = await download(exportQuery(filters, format));
        toast({ message: `Exported ${n ?? view.length} records to ${filename}` });
      } catch (e) {
        toast({ message: `Export failed: ${(e as Error).message}`, tone: "error" }, 7000);
      } finally {
        setExporting(null);
      }
    },
    [filters, toast, view.length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName);
      if (e.key === "/" && !typing && !id) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id]);

  const focusRow = (index: number) => tableRef.current?.querySelectorAll<HTMLTableRowElement>("tr[data-row]")[index]?.focus();

  const onRowKey = (e: React.KeyboardEvent<HTMLTableRowElement>, index: number, row: Summary) => {
    if ((e.target as HTMLElement).tagName === "SELECT" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Enter") {
      e.preventDefault();
      openRecord(row.id);
    } else if (e.key === "ArrowDown" || e.key === "j") {
      e.preventDefault();
      focusRow(index + 1);
    } else if (e.key === "ArrowUp" || e.key === "k") {
      e.preventDefault();
      focusRow(index - 1);
    } else if (e.key === "s" && filters.scope !== "all") {
      e.preventDefault();
      const next = STATUS_CYCLE[(STATUS_CYCLE.indexOf(row.status) + 1) % STATUS_CYCLE.length];
      void setStatus(row, next);
    }
  };

  const startPeek = (rid: string) => {
    window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => setPeek(rid), 160);
  };
  const stopPeek = (rid: string) => {
    window.clearTimeout(peekTimer.current);
    setPeek((p) => (p === rid ? null : p));
  };

  const sortBy = (key: keyof Summary) => {
    const dir = filters.sort === key ? (filters.dir === "desc" ? "asc" : "desc") : key === "title_original" || key === "market" ? "asc" : "desc";
    update({ sort: key, dir });
  };

  const clearAll = () => setSp(writeFilters({ ...DEFAULTS, scope: filters.scope, sort: filters.sort, dir: filters.dir, view: filters.view }));
  const active = activeFilterCount(filters);
  const segments = meta?.segments ?? [];
  const stages = meta?.stages ?? [];
  const ids = view.map((r) => r.id);
  const columns = filters.scope === "all" ? COLUMNS.filter((c) => c.key !== "status") : COLUMNS;
  const chips = (Object.keys(CHIP_LABEL) as (keyof FilterState)[]).filter((k) => filters[k]);
  const scopeSegments = useMemo(() => Array.from(new Set((rows ?? []).filter((r) => r.deliverable).map((r) => r.segment ?? "Unclassified"))).sort(), [rows]);
  const dimmed = useMemo(() => {
    if (filters.view !== "scope" || !rows) return new Set<string>();
    const visible = new Set(view.map((r) => r.id));
    return new Set(rows.filter((r) => !visible.has(r.id)).map((r) => r.id));
  }, [rows, view, filters.view]);
  const total = rows?.length ?? 0;
  const stagger = ok && firstPaint.current;

  return (
    <div className="page">
      <PageHead title="Radar" kicker={meta ? `${meta.records} verified records · as of ${dateShort(meta.as_of)} · last ${meta.window_days} days` : "loading"}>
        Scores are model output (dashed); titles, buyers, values and dates are source facts verified by the gate.
      </PageHead>

      <div className="radar-toolbar">
        <div className="segmented view-switch" role="group" aria-label="View">
          {(
            [
              ["table", "Table", Table2],
              ["scope", "Scope", RadarIcon],
              ["compare", "Compare", Columns2],
            ] as const
          ).map(([v, label, Icon]) => (
            <button key={v} type="button" aria-pressed={filters.view === v} onClick={() => update({ view: v }, { replace: true })}>
              <Icon size={14} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        <span className="help">
          <kbd>/</kbd> search · <kbd>j</kbd> <kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>s</kbd> cycle status
        </span>
      </div>

      <section className="filters" aria-label="Filters">
        <label className="field">
          <span>Search (press /)</span>
          <input ref={searchRef} className="input search" type="search" value={qDraft} onChange={(e) => setQDraft(e.target.value)} aria-label="Search titles, buyers, winners and quotes" placeholder="Title, buyer, winner, quote" />
        </label>
        <div className="field">
          <span>Market</span>
          <div className="segmented" role="group" aria-label="Market">
            {[
              ["", "All"],
              ["DE", "DE"],
              ["IN", "IN"],
            ].map(([v, label]) => (
              <button key={label} type="button" aria-pressed={filters.market === v} onClick={() => update({ market: v })}>
                {label}
                <span className="count">{rows ? count("market", v) : ""}</span>
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>Segment</span>
          <select className="select" value={filters.segment} onChange={(e) => update({ segment: e.target.value })} aria-label="Segment">
            <option value="">All segments</option>
            {segments.map((s) => (
              <option key={s} value={s}>
                {s} · {count("segment", s)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Stage</span>
          <select className="select" value={filters.stage} onChange={(e) => update({ stage: e.target.value })} aria-label="Stage">
            <option value="">All stages</option>
            {stages.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s] ?? s} · {count("stage", s)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Status</span>
          <select className="select" value={filters.status} onChange={(e) => update({ status: e.target.value })} aria-label="Status filter">
            <option value="">Any status</option>
            {STATUS_CYCLE.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)} · {count("status", s)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Demand</span>
          <select className="select" value={filters.demand_type} onChange={(e) => update({ demand_type: e.target.value })} aria-label="Demand type">
            <option value="">Direct and indirect</option>
            <option value="direct">Direct · {count("demand_type", "direct")}</option>
            <option value="indirect">Indirect · {count("demand_type", "indirect")}</option>
          </select>
        </label>
        <label className="field">
          <span>Confidence</span>
          <select className="select" value={filters.confidence} onChange={(e) => update({ confidence: e.target.value })} aria-label="Confidence band">
            <option value="">Any confidence</option>
            {["high", "medium", "low"].map((b) => (
              <option key={b} value={b}>
                {b[0].toUpperCase() + b.slice(1)} · {count("confidence", b)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>
            Min <abbr title="Relevance, 0-100">R</abbr>
          </span>
          <input className="input minmax num" type="number" min={0} max={100} value={filters.min_r} onChange={(e) => update({ min_r: e.target.value }, { replace: true })} aria-label="Minimum relevance" />
        </label>
        <label className="field">
          <span>
            Min <abbr title="Opportunity, 0-100">O</abbr>
          </span>
          <input className="input minmax num" type="number" min={0} max={100} value={filters.min_o} onChange={(e) => update({ min_o: e.target.value }, { replace: true })} aria-label="Minimum opportunity" />
        </label>
        <div className="filters-actions">
          <label className="toggle">
            <input type="checkbox" checked={filters.scope === "all"} onChange={(e) => update({ scope: e.target.checked ? "all" : "deliverable" })} aria-label="Show all candidates" />
            Show all candidates
          </label>
          <button type="button" className="btn" onClick={() => void doExport("csv")} disabled={!rows || exporting !== null || view.length === 0}>
            {exporting === "csv" ? "Exporting…" : "Export CSV"}
          </button>
          <button type="button" className="btn" onClick={() => void doExport("json")} disabled={!rows || exporting !== null || view.length === 0}>
            {exporting === "json" ? "Exporting…" : "Export JSON"}
          </button>
        </div>
      </section>

      <div className="resultbar">
        <span data-testid="result-count">
          Showing{" "}
          <motion.strong key={rows ? view.length : -1} initial={ok ? { opacity: 0, y: -6 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            {rows ? view.length : "…"}
          </motion.strong>{" "}
          of {rows ? total : "…"} {filters.scope === "all" ? "candidates (rejected and low-scoring notices included)" : "deliverable records"}
        </span>
        <div className="active-chips">
          <AnimatePresence initial={false}>
            {chips.map((k) => (
              <motion.button
                key={k}
                type="button"
                className="fchip"
                onClick={() => update({ [k]: "" } as Partial<FilterState>)}
                initial={ok ? { opacity: 0, scale: 0.85 } : false}
                animate={{ opacity: 1, scale: 1 }}
                exit={ok ? { opacity: 0, scale: 0.85 } : { opacity: 0 }}
                transition={{ duration: 0.15 }}
              >
                <span className="sr-only">Remove filter </span>
                {CHIP_LABEL[k]} {k === "stage" ? STAGE_SHORT[String(filters[k])] ?? filters[k] : String(filters[k])}
                <X size={12} aria-hidden="true" />
              </motion.button>
            ))}
          </AnimatePresence>
        </div>
        {active > 0 && (
          <button type="button" className="linklike" onClick={clearAll}>
            Clear all filters ({active})
          </button>
        )}
        <span style={{ marginLeft: "auto" }} className="mono">
          sorted by {COLUMNS.find((c) => c.sortKey === filters.sort)?.label.toLowerCase() ?? filters.sort} {filters.dir === "desc" ? "↓" : "↑"}
        </span>
      </div>

      {filters.view === "table" || filters.scope === "all" ? (
        <div className="table-wrap" data-tour="radar-table">
          {filters.view !== "table" && filters.scope === "all" && <div className="banner info" style={{ margin: 12 }}>Scope and Compare show the 50 deliverable records. Untick "Show all candidates" to use them.</div>}
          {error ? (
            <ErrorState message={error} onRetry={load} />
          ) : (
            <table className="grid" aria-label="Opportunity records">
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c.label} className={`${c.num ? "num" : ""} ${filters.sort === c.sortKey ? "sorted" : ""}`} aria-sort={filters.sort === c.sortKey ? (filters.dir === "desc" ? "descending" : "ascending") : "none"}>
                      {c.sortKey ? (
                        <button type="button" onClick={() => sortBy(c.sortKey!)} title={c.title}>
                          {c.label}
                          <span aria-hidden="true">{filters.sort === c.sortKey ? (filters.dir === "desc" ? "↓" : "↑") : ""}</span>
                        </button>
                      ) : (
                        c.label
                      )}
                    </th>
                  ))}
                  {filters.scope === "all" && <th>Gate / selection</th>}
                </tr>
              </thead>
              {!rows ? (
                <SkeletonRows cols={columns.length} />
              ) : pageRows.length === 0 ? (
                <tbody>
                  <tr>
                    <td colSpan={columns.length + 1}>
                      <EmptyState
                        icon={<SearchX size={28} aria-hidden="true" />}
                        title="No records match these filters."
                        body="Try a lower minimum score, another segment or a shorter search."
                        action={
                          <button type="button" className="btn primary" onClick={clearAll}>
                            Clear filters
                          </button>
                        }
                      />
                    </td>
                  </tr>
                </tbody>
              ) : (
                <LayoutGroup>
                  <tbody ref={tableRef}>
                    {pageRows.map((r, i) => {
                      const StageIcon = r.stage ? STAGE_ICON[r.stage] ?? FileText : null;
                      return (
                        <motion.tr
                          key={r.id}
                          layout={ok ? "position" : false}
                          transition={{ layout: { type: "spring", stiffness: 520, damping: 44, mass: 0.8 }, opacity: { duration: 0.2, delay: stagger ? Math.min(0.4, i * 0.022) : 0 }, y: { duration: 0.25, delay: stagger ? Math.min(0.4, i * 0.022) : 0 } }}
                          initial={stagger ? { opacity: 0, y: 6 } : false}
                          animate={{ opacity: 1, y: 0 }}
                          data-row={r.id}
                          tabIndex={0}
                          className={`${r.id === id ? "selected" : ""} ${peek === r.id ? "peek" : ""}`}
                          onClick={() => openRecord(r.id)}
                          onKeyDown={(e) => onRowKey(e, i, r)}
                          onMouseEnter={() => startPeek(r.id)}
                          onMouseLeave={() => stopPeek(r.id)}
                          onFocus={() => startPeek(r.id)}
                          onBlur={() => stopPeek(r.id)}
                        >
                          <td className="num">
                            <span className="scorecell">
                              <MiniBar value={r.opportunity} kind="o" />
                              <span className="v">{score(r.opportunity)}</span>
                            </span>
                          </td>
                          <td className="num">
                            <span className="scorecell">
                              <MiniBar value={r.relevance} kind="r" />
                              <span className="v">{score(r.relevance)}</span>
                            </span>
                          </td>
                          <td>
                            <ConfPill band={r.confidence_band} value={r.confidence} />
                          </td>
                          <td>
                            <div className="cell-title">
                              <div className="t1" title={r.title_original}>
                                <Highlight text={r.title_original} needle={filters.q} />
                              </div>
                              {r.title_en && (
                                <div className="t2" title={r.title_en}>
                                  <Highlight text={r.title_en} needle={filters.q} />
                                </div>
                              )}
                              {r.quote && <div className="t3">{r.quote}</div>}
                            </div>
                          </td>
                          <td>
                            <span className={`mk ${r.market}`}>{r.market}</span>
                          </td>
                          <td className="ellipsis" title={r.segment ?? ""}>
                            {r.segment ?? "-"}
                          </td>
                          <td className="ellipsis" title={r.stage ? STAGE_LABEL[r.stage] : ""}>
                            {r.stage && StageIcon ? (
                              <span className="stage-cell">
                                <StageIcon size={14} aria-hidden="true" />
                                {STAGE_SHORT[r.stage] ?? r.stage}
                              </span>
                            ) : (
                              "-"
                            )}
                          </td>
                          <td>
                            <div className="cell-party" title={`${r.buyer ?? "Buyer not published"} → ${r.winners.join(", ") || "no winner yet"}`}>
                              {r.buyer ?? <span className="muted">buyer not published</span>}
                              {r.winners.length > 0 && <> → {r.winners[0]}</>}
                            </div>
                          </td>
                          <td className="num mono">{eur(r.value_eur)}</td>
                          <td className="num mono" title={dateShort(r.publication_date)}>
                            {dateCompact(r.publication_date)}
                          </td>
                          {filters.scope !== "all" && (
                            <td onClick={(e) => e.stopPropagation()}>
                              <span className="status-wrap">
                                <select className={`status-select ${r.status}`} value={r.status} onChange={(e) => void setStatus(r, e.target.value as Status)} aria-label={`Status of ${r.id}`}>
                                  <option value="new">New</option>
                                  <option value="reviewed">Reviewed</option>
                                  <option value="discarded">Discarded</option>
                                </select>
                                <AnimatePresence>
                                  {saved === r.id && (
                                    <motion.span className="saved-tick" initial={ok ? { scale: 0, opacity: 0 } : false} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 600, damping: 20 }} aria-hidden="true">
                                      <Check size={14} />
                                    </motion.span>
                                  )}
                                </AnimatePresence>
                              </span>
                            </td>
                          )}
                          {filters.scope === "all" && (
                            <td style={{ whiteSpace: "nowrap" }}>
                              {r.deliverable ? (
                                <span className="chip verified">Selected</span>
                              ) : !r.gate_passed ? (
                                <span className="chip rejected" title={r.selection_reason ?? ""}>
                                  Rejected {r.gate_failed.map((c) => c.split("_")[0]).join(", ")}
                                </span>
                              ) : (
                                <span className="chip" title={r.selection_reason ?? ""}>
                                  {(r.selection_code ?? "").replace(/_/g, " ").toLowerCase()}
                                </span>
                              )}
                            </td>
                          )}
                        </motion.tr>
                      );
                    })}
                  </tbody>
                </LayoutGroup>
              )}
            </table>
          )}
          {filters.scope === "all" && rows && pages > 1 && (
            <div className="pager">
              <span>
                Page {page} of {pages}
              </span>
              <button type="button" className="btn small" disabled={page <= 1} onClick={() => update({ page: page - 1 })}>
                Previous page
              </button>
              <button type="button" className="btn small" disabled={page >= pages} onClick={() => update({ page: page + 1 })}>
                Next page
              </button>
            </div>
          )}
        </div>
      ) : filters.view === "scope" ? (
        <div className="scope-panel table-wrap-dark" data-testid="scope-view">
          {rows ? (
            <>
              <Scope rows={rows} segments={scopeSegments} dimmed={dimmed} onOpen={openRecord} label="Radar scope of the filtered records" />
              <ScopeLegend />
            </>
          ) : (
            <div className="scope-skeleton" aria-busy="true" />
          )}
        </div>
      ) : (
        <div className="compare" data-testid="compare-view">
          {(["DE", "IN"] as const).map((m) => {
            const list = view.filter((r) => r.market === m);
            return (
              <section key={m} className="compare-col" aria-label={`${m} ranked`}>
                <h2>
                  <span className={`mk ${m}`}>{m}</span> {m === "DE" ? "Germany · TED" : "India · World Bank"}
                  <span className="mono muted" style={{ marginLeft: "auto", fontWeight: 400 }}>
                    {list.length} shown
                  </span>
                </h2>
                {list.length === 0 ? (
                  <EmptyState title="No records in this market match." />
                ) : (
                  <ol>
                    {list.map((r, i) => (
                      <motion.li
                        key={r.id}
                        layout={ok ? "position" : false}
                        className={linked === i ? "linked" : ""}
                        onMouseEnter={() => setLinked(i)}
                        onMouseLeave={() => setLinked(null)}
                        onClick={() => openRecord(r.id)}
                        tabIndex={0}
                        onFocus={() => setLinked(i)}
                        onBlur={() => setLinked(null)}
                        onKeyDown={(e) => e.key === "Enter" && openRecord(r.id)}
                      >
                        <span className="rk">{i + 1}</span>
                        <span className="tt" title={r.title_original}>
                          {r.title_original}
                        </span>
                        <span className="scorecell">
                          <MiniBar value={r.opportunity} kind="o" />
                          <span className="v">{score(r.opportunity)}</span>
                        </span>
                      </motion.li>
                    ))}
                  </ol>
                )}
              </section>
            );
          })}
        </div>
      )}
      <p className="radar-help">
        <span>Indirect demand dominates: German and World Bank buyers procure formwork inside shell and concrete works, so the winning contractor is the customer.</span>
        <span>Hover a row to preview its verified fact quote. Hover a rank in Compare to link the same rank in the other market.</span>
      </p>

      {id && (
        <RecordDrawer
          id={id}
          ids={ids}
          onStatusChanged={(rid, status) => setRows((rs) => rs?.map((r) => (r.id === rid ? { ...r, status } : r)) ?? rs)}
        />
      )}
    </div>
  );
}
