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
