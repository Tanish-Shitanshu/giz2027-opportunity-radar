export const STAGE_LABEL: Record<string, string> = {
  award: "Contract award",
  direct_open: "Direct tender, open",
  tender_open: "Tender, open",
  tender_expired: "Tender, deadline passed",
  planning: "Prior information",
};

export const STAGE_SHORT: Record<string, string> = {
  award: "Award",
  direct_open: "Direct, open",
  tender_open: "Tender open",
  tender_expired: "Tender closed",
  planning: "Prior info",
};

export const DEMAND_LABEL: Record<string, string> = { direct: "Direct", indirect: "Indirect" };

export const CHECK_LABEL: Record<string, string> = {
  G1_SOURCE_ALLOWLIST: "Source host is allowlisted",
  G2_SNAPSHOT_INTEGRITY: "Snapshot hash matches",
  G3_QUOTE_PRESENT: "Quote is an exact substring",
  G4_QUOTE_LENGTH: "Quote length 8-60 words",
  G5_QUOTE_UNEDITED: "No ellipsis or bracket edits",
  G6_QUOTE_NO_PII: "No personal data in quote",
  G7_DATE_IN_WINDOW: "Date in window and in source",
  G8_FIELD_GROUNDING: "Every fact found in source",
  G9_EVIDENCE_BINDING: "Evidence spans verified",
  G10_URL_REACHABLE: "Source URL reachable",
  G3_LIVE_SOURCE: "Quote found in live source",
};

export function eur(v: number | null | undefined): string {
  if (v === null || v === undefined) return "-";
  if (v >= 1e6) return `€${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e3) return `€${Math.round(v / 1e3)}k`;
  return `€${Math.round(v)}`;
}

export function fullEur(v: number | null | undefined): string {
  if (v === null || v === undefined) return "not published";
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
}

export function amount(v: number | null, cur: string | null): string {
  if (v === null) return "not published";
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(v)} ${cur ?? ""}`.trim();
}

export function score(v: number | null | undefined, digits = 1): string {
  return v === null || v === undefined ? "-" : v.toFixed(digits);
}

export function dateShort(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function dateCompact(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" });
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function short(hash: string | undefined, n = 12): string {
  return hash ? hash.slice(0, n) : "";
}
