# Sources and terms compliance

Verified at build time on 19 December 2026 (IST) against live API responses and official pages.
Raw verification responses are kept locally in `data/raw/` and are not shipped.

## Pilot markets

| Market | Source | Role |
|---|---|---|
| Germany (DE) | TED, Tenders Electronic Daily (Publications Office of the EU) | Core |
| India (IN) | World Bank procurement notices | Core |

## TED (Germany)

- **Endpoint:** `POST https://api.ted.europa.eu/v3/notices/search` with a JSON body `{query, fields, limit, page}`.
  The API documentation states: "The Search API does not require a key" and that the API "does not require
  authentication, making it openly accessible to any system or user" (docs.ted.europa.eu/api/latest).
  No numeric rate limit is published; the radar stays at or below 2 requests per second.
- **Query used:** expert query syntax, for example
  `buyer-country=DEU AND classification-cpv=45* AND publication-date>=20251219 AND publication-date<=20261219`.
  Full-text terms use `FT~"term"`. Notice types: `cn-standard` (contract notice), `can-standard`
  (contract award notice), `pin-only` (prior information).
- **Fields used** (names confirmed from the API's own list of 1,830 supported fields):

  | Purpose | Field |
  |---|---|
  | Notice id | `publication-number` (e.g. `845304-2025`) |
  | Publication date | `publication-date` (e.g. `2026-09-01+02:00`) |
  | Notice type | `notice-type` |
  | Title (multilingual, source-provided) | `notice-title` (object keyed by language, e.g. `deu`, `eng`) |
  | Procedure title / description | `title-proc`, `description-proc` |
  | Lot title / description | `title-lot`, `description-lot` |
  | Buyer | `buyer-name`, `buyer-city` |
  | Winner | `winner-name` |
  | Value | `total-value`, `total-value-cur`, `result-value-notice`, `estimated-value-proc`, `estimated-value-cur-proc` |
  | CPV | `classification-cpv` |
  | Region (NUTS) | `place-of-performance-subdiv-proc`, `place-of-performance-subdiv-lot` |
  | Procedure | `procedure-identifier`, `procedure-type`, `contract-nature-main-proc` |
  | Deadline | `deadline-receipt-tender-date-lot` |
  | Language | `official-language` |

- **Notice text used as the snapshot:** the API record for the notice (titles, descriptions and the structured
  fields above). The TED website (`ted.europa.eu`) answers automated requests with an AWS WAF browser
  challenge (HTTP 202, header `x-amzn-waf-action: challenge`). The radar does not attempt to bypass it.
  The official API is therefore both the text source and the live re-verification route.
- **Canonical human-readable URL:** `https://ted.europa.eu/en/notice/-/detail/{publication-number}`, returned by
  the API in `links.html`. Automated checks of this URL receive the WAF challenge rather than the page,
  so live reachability for TED is established by re-querying the API for the publication number
  (the notice must be returned) and recording the website's response status.
- **Licence:** the TED dataset on the official EU open data portal (data.europa.eu, dataset `ted-csv`) carries the
  licence "European Commission reuse notice", resource `http://data.europa.eu/eli/dec/2011/833/oj`
  (Commission Decision 2011/833/EU on the reuse of Commission documents), which permits reuse for commercial
  and non-commercial purposes provided the source is acknowledged.
- **Attribution used:** "Source: Tenders Electronic Daily (TED), Publications Office of the European Union".

## World Bank procurement notices (India)

- **Endpoint:** `GET https://search.worldbank.org/api/v2/procnotices?format=json`, anonymous.
- **Filters confirmed:** `project_ctry_code=IN`, `procurement_group=CW` (civil works), `id=<notice id>`,
  `rows`, `os` (offset), `srt=submission_date&order=desc`.
  The `strdate`/`enddate` parameters are ignored by the API (total unchanged), so the 12-month window is
  enforced in code from `noticedate`.
- **Fields used:** `id`, `notice_type`, `noticedate` (format `16-Dec-2026`), `project_id`, `project_name`,
  `project_ctry_name`, `bid_reference_no`, `bid_description`, `procurement_group`, `procurement_method_code`,
  `procurement_method_name`, `submission_deadline_date`, `notice_text` (HTML).
- **Fields dropped at ingestion (personal data):** `contact_name`, `contact_email`, `contact_phone_no`,
  `contact_address`. Their values are also used to redact any occurrence in `notice_text`.
- **Canonical human-readable URL:** `https://projects.worldbank.org/en/projects-operations/procurement-detail/{id}`
  (HTTP 200 confirmed on samples). The page is a JavaScript application that returns the same shell for any id,
  so live verification also re-queries the API by `id`.
- **Licence:** World Bank Terms of Use for Datasets (worldbank.org/ext/en/legal/terms-conditions/datasets):
  "Unless specifically labeled otherwise, these Datasets are provided to you under a Creative Commons
  Attribution 4.0 International License (CC BY 4.0)". The procurement notices dataset's own catalogue page
  could not be retrieved during the build, so the default dataset licence is the one applied and cited.
- **Attribution used** (format required by those terms): "The World Bank: Procurement Notices: World Bank
  procurement notices API".

## CPV codes

All CPV codes in the scoring configuration were checked against the official EU Vocabularies CPV 2008 scheme
(`http://data.europa.eu/cpv/cpv`, queried through the Publications Office SPARQL endpoint). The labels used are
stored in `config/cpv_2008_reference.json`. Finding: **CPV 2008 has no formwork, shuttering or falsework code.**
The nearest codes are scaffolding (`44212310`, `44212315`, `44212317`, `45262100`), and on TED these are used
almost entirely for facade scaffolding, so they are not treated as formwork demand. Formwork is procured inside
shell and concrete works lots, which is why the radar's demand is mostly indirect.

## Excluded sources

- **CPPP (eprocure.gov.in):** reuse terms unclear and listings are captcha-protected. Not used.
- **ADB procurement notices:** not needed; World Bank volume is sufficient.
- **oeffentlichevergabe.de:** stretch only.

## Network etiquette

At most 2 requests per second per host, exponential backoff on 429 and 5xx, local caching of every response,
and a descriptive User-Agent. No website scraping; official APIs only.
