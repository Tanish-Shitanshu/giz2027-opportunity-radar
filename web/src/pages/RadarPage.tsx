import * as RDialog from "@radix-ui/react-dialog";
import { Award, Check, ChevronRight, Columns2, Download, FileText, Hammer, Keyboard, Minus, PanelLeftClose, PanelLeftOpen, Radar as RadarIcon, Ruler, Search, Table2, TimerOff, X } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, download } from "../api";
import Beeswarm from "../components/Beeswarm";
import { FormworkPanel, SegmentGlyph } from "../components/LineArt";
import Scope, { ScopeLegend } from "../components/Scope";
import { Abbr, Button, Segmented, Select, SheetHead, Switch, Tip, Trunc } from "../components/kit";
import { EmptyState, ErrorState, Highlight, SkeletonRows } from "../components/ui";
import { DEFAULTS, activeFilterCount, applyFilters, exportQuery, facetCount, matcher, readFilters, writeFilters, type FilterState } from "../filters";
import { STAGE_LABEL, STAGE_SHORT, dateCompact, dateShort, eur, score } from "../format";
import { useElementWidth, useMotionOK } from "../hooks/motion";
import { useApp, useDebounced, useTitle } from "../state";
import type { RecordDetail, Status, Summary } from "../types";
import RecordDrawer from "./RecordDrawer";

const PAGE_SIZE = 100;
const STATUS_CYCLE: Status[] = ["new", "reviewed", "discarded"];
const STAGE_ICON: Record<string, typeof Award> = { award: Award, direct_open: Hammer, tender_open: FileText, tender_expired: TimerOff, planning: Ruler };

interface Column {
  key: keyof Summary | "party";
  label: string;
  sortKey?: keyof Summary;
  num?: boolean;
}

const COLUMNS: Column[] = [
  { key: "opportunity", label: "Opportunity", sortKey: "opportunity", num: true },
  { key: "relevance", label: "Relevance", sortKey: "relevance", num: true },
  { key: "confidence", label: "Confidence", sortKey: "confidence" },
  { key: "title_original", label: "Title", sortKey: "title_original" },
  { key: "market", label: "Mkt", sortKey: "market" },
  { key: "segment", label: "Segment", sortKey: "segment" },
  { key: "stage", label: "Stage", sortKey: "stage" },
  { key: "party", label: "Buyer → Winner", sortKey: "buyer" },
  { key: "value_eur", label: "Value", sortKey: "value_eur", num: true },
  { key: "publication_date", label: "Published", sortKey: "publication_date" },
  { key: "status", label: "Status", sortKey: "status" },
];

const CHIP_LABEL: Partial<Record<keyof FilterState, string>> = { market: "Market", segment: "Segment", stage: "Stage", status: "Status", demand_type: "Demand", confidence: "Confidence", min_r: "R ≥", min_o: "O ≥", q: "Search" };

const VIEWS: { name: string; patch: Partial<FilterState> }[] = [
  { name: "Germany awards", patch: { market: "DE", stage: "award" } },
  { name: "India open tenders", patch: { market: "IN", stage: "tender_open" } },
  { name: "High confidence", patch: { confidence: "high" } },
];

function ScoreCell({ value, kind }: { value: number | null; kind: "o" | "r" }) {
  return (
    <span className="scorecell">
      <span className={`minibar ${kind}`} aria-hidden="true">
        <i style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} className="grow-in" />
      </span>
      <span className="v">{score(value)}</span>
    </span>
  );
}

