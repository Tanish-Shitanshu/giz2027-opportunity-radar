/** Plain-language description of each pipeline band (counts always come from /api/overview). */
export const BAND_TEXT: Record<string, string> = {
  fetched: "Every notice returned by the TED and World Bank APIs for the 12-month window, before anything is stored.",
  privacy: "World Bank awards whose winner carries no legal-entity marker are treated as personal data and dropped before any text is stored. Only the notice id and a reason code are kept.",
  candidates: "Notices snapshotted, redacted and run through the ten-check citation gate.",
  gate: "Candidates with no sentence that passes every check. They stay in the candidate file with their reason codes, listed under Gate rejections on the Data & audit page.",
  gate_passed: "Candidates whose fact quote and facts are verified against the snapshot.",
  relevance: "Gate-passed notices that score below relevance 40, or an earlier notice of a procedure that has a later one (the later stage wins).",
  eligible: "The deduplicated pool ranked by opportunity within each market.",
  ranked_out: "Eligible notices outside the top 25 of their market, or beyond three per buyer.",
  selected: "The 25 German and 25 Indian records shipped in data/records_50.json.",
};

export const BAND_SHORT: Record<string, string> = {
  fetched: "fetched",
  candidates: "candidates",
  gate_passed: "gate passed",
  eligible: "eligible",
  selected: "selected",
  privacy: "privacy",
  gate: "gate rejected",
  relevance: "relevance < 40 / superseded",
  ranked_out: "below top 25 / buyer cap",
};
