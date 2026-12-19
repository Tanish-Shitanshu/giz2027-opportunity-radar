export type Status = "new" | "reviewed" | "discarded";
export type Band = "high" | "medium" | "low";

export interface Summary {
  id: string;
  market: "DE" | "IN";
  deliverable: boolean;
  source: string;
  url: string;
  title_original: string;
  title_en: string | null;
  buyer: string | null;
  winners: string[];
  segment: string | null;
  stage: string | null;
  demand_type: string | null;
  value_eur: number | null;
  publication_date: string;
  relevance: number | null;
  opportunity: number | null;
  confidence: number | null;
  confidence_band: Band | null;
  gate_passed: boolean;
  gate_failed: string[];
  selection_code: string | null;
  selection_reason: string | null;
  quote: string;
  status: Status;
}

export interface GateCheck {
  code: string;
  passed: boolean;
  detail: string;
  warning?: string;
  skipped?: boolean;
}

export interface GateResult {
  passed: boolean;
  mode: string;
  verified_at: string;
  checks: GateCheck[];
}

export interface QuoteContext {
  before: string;
  match: string;
  after: string;
  char_start: number;
  char_end: number;
  snapshot_length: number;
}

export interface EvidenceSpan {
  id: number;
  text: string;
  supports: string;
  char_start: number;
  char_end: number;
  context?: QuoteContext | null;
}

export interface RecordFull {
  id: string;
  market: "DE" | "IN";
  source: {
    name: string;
    notice_id: string;
    url: string;
    licence: string;
    licence_url: string;
    attribution: string;
    retrieved_at: string;
    url_check: { status?: number; checked_at?: string; content_confirmed?: boolean; note?: string };
    snapshot_sha256_raw: string;
    snapshot_sha256_redacted: string;
    snapshot_path: string;
  };
  facts: {
    publication_date: string;
    notice_type: string;
    title_original: string;
    title_en: { text: string; provenance: string } | null;
    buyer: string | null;
    winners: string[];
    location: { country: string; region: string | null };
    value: { amount: number | null; currency: string | null; basis: string | null };
    deadline: string | null;
    cpv_codes: string[];
    procurement_method: string | null;
    reference: string | null;
    project?: string | null;
    contract_nature?: string | null;
    fact_quote: { text: string; lang: string; char_start: number; char_end: number } | null;
    evidence_spans: EvidenceSpan[];
    related_notices: string[];
  };
  derived: {
    stage: string;
    demand_type: string;
    procurement_access: string;
    segment: { label: string; derived_from: string[] };
    value_eur: number | null;
    fx_rate: number | null;
    age_days: number;
    deadline_passed: boolean | null;
    rules: Record<string, string>;
  } | null;
  gate: GateResult;
  assessment: {
    relevance: number;
    opportunity: number;
    confidence: number;
    confidence_band: Band;
    breakdown: {
      witnesses: { category: number; keyword: number; semantic: number };
      witness_basis: { category: string | null; keyword: string | null; semantic: string | null };
      semantic_similarity: number | null;
      penalty: number;
      penalty_basis: string | null;
      factors: { relevance: number; size_fit: number; timing: number; actionability: number };
      exponents: { relevance: number; size_fit: number; timing: number; actionability: number };
      present: Record<string, boolean>;
      coverage: number;
      agreement: number;
    };
    config_version: string;
    config_sha256: string;
    models: { embedding: string };
    scored_at: string;
  } | null;
}

export interface HistoryEntry {
  record_id: string;
  from_status: Status;
  to_status: Status;
  reviewer: string | null;
  note: string | null;
  at: string;
}

export interface RecordDetail {
  record: RecordFull;
  deliverable: boolean;
  status: Status;
  history: HistoryEntry[];
  quote_context: QuoteContext | null;
  span_contexts: EvidenceSpan[];
  selection: { selected?: boolean; code?: string; reason?: string } | null;
}

export interface SourceInfo {
  name: string;
  market: string;
  licence: string;
  licence_url: string;
  attribution: string;
  api: string;
  counts: Record<string, number>;
  last_ingest: string | null;
}

export interface Meta {
  title: string;
  subtitle: string;
  as_of: string;
  window_days: number;
  config_version: string;
  config_sha256: string;
  records: number;
  per_market: Record<string, number>;
  candidates: number;
  sources: SourceInfo[];
  segments: string[];
  stages: string[];
  check_codes: string[];
}

export interface FunnelBand {
  key: string;
  label: string;
  count: number;
  removed?: boolean;
  by_market?: Record<string, number>;
  parts?: Record<string, number>;
}

export interface Overview {
  funnel: FunnelBand[];
  top_record: string | null;
  scored: number;
  verified: { offline: number; live: number; total: number; last_live_check: string | null; by_market: Record<string, { live: number; total: number; last_live_check: string | null }> };
  redteam: { mutations: number; rejected: number; fuzzy_accepted: number; fuzzy_acceptance_rate: number; genuine: number; false_rejections: number } | null;
  sensitivity: { runs: number; kendall_tau: { mean: number; p5: number; p50: number; p95: number } } | null;
  gate_passed: number;
  scored_but_rejected: { id: string; failed: string[] }[];
  tests: { suites: Record<string, { counted: number; failed: number; skipped: number; passed: number; label: string }>; total: number; failed: number; available: boolean };
  markets: Record<string, { count: number; opportunity: number[]; stages: Record<string, number>; segments: Record<string, number>; bands: Record<string, number>; with_cpv: number; without_value: number }>;
  exclusions: { reason: string; count: number }[];
}

export interface Curves {
  config_version: string;
  timing: Record<string, { age_days: number; value: number }[]>;
  timing_params: Record<string, { weight: number; half_life: number }>;
  size_fit: { value_eur: number; value: number }[];
  size_fit_params: { unknown: number; breakpoints_eur: number[]; low: number; high_tail: number };
  exponents: Record<string, number>;
}