function ConfPill({ band, value }: { band: string | null; value: number | null }) {
  if (!band) return <>-</>;
  return (
    <span className={`conf-pill ${band}`}>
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

function Stepper({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const n = value === "" ? null : Number(value);
  const step = (d: number) => onChange(String(Math.max(0, Math.min(100, (n ?? 0) + d))));
  return (
    <span className="stepper">
      <button type="button" onClick={() => step(-5)} aria-label={`Lower by 5 (${label.endsWith("relevance") ? "R" : "O"})`} tabIndex={-1}>
        <Minus size={11} aria-hidden="true" />
      </button>
      <input type="number" min={0} max={100} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder="–" />
      <button type="button" onClick={() => step(5)} aria-label={`Raise by 5 (${label.endsWith("relevance") ? "R" : "O"})`} tabIndex={-1}>
        +
      </button>
    </span>
  );
}

function Evidence({ row }: { row: Summary }) {
  const [d, setD] = useState<RecordDetail | null>(null);
  useEffect(() => {
    api<RecordDetail>(`/api/records/${encodeURIComponent(row.id)}`).then(setD).catch(() => setD(null));
  }, [row.id]);
  const b = d?.record.assessment?.breakdown;
  return (
    <div className="evidence" data-testid="row-evidence">
      <div className="ev-quote">
        <div className="label-xs">Fact quote · verified (G3)</div>
        <blockquote>{row.quote || "No quote."}</blockquote>
      </div>
      <div className="ev-witness">
        <div className="label-xs">Relevance witnesses · model</div>
        {b ? (
          (["category", "keyword", "semantic"] as const).map((k) => (
            <div key={k} className={`ev-bar ${k === "semantic" ? "model" : "fact"}`}>
              <span>{k === "semantic" ? "semantic (AI)" : k}</span>
              <span className="track">
                <i style={{ width: `${b.witnesses[k] * 100}%` }} />
              </span>
              <span className="num mono">{b.witnesses[k].toFixed(2)}</span>
            </div>
          ))
        ) : (
          <>
            <div className="skeleton" style={{ width: "90%", marginTop: 8 }} />
            <div className="skeleton" style={{ width: "80%", marginTop: 8 }} />
            <div className="skeleton" style={{ width: "70%", marginTop: 8 }} />
          </>
        )}
      </div>
    </div>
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
  const [deliverable, setDeliverable] = useState<Summary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [qDraft, setQDraft] = useState(filters.q);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [linked, setLinked] = useState<number | null>(null);
  const [spot, setSpot] = useState<{ y: number; h: number } | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const pageW = useElementWidth(pageRef, 1400);
  const [railOpen, setRailOpen] = useState(true);
  const rail = pageW >= 1700 && railOpen;
  const debouncedQ = useDebounced(qDraft, 150);
  const searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLTableSectionElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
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
        if (scope === "deliverable") setDeliverable(d.items);
      })
      .catch((e: Error) => setError(e.message));
  }, [filters.scope]);
  useEffect(() => {
    if (loadedScope !== filters.scope) load();
  }, [filters.scope, loadedScope, load]);
  useEffect(() => {
    if (filters.scope === "all" && !deliverable) api<{ items: Summary[] }>("/api/records").then((d) => setDeliverable(d.items)).catch(() => undefined);
  }, [filters.scope, deliverable]);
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
  const count = (key: keyof FilterState, value: string) => (rows ? facetCount(rows, filters, key, value) : undefined);
  const hiddenPulse = useMemo(() => {
    if (!deliverable) return new Set<string>();
    const m = matcher(filters);
    return new Set(deliverable.filter((r) => !m(r)).map((r) => r.id));
  }, [deliverable, filters]);

  const openRecord = useCallback((rid: string) => navigate({ pathname: `/records/${rid}`, search: location.search }, { state: { fromList: true } }), [navigate, location.search]);

  const patchStatus = useCallback(
    async (rid: string, status: Status, note?: string) => {
      await api(`/api/records/${rid}/status`, { method: "PATCH", body: JSON.stringify({ status, reviewer, note }) });
    },
    [reviewer],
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
        await patchStatus(row.id, status, note);
        setSaved(row.id);
        window.setTimeout(() => setSaved((s) => (s === row.id ? null : s)), 1400);
        if (note !== "undo") toast({ message: `${row.id} marked ${status}`, actionLabel: "Undo", onAction: () => void setStatus({ ...row, status }, previous, "undo") });
        else toast({ message: `${row.id} restored to ${status}` }, 3000);
      } catch (e) {
        setRows((rs) => rs?.map((r) => (r.id === row.id ? { ...r, status: previous } : r)) ?? rs);
        toast({ message: `Status not saved: ${(e as Error).message}`, tone: "error" }, 7000);
      }
    },
    [reviewer, openReviewerDialog, toast, patchStatus],
  );

  const bulkSet = async (status: Status) => {
    if (!reviewer) {
      openReviewerDialog();
      return;
    }
    const targets = (rows ?? []).filter((r) => selected.has(r.id));
    const before = Object.fromEntries(targets.map((r) => [r.id, r.status]));
    setBulkBusy(true);
    try {
      for (const r of targets) await patchStatus(r.id, status);
      setRows((rs) => rs?.map((r) => (selected.has(r.id) ? { ...r, status } : r)) ?? rs);
      setSelected(new Set());
      toast({
        message: `${targets.length} records marked ${status}`,
        actionLabel: "Undo",
        onAction: async () => {
          for (const [rid, st] of Object.entries(before)) await patchStatus(rid, st as Status, "undo");
          setRows((rs) => rs?.map((r) => (r.id in before ? { ...r, status: before[r.id] as Status } : r)) ?? rs);
          toast({ message: `${targets.length} records restored` }, 3000);
        },
      });
    } catch (e) {
      toast({ message: `Bulk update stopped: ${(e as Error).message}`, tone: "error" }, 7000);
      load();
    } finally {
      setBulkBusy(false);
    }
  };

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
      const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName) || target.isContentEditable;
      if (typing || id || document.querySelector("[role=dialog]")) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcuts(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id]);

  const focusRow = (index: number) => tableRef.current?.querySelectorAll<HTMLTableRowElement>("tr[data-row]")[index]?.focus();
  const toggle = (set: Set<string>, rid: string) => {
    const n = new Set(set);
    if (n.has(rid)) n.delete(rid);
    else n.add(rid);
    return n;
  };

  const onRowKey = (e: React.KeyboardEvent<HTMLTableRowElement>, index: number, row: Summary) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "SELECT" || tag === "BUTTON" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Enter") {
      e.preventDefault();
      openRecord(row.id);
    } else if (e.key === "ArrowDown" || e.key === "j") {
      e.preventDefault();
      focusRow(index + 1);
    } else if (e.key === "ArrowUp" || e.key === "k") {
      e.preventDefault();
      focusRow(index - 1);
    } else if (e.key === " ") {
      e.preventDefault();
      setExpanded((s) => toggle(s, row.id));
    } else if (e.key === "x") {
      e.preventDefault();
      setSelected((s) => toggle(s, row.id));
    } else if (e.key === "s" && filters.scope !== "all") {
      e.preventDefault();
      void setStatus(row, STATUS_CYCLE[(STATUS_CYCLE.indexOf(row.status) + 1) % STATUS_CYCLE.length]);
    }
  };

  const moveSpot = (el: HTMLElement | null) => {
    const wrap = wrapRef.current;
    if (!el || !wrap) return setSpot(null);
    const a = el.getBoundingClientRect();
    const b = wrap.getBoundingClientRect();
    setSpot({ y: a.top - b.top, h: a.height });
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
  const scopeSegments = useMemo(() => Array.from(new Set((deliverable ?? []).map((r) => r.segment ?? "Unclassified"))).sort(), [deliverable]);
  const total = rows?.length ?? 0;
  const stagger = ok && firstPaint.current;
  const canSelect = filters.scope !== "all";
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));
  const applyView = (patch: Partial<FilterState>) => setSp(writeFilters({ ...DEFAULTS, ...patch, view: filters.view, sort: filters.sort, dir: filters.dir }));
  const presetCount = (patch: Partial<FilterState>) => (deliverable ? deliverable.filter(matcher({ ...DEFAULTS, ...patch })).length : "");

  const filterControls = (
    <>
      <div className="field f-search">
        <span>Search</span>
        <span className="search">
          <Search size={14} className="lead" aria-hidden="true" />
          <input ref={searchRef} className="input" type="search" value={qDraft} onChange={(e) => setQDraft(e.target.value)} aria-label="Search titles, buyers, winners and quotes" placeholder="Title, buyer, quote" />
          <span className="hint">
            {qDraft ? (
              <button type="button" className="clear" onClick={() => setQDraft("")} aria-label="Clear search">
                <X size={12} aria-hidden="true" />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </span>
        </span>
      </div>
      <div className="field">
        <span>Market</span>
        <Segmented
          id="market"
          label="Market"
          value={filters.market}
          onChange={(v) => update({ market: v })}
          items={[
            { value: "", label: "All", count: count("market", "") },
            { value: "DE", label: "DE", count: count("market", "DE") },
            { value: "IN", label: "IN", count: count("market", "IN") },
          ]}
        />
      </div>
      <Select label="Segment" value={filters.segment} onChange={(v) => update({ segment: v })} allLabel="All segments" options={segments.map((s) => ({ value: s, label: s, count: count("segment", s) }))} />
      <Select label="Stage" value={filters.stage} onChange={(v) => update({ stage: v })} allLabel="All stages" options={stages.map((s) => ({ value: s, label: STAGE_LABEL[s] ?? s, count: count("stage", s) }))} />
      <Select label="Status filter" value={filters.status} onChange={(v) => update({ status: v })} allLabel="Any status" options={STATUS_CYCLE.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1), count: count("status", s) }))} />
      <Select label="Demand type" value={filters.demand_type} onChange={(v) => update({ demand_type: v })} allLabel="Direct and indirect" options={["direct", "indirect"].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1), count: count("demand_type", s) }))} />
      <Select label="Confidence band" value={filters.confidence} onChange={(v) => update({ confidence: v })} allLabel="Any confidence" options={["high", "medium", "low"].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1), count: count("confidence", s) }))} />
      <div className="field">
        <span>
          Min <Abbr k="R" />
        </span>
        <Stepper label="Minimum relevance" value={filters.min_r} onChange={(v) => update({ min_r: v }, { replace: true })} />
      </div>
      <div className="field">
        <span>
          Min <Abbr k="O" />
        </span>
        <Stepper label="Minimum opportunity" value={filters.min_o} onChange={(v) => update({ min_o: v }, { replace: true })} />
      </div>
      <div className="field">
        <span>Scope</span>
        <Switch label="Show all candidates" checked={filters.scope === "all"} onChange={(v) => update({ scope: v ? "all" : "deliverable" })} />
      </div>
    </>
  );

  const presets = (
    <div className="preset-row">
      {VIEWS.map((v) => (
        <button key={v.name} type="button" className="view-preset" onClick={() => applyView(v.patch)}>
          <span>{v.name}</span>
          <span className="mono muted">{presetCount(v.patch)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="page wide" ref={pageRef}>
      <SheetHead no="02 / RADAR" title="Radar" purpose={<>Fifty verified leads, ranked. Scores are model output (dashed); titles, buyers, values and dates are source facts the gate verified.</>} />

      <section className="pulse" aria-label="Market pulse">
        <div className="pulse-head">
          <span className="label-xs">Market pulse · opportunity of the 50 records · filtered-out dots fade</span>
          <span className="mono muted">{filters.scope === "all" ? "pulse shows the 50 deliverable records" : `${view.length} of ${total} shown`}</span>
        </div>
        {deliverable ? (
          <div className="pulse-rows">
            {(["DE", "IN"] as const).map((m) => (
              <div className="pulse-row" key={m}>
                <span className={`mk ${m}`}>{m}</span>
                <Beeswarm rows={deliverable} market={m} hidden={hiddenPulse} height={m === "DE" ? 34 : 52} axis={m === "IN"} onOpen={openRecord} />
              </div>
            ))}
          </div>
        ) : (
          <div className="skeleton-block" style={{ minHeight: 98 }} />
        )}
      </section>

      <div className={`radar-body ${rail ? "with-rail" : ""}`}>
        {rail && (
          <aside className="rail" aria-label="Filters">
            <div className="rail-head">
              <span className="label-xs">Filters</span>
              <button type="button" className="tool" onClick={() => setRailOpen(false)} aria-label="Collapse filters">
                <PanelLeftClose size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="rail-views">
              <span className="label-xs">Saved views</span>
              {presets}
            </div>
            <div className="rail-controls">{filterControls}</div>
          </aside>
        )}

        <div className="radar-main">
          {!rail && (
            <section className="filters" aria-label="Filters">
              {pageW >= 1700 && (
                <button type="button" className="tool" onClick={() => setRailOpen(true)} aria-label="Open the filter rail" style={{ alignSelf: "flex-end" }}>
                  <PanelLeftOpen size={14} aria-hidden="true" />
                </button>
              )}
              {filterControls}
              <div className="field views-inline">
                <span>Saved views</span>
                {presets}
              </div>
            </section>
          )}

          <div className="resultbar">
            <Segmented
              id="view"
              label="View"
              value={filters.view}
              onChange={(v) => update({ view: v }, { replace: true })}
              items={[
                {
                  value: "table",
                  label: (
                    <>
                      <Table2 size={14} aria-hidden="true" /> Table
                    </>
                  ),
                },
                {
                  value: "scope",
                  label: (
                    <>
                      <RadarIcon size={14} aria-hidden="true" /> Scope
                    </>
                  ),
                },
                {
                  value: "compare",
                  label: (
                    <>
                      <Columns2 size={14} aria-hidden="true" /> Compare
                    </>
                  ),
                },
              ]}
            />
            <span data-testid="result-count" className="result-count">
              Showing{" "}
              <motion.strong key={rows ? view.length : -1} initial={ok ? { opacity: 0, y: -6 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
                {rows ? view.length : "…"}
              </motion.strong>{" "}
              of {rows ? total : "…"} {filters.scope === "all" ? "candidates (rejected and low-scoring notices included)" : "deliverable records"}
            </span>
            <div className="active-chips">
              <AnimatePresence initial={false}>
                {chips.map((k) => (
                  <motion.button key={k} type="button" className="fchip" onClick={() => update({ [k]: "" } as Partial<FilterState>)} initial={ok ? { opacity: 0, scale: 0.85 } : false} animate={{ opacity: 1, scale: 1 }} exit={ok ? { opacity: 0, scale: 0.85 } : { opacity: 0 }} transition={{ duration: 0.15 }}>
                    <span className="sr-only">Remove filter </span>
                    {CHIP_LABEL[k]} {k === "stage" ? STAGE_SHORT[String(filters[k])] ?? filters[k] : String(filters[k])}
                    <X size={12} aria-hidden="true" />
                  </motion.button>
                ))}
              </AnimatePresence>
              {active > 0 && (
                <button type="button" className="linklike" onClick={clearAll}>
                  Clear all filters ({active})
                </button>
              )}
            </div>
            <span className="resultbar-tools">
              <Tip content="Keyboard shortcuts (?)">
                <button type="button" className="tool" onClick={() => setShortcuts(true)} aria-label="Keyboard shortcuts">
                  <Keyboard size={14} aria-hidden="true" />
                </button>
              </Tip>
              <Button size="s" onClick={() => void doExport("csv")} disabled={!rows || view.length === 0} loading={exporting === "csv"}>
                <Download size={13} aria-hidden="true" /> Export CSV
              </Button>
              <Button size="s" onClick={() => void doExport("json")} disabled={!rows || view.length === 0} loading={exporting === "json"}>
                <Download size={13} aria-hidden="true" /> Export JSON
              </Button>
            </span>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {filters.view === "table" || filters.scope === "all" ? (
              <motion.div key="table" initial={ok ? { opacity: 0 } : false} animate={{ opacity: 1 }} exit={ok ? { opacity: 0 } : undefined} transition={{ duration: 0.18 }}>
                <div className="table-wrap" data-tour="radar-table" ref={wrapRef} onMouseLeave={() => setSpot(null)}>
                  {spot && <motion.div className="spotlight" aria-hidden="true" initial={false} animate={{ y: spot.y, height: spot.h }} transition={ok ? { type: "spring", stiffness: 500, damping: 40 } : { duration: 0 }} />}
                  {filters.view !== "table" && filters.scope === "all" && (
                    <div className="banner info" style={{ margin: 12 }}>
                      Scope and Compare show the 50 deliverable records. Switch off "Show all candidates" to use them.
                    </div>
                  )}
                  {error ? (
                    <ErrorState message={error} onRetry={load} />
                  ) : (
                    <table className="grid" aria-label="Opportunity records">
                      <thead>
                        <tr>
                          {canSelect && (
                            <th className="sel">
                              <button type="button" role="checkbox" aria-checked={allOnPage} aria-label="Select all shown records" className={`cbox ${allOnPage ? "on" : ""}`} onClick={() => setSelected(allOnPage ? new Set() : new Set(pageRows.map((r) => r.id)))}>
                                {allOnPage && <Check size={11} aria-hidden="true" />}
                              </button>
                            </th>
                          )}
                          <th className="exp">
                            <span className="sr-only">Expand</span>
                          </th>
                          {columns.map((c) => (
                            <th key={c.label} className={`${c.num ? "num" : ""} ${filters.sort === c.sortKey ? "sorted" : ""}`} aria-sort={filters.sort === c.sortKey ? (filters.dir === "desc" ? "descending" : "ascending") : "none"}>
                              {c.sortKey ? (
                                <button type="button" onClick={() => sortBy(c.sortKey!)}>
                                  {c.label}
                                  <motion.span className="sort-glyph" aria-hidden="true" animate={{ rotate: filters.sort === c.sortKey && filters.dir === "asc" ? 180 : 0, opacity: filters.sort === c.sortKey ? 1 : 0 }} transition={{ duration: 0.2 }}>
                                    ↓
                                  </motion.span>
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
                        <SkeletonRows cols={columns.length + 2} />
                      ) : pageRows.length === 0 ? (
                        <tbody>
                          <tr>
                            <td colSpan={columns.length + 3}>
                              <EmptyState
                                icon={<FormworkPanel size={30} />}
                                title="No records match these filters."
                                body="Try a lower minimum score, another segment or a shorter search."
                                action={
                                  <Button variant="primary" onClick={clearAll}>
                                    Clear filters
                                  </Button>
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
                              const open = expanded.has(r.id);
                              const sel = selected.has(r.id);
                              return (
                                <Fragment key={r.id}>
                                  <motion.tr
                                    layout={ok ? "position" : false}
                                    transition={{ layout: { type: "spring", stiffness: 380, damping: 34 }, opacity: { duration: 0.2, delay: stagger ? Math.min(0.4, i * 0.024) : 0 }, y: { duration: 0.3, delay: stagger ? Math.min(0.4, i * 0.024) : 0 } }}
                                    initial={stagger ? { opacity: 0, y: 8 } : false}
                                    animate={{ opacity: 1, y: 0 }}
                                    data-row={r.id}
                                    tabIndex={0}
                                    className={`${r.id === id ? "selected" : ""} ${sel ? "picked" : ""} ${open ? "open" : ""}`}
                                    onClick={() => openRecord(r.id)}
                                    onKeyDown={(e) => onRowKey(e, i, r)}
                                    onMouseEnter={(e) => moveSpot(e.currentTarget)}
                                    onFocus={(e) => moveSpot(e.currentTarget)}
                                  >
                                    {canSelect && (
                                      <td className="sel" onClick={(e) => e.stopPropagation()}>
                                        <button type="button" role="checkbox" aria-checked={sel} aria-label={`Select ${r.id}`} className={`cbox ${sel ? "on" : ""}`} onClick={() => setSelected((s) => toggle(s, r.id))}>
                                          {sel && <Check size={11} aria-hidden="true" />}
                                        </button>
                                      </td>
                                    )}
                                    <td className="exp" onClick={(e) => e.stopPropagation()}>
                                      <button type="button" className="caret" aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} evidence for ${r.id}`} onClick={() => setExpanded((s) => toggle(s, r.id))}>
                                        <ChevronRight size={14} aria-hidden="true" />
                                      </button>
                                    </td>
                                    <td className="num">
                                      <ScoreCell value={r.opportunity} kind="o" />
                                    </td>
                                    <td className="num">
                                      <ScoreCell value={r.relevance} kind="r" />
                                    </td>
                                    <td>
                                      <ConfPill band={r.confidence_band} value={r.confidence} />
                                    </td>
                                    <td>
                                      <div className="cell-title">
                                        <Trunc text={r.title_original} className="t1">
                                          <Highlight text={r.title_original} needle={filters.q} />
                                        </Trunc>
                                        {r.title_en && (
                                          <span className="t2 trunc">
                                            <Highlight text={r.title_en} needle={filters.q} />
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td>
                                      <span className={`mk ${r.market}`}>{r.market}</span>
                                    </td>
                                    <td className="ellipsis">{r.segment ? (<span className="seg-cell"><SegmentGlyph segment={r.segment} size={14} /><Trunc text={r.segment} /></span>) : "-"}</td>
                                    <td className="ellipsis">
                                      {r.stage && StageIcon ? (
                                        <Tip content={STAGE_LABEL[r.stage] ?? r.stage}>
                                          <span className="stage-cell">
                                            <StageIcon size={14} aria-hidden="true" />
                                            {STAGE_SHORT[r.stage] ?? r.stage}
                                          </span>
                                        </Tip>
                                      ) : (
                                        "-"
                                      )}
                                    </td>
                                    <td>
                                      <Trunc text={`${r.buyer ?? "Buyer not published"} → ${r.winners.join(", ") || "no winner yet"}`} className="cell-party">
                                        {r.buyer ?? <span className="muted">buyer not published</span>}
                                        {r.winners.length > 0 && <> → {r.winners[0]}</>}
                                      </Trunc>
                                    </td>
                                    <td className="num mono">{eur(r.value_eur)}</td>
                                    <td className="num mono" title={dateShort(r.publication_date)}>
                                      {dateCompact(r.publication_date)}
                                    </td>
                                    {filters.scope !== "all" && (
                                      <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                                        <span className="status-wrap">
                                          <Select hideLabel label={`Status of ${r.id}`} value={r.status} onChange={(v) => void setStatus(r, v as Status)} options={STATUS_CYCLE.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))} width={104} />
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
                                  <AnimatePresence initial={false}>
                                    {open && (
                                      <tr className="ev-row">
                                        <td colSpan={columns.length + 3}>
                                          <motion.div initial={ok ? { height: 0, opacity: 0 } : false} animate={{ height: "auto", opacity: 1 }} exit={ok ? { height: 0, opacity: 0 } : { opacity: 0 }} transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }} style={{ overflow: "hidden" }}>
                                            <Evidence row={r} />
                                          </motion.div>
                                        </td>
                                      </tr>
                                    )}
                                  </AnimatePresence>
                                </Fragment>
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
                      <Button size="s" disabled={page <= 1} onClick={() => update({ page: page - 1 })}>
                        Previous page
                      </Button>
                      <Button size="s" disabled={page >= pages} onClick={() => update({ page: page + 1 })}>
                        Next page
                      </Button>
                    </div>
                  )}
                </div>
              </motion.div>
            ) : filters.view === "scope" ? (
              <motion.div key="scope" className="scope-panel" data-testid="scope-view" initial={ok ? { opacity: 0 } : false} animate={{ opacity: 1 }} exit={ok ? { opacity: 0 } : undefined} transition={{ duration: 0.18 }}>
                {deliverable ? (
                  <>
                    <Scope rows={deliverable} segments={scopeSegments} dimmed={hiddenPulse} onOpen={openRecord} label="Radar scope of the filtered records" />
                    <ScopeLegend />
                  </>
                ) : (
                  <div className="scope-skeleton" aria-busy="true" />
                )}
              </motion.div>
            ) : (
              <motion.div key="compare" className="compare" data-testid="compare-view" initial={ok ? { opacity: 0 } : false} animate={{ opacity: 1 }} exit={ok ? { opacity: 0 } : undefined} transition={{ duration: 0.18 }}>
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
                            <motion.li key={r.id} layout={ok ? "position" : false} className={linked === i ? "linked" : ""} onMouseEnter={() => setLinked(i)} onMouseLeave={() => setLinked(null)} onClick={() => openRecord(r.id)} tabIndex={0} onFocus={() => setLinked(i)} onBlur={() => setLinked(null)} onKeyDown={(e) => e.key === "Enter" && openRecord(r.id)}>
                              <span className="rk">{i + 1}</span>
                              <span className="tt" title={r.title_original}>
                                {r.title_original}
                              </span>
                              <ScoreCell value={r.opportunity} kind="o" />
                            </motion.li>
                          ))}
                        </ol>
                      )}
                    </section>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
          <p className="radar-help">
            <span>Indirect demand dominates: German and World Bank buyers procure formwork inside shell and concrete works, so the winning contractor is the customer.</span>
            <span>
              Press <kbd>?</kbd> for shortcuts.
            </span>
          </p>
        </div>
      </div>

      <AnimatePresence>
        {selected.size > 0 && (
          <motion.div className="bulkbar" role="region" aria-label="Bulk actions" initial={ok ? { y: 80, opacity: 0 } : false} animate={{ y: 0, opacity: 1 }} exit={ok ? { y: 80, opacity: 0 } : { opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 34 }}>
            <span className="mono">
              <b>{selected.size}</b> selected
            </span>
            <Button size="s" onClick={() => void bulkSet("reviewed")} loading={bulkBusy}>
              Mark reviewed
            </Button>
            <Button size="s" onClick={() => void bulkSet("discarded")} disabled={bulkBusy}>
              Mark discarded
            </Button>
            <Button size="s" onClick={() => void bulkSet("new")} disabled={bulkBusy}>
              Mark new
            </Button>
            <Button size="s" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <RDialog.Root open={shortcuts} onOpenChange={setShortcuts}>
        <RDialog.Portal>
          <RDialog.Overlay className="dialog-scrim" />
          <RDialog.Content className="dialog shortcuts" aria-describedby={undefined}>
            <RDialog.Title>Keyboard shortcuts</RDialog.Title>
            <table className="kv">
              <tbody>
                {[
                  ["/", "Focus search"],
                  ["j / ↓", "Next row"],
                  ["k / ↑", "Previous row"],
                  ["Enter", "Open the record"],
                  ["Space", "Expand the evidence preview"],
                  ["x", "Select the row"],
                  ["s", "Cycle the row's status"],
                  ["Esc", "Close the record"],
                  ["Ctrl K", "Command palette"],
                  ["?", "This sheet"],
                ].map(([k, v]) => (
                  <tr key={k}>
                    <td>
                      <kbd>{k}</kbd>
                    </td>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row">
              <RDialog.Close asChild>
                <Button>Close</Button>
              </RDialog.Close>
            </div>
          </RDialog.Content>
        </RDialog.Portal>
      </RDialog.Root>

      {id && <RecordDrawer id={id} ids={ids} onStatusChanged={(rid, status) => setRows((rs) => rs?.map((r) => (r.id === rid ? { ...r, status } : r)) ?? rs)} />}
    </div>
  );
}
