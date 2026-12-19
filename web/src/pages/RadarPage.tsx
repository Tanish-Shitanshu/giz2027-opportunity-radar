import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, download } from "../api";
import { EmptyState, ErrorState, Highlight, ScoreBar, SkeletonRows } from "../components/ui";
import { DEFAULTS, activeFilterCount, applyFilters, exportQuery, readFilters, writeFilters, type FilterState } from "../filters";
import { DEMAND_LABEL, STAGE_LABEL, STAGE_SHORT, dateCompact, dateShort, eur, score } from "../format";
import { useApp, useDebounced, useTitle } from "../state";
import type { Status, Summary } from "../types";
import RecordDrawer from "./RecordDrawer";

const PAGE_SIZE = 100;

interface Column {
  key: keyof Summary | "party";
  label: string;
  sortKey?: keyof Summary;
  num?: boolean;
  title?: string;
}

const COLUMNS: Column[] = [
  { key: "opportunity", label: "Opportunity", sortKey: "opportunity", num: true, title: "Is this worth chasing now? Weighted product of relevance, size fit, timing and actionability (0-100)" },
  { key: "relevance", label: "Relevance", sortKey: "relevance", num: true, title: "Does this project need formwork? Noisy-OR of category, keyword and capped AI witnesses (0-100)" },
  { key: "confidence", label: "Confidence", sortKey: "confidence", title: "Coverage of inputs times agreement between the relevance witnesses (0-1)" },
  { key: "title_original", label: "Title", sortKey: "title_original" },
  { key: "market", label: "Mkt", sortKey: "market" },
  { key: "segment", label: "Segment", sortKey: "segment" },
  { key: "stage", label: "Stage", sortKey: "stage" },
  { key: "party", label: "Buyer → Winner", sortKey: "buyer" },
  { key: "value_eur", label: "Value", sortKey: "value_eur", num: true, title: "Contract value converted to EUR with ECB reference rates" },
  { key: "publication_date", label: "Published", sortKey: "publication_date" },
  { key: "status", label: "Status", sortKey: "status" },
];

