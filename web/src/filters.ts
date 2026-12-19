import type { Summary } from "./types";

export interface FilterState {
  scope: "deliverable" | "all";
  market: string;
  segment: string;
  stage: string;
  status: string;
  demand_type: string;
  confidence: string;
  min_r: string;
  min_o: string;
  q: string;
  sort: string;
  dir: "asc" | "desc";
  page: number;
  view: "table" | "scope" | "compare";
}

export const DEFAULTS: FilterState = {
  scope: "deliverable",
  market: "",
  segment: "",
  stage: "",
  status: "",
  demand_type: "",
  confidence: "",
  min_r: "",
  min_o: "",
  q: "",
  sort: "opportunity",
  dir: "desc",
  page: 1,
  view: "table",
};

export function readFilters(sp: URLSearchParams): FilterState {
  const get = (k: string) => sp.get(k) ?? "";
  return {
    scope: get("scope") === "all" ? "all" : "deliverable",
    market: get("market"),
    segment: get("segment"),
    stage: get("stage"),
    status: get("status"),
    demand_type: get("demand"),
    confidence: get("conf"),
    min_r: get("min_r"),
    min_o: get("min_o"),
    q: get("q"),
    sort: get("sort") || DEFAULTS.sort,
    dir: get("dir") === "asc" ? "asc" : "desc",
    page: Math.max(1, Number(get("page")) || 1),
    view: get("view") === "scope" ? "scope" : get("view") === "compare" ? "compare" : "table",
  };
}

export function writeFilters(f: FilterState): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.scope !== "deliverable") sp.set("scope", f.scope);
  if (f.market) sp.set("market", f.market);
  if (f.segment) sp.set("segment", f.segment);
  if (f.stage) sp.set("stage", f.stage);
  if (f.status) sp.set("status", f.status);
  if (f.demand_type) sp.set("demand", f.demand_type);
  if (f.confidence) sp.set("conf", f.confidence);
  if (f.min_r) sp.set("min_r", f.min_r);
  if (f.min_o) sp.set("min_o", f.min_o);
  if (f.q) sp.set("q", f.q);
  if (f.sort !== DEFAULTS.sort) sp.set("sort", f.sort);
  if (f.dir !== DEFAULTS.dir) sp.set("dir", f.dir);
  if (f.page > 1) sp.set("page", String(f.page));
  if (f.view !== "table") sp.set("view", f.view);
  return sp;
}

export function activeFilterCount(f: FilterState): number {
  return [f.market, f.segment, f.stage, f.status, f.demand_type, f.confidence, f.min_r, f.min_o, f.q].filter(Boolean).length;
}

export function matcher(f: FilterState): (s: Summary) => boolean {
  const needle = f.q.trim().toLowerCase();
  const minR = f.min_r === "" ? null : Number(f.min_r);
  const minO = f.min_o === "" ? null : Number(f.min_o);
  return (s) => {
    if (f.market && s.market !== f.market) return false;
    if (f.segment && s.segment !== f.segment) return false;
    if (f.stage && s.stage !== f.stage) return false;
    if (f.status && s.status !== f.status) return false;
    if (f.demand_type && s.demand_type !== f.demand_type) return false;
    if (f.confidence && s.confidence_band !== f.confidence) return false;
    if (minR !== null && (s.relevance === null || s.relevance < minR)) return false;
    if (minO !== null && (s.opportunity === null || s.opportunity < minO)) return false;
    if (needle) {
      const hay = [s.id, s.title_original, s.title_en ?? "", s.buyer ?? "", s.winners.join(" "), s.quote].join(" ").toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  };
}

/** Live count for one facet value given every other active filter. */
export function facetCount(rows: Summary[], f: FilterState, key: keyof FilterState, value: string): number {
  const m = matcher({ ...f, [key]: value });
  let n = 0;
  for (const r of rows) if (m(r)) n++;
  return n;
}

/** Same semantics as the server's apply_filters, so the table and the export always agree. */
export function applyFilters(rows: Summary[], f: FilterState): Summary[] {
  const out = rows.filter(matcher(f));
  const key = f.sort as keyof Summary;
  const present = out.filter((r) => r[key] !== null && r[key] !== undefined);
  const missing = out.filter((r) => r[key] === null || r[key] === undefined);
  const sign = f.dir === "desc" ? -1 : 1;
  present.sort((a, b) => {
    const va = a[key] as string | number;
    const vb = b[key] as string | number;
    const x = typeof va === "string" ? va.toLowerCase() : va;
    const y = typeof vb === "string" ? (vb as string).toLowerCase() : vb;
    if (x < y) return -1 * sign;
    if (x > y) return 1 * sign;
    return a.id < b.id ? -1 * sign : a.id > b.id ? 1 * sign : 0;
  });
  return [...present, ...missing];
}

export function exportQuery(f: FilterState, format: "csv" | "json"): string {
  const sp = new URLSearchParams({ format, scope: f.scope, sort: f.sort, dir: f.dir });
  for (const [k, v] of [
    ["market", f.market],
    ["segment", f.segment],
    ["stage", f.stage],
    ["status", f.status],
    ["demand_type", f.demand_type],
    ["confidence", f.confidence],
    ["min_r", f.min_r],
    ["min_o", f.min_o],
    ["q", f.q],
  ] as const) {
    if (v) sp.set(k, v);
  }
  return `/api/export?${sp.toString()}`;
}