export default function RadarPage() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { meta, reviewer, toast, openReviewerDialog } = useApp();
  const filters = useMemo(() => readFilters(sp), [sp]);
  useTitle(id ? "Record" : "Radar");

  const [rows, setRows] = useState<Summary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const [busyStatus, setBusyStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [qDraft, setQDraft] = useState(filters.q);
  const debouncedQ = useDebounced(qDraft, 150);
  const searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLTableSectionElement>(null);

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
  }, [debouncedQ]);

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

  const view = useMemo(() => (rows ? applyFilters(rows, filters) : []), [rows, filters]);
  const pages = Math.max(1, Math.ceil(view.length / PAGE_SIZE));
  const page = Math.min(filters.page, pages);
  const pageRows = filters.scope === "all" ? view.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : view;

  const kpi = useMemo(
    () => ({
      shown: view.length,
      de: view.filter((r) => r.market === "DE").length,
      in: view.filter((r) => r.market === "IN").length,
      high: view.filter((r) => r.confidence_band === "high").length,
      direct: view.filter((r) => r.demand_type === "direct").length,
    }),
    [view],
  );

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
      setBusyStatus(row.id);
      try {
        await api(`/api/records/${row.id}/status`, { method: "PATCH", body: JSON.stringify({ status, reviewer, note }) });
        setRows((rs) => rs?.map((r) => (r.id === row.id ? { ...r, status } : r)) ?? rs);
        if (note !== "undo") {
          toast({
            message: `${row.id} marked ${status}`,
            actionLabel: "Undo",
            onAction: () => void setStatus({ ...row, status }, previous, "undo"),
          });
        } else {
          toast({ message: `${row.id} restored to ${status}` }, 3000);
        }
      } catch (e) {
        toast({ message: `Status not saved: ${(e as Error).message}`, tone: "error" }, 7000);
      } finally {
        setBusyStatus(null);
      }
    },
    [reviewer, openReviewerDialog, toast],
  );

  const doExport = useCallback(
    async (format: "csv" | "json") => {
      setExporting(format);
      try {
        const { filename, count } = await download(exportQuery(filters, format));
        toast({ message: `Exported ${count ?? view.length} records to ${filename}` });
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

  const onRowKey = (e: React.KeyboardEvent<HTMLTableRowElement>, index: number, rid: string) => {
    if ((e.target as HTMLElement).tagName === "SELECT") return;
    if (e.key === "Enter") {
      e.preventDefault();
      openRecord(rid);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = tableRef.current?.querySelectorAll<HTMLTableRowElement>("tr[data-row]")[index + (e.key === "ArrowDown" ? 1 : -1)];
      next?.focus();
    }
  };

  const sortBy = (key: keyof Summary) => {
    const dir = filters.sort === key ? (filters.dir === "desc" ? "asc" : "desc") : key === "title_original" || key === "market" ? "asc" : "desc";
    update({ sort: key, dir });
  };

  const clearAll = () => setSp(writeFilters({ ...DEFAULTS, scope: filters.scope, sort: filters.sort, dir: filters.dir }));
  const active = activeFilterCount(filters);
  const segments = meta?.segments ?? [];
  const stages = meta?.stages ?? [];
  const ids = view.map((r) => r.id);
  const columns = filters.scope === "all" ? COLUMNS.filter((c) => c.key !== "status") : COLUMNS;

  return (
    <div className="page">
      <section className="kpis" aria-label="Summary">
        <div className="kpi">
          <div className="kpi-label">Records shown</div>
          <div className="kpi-value" data-testid="kpi-shown">{rows ? kpi.shown : "–"}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Germany</div>
          <div className="kpi-value">{rows ? kpi.de : "–"}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">India</div>
          <div className="kpi-value">{rows ? kpi.in : "–"}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">High confidence</div>
          <div className="kpi-value">{rows ? kpi.high : "–"}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">
            <abbr title="Tenders to supply or hire formwork that the SME can bid on itself; indirect demand comes through the winning contractor">Direct demand</abbr>
          </div>
          <div className="kpi-value">{rows ? kpi.direct : "–"}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">As of {meta ? dateShort(meta.as_of) : "…"} · last 12 months</div>
          <div className="kpi-meta mono">config v{meta?.config_version ?? "…"} · {meta?.config_sha256.slice(0, 12)}</div>
        </div>
      </section>

      <section className="filters" aria-label="Filters">
        <label className="field">
          <span>Search (press /)</span>
          <input ref={searchRef} className="input search" type="search" value={qDraft} onChange={(e) => setQDraft(e.target.value)} aria-label="Search titles, buyers, winners and quotes" />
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
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>Segment</span>
          <select className="select" value={filters.segment} onChange={(e) => update({ segment: e.target.value })} aria-label="Segment">
            <option value="">All segments</option>
            {segments.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Stage</span>
          <select className="select" value={filters.stage} onChange={(e) => update({ stage: e.target.value })} aria-label="Stage">
            <option value="">All stages</option>
            {stages.map((s) => (
              <option key={s} value={s}>{STAGE_LABEL[s] ?? s}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Status</span>
          <select className="select" value={filters.status} onChange={(e) => update({ status: e.target.value })} aria-label="Status filter">
            <option value="">Any status</option>
            <option value="new">New</option>
            <option value="reviewed">Reviewed</option>
            <option value="discarded">Discarded</option>
          </select>
        </label>
        <label className="field">
          <span>Demand</span>
          <select className="select" value={filters.demand_type} onChange={(e) => update({ demand_type: e.target.value })} aria-label="Demand type">
            <option value="">Direct and indirect</option>
            <option value="direct">Direct</option>
            <option value="indirect">Indirect</option>
          </select>
        </label>
        <label className="field">
          <span>Confidence</span>
          <select className="select" value={filters.confidence} onChange={(e) => update({ confidence: e.target.value })} aria-label="Confidence band">
            <option value="">Any confidence</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label className="field">
          <span>Min R</span>
          <input className="input minmax num" type="number" min={0} max={100} value={filters.min_r} onChange={(e) => update({ min_r: e.target.value }, { replace: true })} aria-label="Minimum relevance" />
        </label>
        <label className="field">
          <span>Min O</span>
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
          <strong>{rows ? view.length : "…"}</strong> {filters.scope === "all" ? "candidates" : "deliverable records"}
          {filters.scope === "all" && rows ? ` (of ${rows.length} fetched; rejected and low-scoring notices included)` : ""}
        </span>
        {active > 0 && (
          <button type="button" className="linklike" onClick={clearAll}>
            Clear all filters ({active})
          </button>
        )}
        <span style={{ marginLeft: "auto" }}>Sorted by {COLUMNS.find((c) => c.sortKey === filters.sort)?.label ?? filters.sort}, {filters.dir === "desc" ? "descending" : "ascending"}</span>
      </div>

      <div className="table-wrap">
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
                      title="No records match these filters."
                      body="Try a lower minimum score or another segment."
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
              <tbody ref={tableRef}>
                {pageRows.map((r, i) => (
                  <tr key={r.id} data-row={r.id} tabIndex={0} className={r.id === id ? "selected" : ""} onClick={() => openRecord(r.id)} onKeyDown={(e) => onRowKey(e, i, r.id)}>
                    <td className="num">
                      <span className="scorecell">
                        <span>{score(r.opportunity)}</span>
                        <ScoreBar value={r.opportunity} />
                      </span>
                    </td>
                    <td className="num">{score(r.relevance)}</td>
                    <td>
                      {r.confidence_band ? (
                        <span className="band" title={`${r.confidence_band} confidence`}>
                          <span className={`dot ${r.confidence_band}`} />
                          <span className="num">{score(r.confidence, 2)}</span>
                        </span>
                      ) : (
                        "-"
                      )}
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
                      </div>
                    </td>
                    <td>
                      <span className="chip market">{r.market}</span>
                    </td>
                    <td className="ellipsis" title={r.segment ?? ""}>{r.segment ?? "-"}</td>
                    <td className="ellipsis" title={r.stage ? STAGE_LABEL[r.stage] : ""}>{r.stage ? STAGE_SHORT[r.stage] ?? r.stage : "-"}</td>
                    <td>
                      <div className="cell-party" title={`${r.buyer ?? "Buyer not published"} → ${r.winners.join(", ") || "no winner yet"}`}>
                        {r.buyer ?? <span style={{ color: "var(--faint)" }}>buyer not published</span>}
                        {r.winners.length > 0 && <> → {r.winners[0]}</>}
                      </div>
                    </td>
                    <td className="num">{eur(r.value_eur)}</td>
                    <td className="num" title={dateShort(r.publication_date)}>{dateCompact(r.publication_date)}</td>
                    {filters.scope !== "all" && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <select
                        className={`status-select ${r.status}`}
                        value={r.status}
                        disabled={busyStatus === r.id}
                        onChange={(e) => void setStatus(r, e.target.value as Status)}
                        aria-label={`Status of ${r.id}`}
                      >
                        <option value="new">New</option>
                        <option value="reviewed">Reviewed</option>
                        <option value="discarded">Discarded</option>
                      </select>
                    </td>
                    )}
                    {filters.scope === "all" && (
                      <td style={{ whiteSpace: "nowrap" }}>
                        {r.deliverable ? (
                          <span className="chip verified">Selected</span>
                        ) : !r.gate_passed ? (
                          <span className="chip rejected" title={r.selection_reason ?? ""}>Rejected {r.gate_failed.map((c) => c.split("_")[0]).join(", ")}</span>
                        ) : (
                          <span className="chip" title={r.selection_reason ?? ""}>{(r.selection_code ?? "").replace(/_/g, " ").toLowerCase()}</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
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
      <p className="help" style={{ marginTop: 8 }}>
        {DEMAND_LABEL.indirect} demand dominates: German and World Bank buyers procure formwork inside shell and concrete works contracts, so the winning contractor is the customer. Keyboard: arrow keys move between rows, Enter opens a record, Esc closes it.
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
