"""FastAPI backend for the radar UI. Single-user local pilot: no authentication by design."""

from __future__ import annotations

import csv
import io
import json
from collections import Counter, defaultdict
from functools import cached_property
from pathlib import Path
from typing import Any, Literal

import yaml
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from pydantic import BaseModel, Field

from opportunity_radar import __version__
from opportunity_radar.export import to_csv
from opportunity_radar.gate import CHECK_CODES, run_gate
from opportunity_radar.normalize import normalize
from opportunity_radar.scoring.config import load_scoring
from opportunity_radar.scoring.embed import load_scores
from opportunity_radar.scoring.opportunity import size_fit as size_fit_fn
from opportunity_radar.scoring.opportunity import timing as timing_fn
from opportunity_radar.scoring.relevance import semantic_witness
from opportunity_radar.settings import DATA_DIR, REPORTS_DIR, ROOT, sources_config
from opportunity_radar.store import STATUSES, Store
from opportunity_radar.testcounts import junit_counts
from opportunity_radar.validation import redteam
from opportunity_radar.verify import run_verify, verify_record

WEB_DIST = ROOT / "web" / "dist"
CONTEXT_CHARS = 250
SORT_FIELDS = {
    "opportunity",
    "relevance",
    "confidence",
    "publication_date",
    "value_eur",
    "title_original",
    "market",
    "stage",
    "segment",
    "status",
    "buyer",
}


class Repository:
    def __init__(self) -> None:
        self.scoring = load_scoring()
        payload = json.loads((DATA_DIR / "records_50.json").read_text(encoding="utf-8"))
        self.meta = payload["meta"]
        self.records: dict[str, dict[str, Any]] = {r["id"]: r for r in payload["records"]}
        self.candidates: dict[str, dict[str, Any]] = {}
        with (DATA_DIR / "candidates.jsonl").open(encoding="utf-8") as fh:
            for line in fh:
                c = json.loads(line)
                self.candidates[c["id"]] = c
        excluded_path = DATA_DIR / "excluded_notices.jsonl"
        self.excluded = [
            json.loads(line)
            for line in excluded_path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        self.deliverable_order = [r["id"] for r in payload["records"]]

    def get(self, record_id: str) -> dict[str, Any]:
        record = self.records.get(record_id) or self.candidates.get(record_id)
        if record is None:
            raise HTTPException(status_code=404, detail=f"No record or candidate with id {record_id}")
        return record

    def snapshot(self, record: dict[str, Any]) -> str:
        return (ROOT / record["source"]["snapshot_path"]).read_text(encoding="utf-8")

    @cached_property
    def summaries(self) -> dict[str, dict[str, Any]]:
        out = {}
        for rid, c in self.candidates.items():
            out[rid] = summary(self.records.get(rid, c), rid in self.records)
        return out


def summary(r: dict[str, Any], deliverable: bool) -> dict[str, Any]:
    f, d, a = r["facts"], r.get("derived") or {}, r.get("assessment") or {}
    sel = r.get("selection") or {"code": "SELECTED", "reason": "deliverable record"}
    return {
        "id": r["id"],
        "market": r["market"],
        "deliverable": deliverable,
        "source": r["source"]["name"],
        "url": r["source"]["url"],
        "title_original": f["title_original"],
        "title_en": (f.get("title_en") or {}).get("text"),
        "buyer": f.get("buyer"),
        "winners": f.get("winners") or [],
        "segment": (d.get("segment") or {}).get("label"),
        "stage": d.get("stage"),
        "demand_type": d.get("demand_type"),
        "value_eur": d.get("value_eur"),
        "publication_date": f["publication_date"],
        "relevance": a.get("relevance"),
        "opportunity": a.get("opportunity"),
        "confidence": a.get("confidence"),
        "confidence_band": a.get("confidence_band"),
        "gate_passed": r["gate"]["passed"],
        "gate_failed": [c["code"] for c in r["gate"]["checks"] if not c["passed"]],
        "selection_code": "SELECTED" if deliverable else sel.get("code"),
        "selection_reason": sel.get("reason"),
        "quote": (f.get("fact_quote") or {}).get("text", ""),
    }


class Filters(BaseModel):
    scope: Literal["deliverable", "all"] = "deliverable"
    market: str | None = None
    segment: str | None = None
    stage: str | None = None
    status: str | None = None
    demand_type: str | None = None
    confidence: str | None = None
    min_r: float | None = None
    min_o: float | None = None
    q: str | None = None
    sort: str = "opportunity"
    dir: Literal["asc", "desc"] = "desc"


def apply_filters(repo: Repository, store: Store, flt: Filters) -> list[dict[str, Any]]:
    statuses = store.statuses()
    ids = repo.deliverable_order if flt.scope == "deliverable" else list(repo.candidates)
    rows = []
    needle = (flt.q or "").strip().lower()
    for rid in ids:
        s = dict(repo.summaries[rid])
        s["status"] = statuses.get(rid, "new")
        if flt.market and s["market"] != flt.market:
            continue
        if flt.segment and s["segment"] != flt.segment:
            continue
        if flt.stage and s["stage"] != flt.stage:
            continue
        if flt.status and s["status"] != flt.status:
            continue
        if flt.demand_type and s["demand_type"] != flt.demand_type:
            continue
        if flt.confidence and s["confidence_band"] != flt.confidence:
            continue
        if flt.min_r is not None and (s["relevance"] is None or s["relevance"] < flt.min_r):
            continue
        if flt.min_o is not None and (s["opportunity"] is None or s["opportunity"] < flt.min_o):
            continue
        if needle:
            hay = " ".join(
                [
                    s["id"],
                    s["title_original"],
                    s["title_en"] or "",
                    s["buyer"] or "",
                    " ".join(s["winners"]),
                    s["quote"],
                ]
            ).lower()
            if needle not in hay:
                continue
        rows.append(s)
    key = flt.sort if flt.sort in SORT_FIELDS else "opportunity"
    present = [r for r in rows if r.get(key) is not None]
    missing = [r for r in rows if r.get(key) is None]
    present.sort(
        key=lambda r: (r[key].lower() if isinstance(r[key], str) else r[key], r["id"]),
        reverse=flt.dir == "desc",
    )
    return present + missing


def quote_context(record: dict[str, Any], snapshot: str, start: int, end: int) -> dict[str, Any]:
    norm = normalize(snapshot)
    a, b = max(0, start - CONTEXT_CHARS), min(len(norm), end + CONTEXT_CHARS)
    return {
        "before": ("…" if a > 0 else "") + norm[a:start],
        "match": norm[start:end],
        "after": norm[end:b] + ("…" if b < len(norm) else ""),
        "char_start": start,
        "char_end": end,
        "snapshot_length": len(norm),
    }


def overview_payload(repo: Repository) -> dict[str, Any]:
    market_of = {name: s["market"] for name, s in sources_config()["sources"].items()}
    fetched: Counter = Counter()
    for c in repo.candidates.values():
        fetched[c["market"]] += 1
    excluded = Counter(e["reason"] for e in repo.excluded)
    for e in repo.excluded:
        fetched[market_of.get(e["source"], "?")] += 1
    codes = Counter(
        "SELECTED" if rid in repo.records else (c.get("selection") or {}).get("code")
        for rid, c in repo.candidates.items()
    )
    gate_rejected = sum(1 for c in repo.candidates.values() if not c["gate"]["passed"])
    gate_passed = len(repo.candidates) - gate_rejected
    eligible = codes["SELECTED"] + codes["BELOW_TOP_25"] + codes["BUYER_CAP"]
    funnel = [
        {"key": "fetched", "label": "Notices fetched", "count": sum(fetched.values()), "by_market": dict(fetched)},
        {"key": "privacy", "label": "Excluded for privacy (awards to individuals)", "count": -sum(excluded.values()), "removed": True},
        {"key": "candidates", "label": "Candidates through the gate", "count": len(repo.candidates)},
        {"key": "gate", "label": "Rejected by the citation gate", "count": -gate_rejected, "removed": True},
        {"key": "gate_passed", "label": "Gate passed", "count": gate_passed},
        {"key": "relevance", "label": "Relevance below 40 or superseded by a later notice", "count": -(codes["LOW_RELEVANCE"] + codes["SUPERSEDED"]), "removed": True,
         "parts": {"low_relevance": codes["LOW_RELEVANCE"], "superseded": codes["SUPERSEDED"]}},
        {"key": "eligible", "label": "Eligible pool", "count": eligible},
        {"key": "ranked_out", "label": "Ranked below the top 25 or over the buyer cap", "count": -(codes["BELOW_TOP_25"] + codes["BUYER_CAP"]), "removed": True,
         "parts": {"below_top_25": codes["BELOW_TOP_25"], "buyer_cap": codes["BUYER_CAP"]}},
        {"key": "selected", "label": "Selected", "count": codes["SELECTED"], "by_market": dict(Counter(r["market"] for r in repo.records.values()))},
    ]  # fmt: skip
    records = list(repo.records.values())
    live_checks = [r["source"].get("url_check") or {} for r in records]
    markets: dict[str, Any] = {}
    for m in ("DE", "IN"):
        rs = [r for r in records if r["market"] == m]
        markets[m] = {
            "count": len(rs),
            "opportunity": [r["assessment"]["opportunity"] for r in rs],
            "stages": dict(Counter(r["derived"]["stage"] for r in rs)),
            "segments": dict(Counter(r["derived"]["segment"]["label"] for r in rs)),
            "bands": dict(Counter(r["assessment"]["confidence_band"] for r in rs)),
            "with_cpv": sum(1 for r in rs if r["facts"]["cpv_codes"]),
            "without_value": sum(1 for r in rs if r["derived"]["value_eur"] is None),
        }
    reports = {}
    for name in ("redteam", "sensitivity"):
        path = REPORTS_DIR / f"{name}.json"
        reports[name] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    rt, sens = reports["redteam"], reports["sensitivity"]
    return {
        "funnel": funnel,
        "top_record": repo.deliverable_order[0] if repo.deliverable_order else None,
        "scored": sum(1 for c in repo.candidates.values() if c.get("assessment")),
        "gate_passed": gate_passed,
        "scored_but_rejected": [
            {"id": c["id"], "failed": [k["code"] for k in c["gate"]["checks"] if not k["passed"]]}
            for c in repo.candidates.values()
            if c.get("assessment") and not c["gate"]["passed"]
        ],
        "verified": {
            "offline": sum(1 for r in records if r["gate"]["passed"]),
            "live": sum(1 for u in live_checks if u.get("content_confirmed") and 200 <= (u.get("status") or 0) < 300),
            "total": len(records),
            "last_live_check": max((u.get("checked_at") or "" for u in live_checks), default=None) or None,
            "by_market": {
                m: {
                    "live": sum(1 for r in records if r["market"] == m and (r["source"].get("url_check") or {}).get("content_confirmed")),
                    "total": sum(1 for r in records if r["market"] == m),
                    "last_live_check": max(((r["source"].get("url_check") or {}).get("checked_at") or "" for r in records if r["market"] == m), default="") or None,
                }
                for m in ("DE", "IN")
            },
        },
        "redteam": rt and {k: rt["totals"][k] for k in ("mutations", "rejected", "fuzzy_accepted", "fuzzy_acceptance_rate", "genuine", "false_rejections")},
        "sensitivity": sens and {"runs": sens["runs"], "kendall_tau": sens["kendall_tau"]},
        "tests": junit_counts(),
        "markets": markets,
        "exclusions": [{"reason": k, "count": v} for k, v in excluded.items()],
    }  # fmt: skip


def curve_payload(scoring: dict[str, Any]) -> dict[str, Any]:
    opp = scoring["opportunity"]
    ages = list(range(0, scoring["window_days"] + 1, 5))
    values = [round(10 ** (4 + i * 0.05), 2) for i in range(0, 101)]  # EUR 10k to 1bn, log-spaced
    return {
        "config_version": str(scoring["version"]),
        "timing": {
            stage: [{"age_days": a, "value": round(timing_fn(stage, a, opp["timing"]), 5)} for a in ages]
            for stage in opp["timing"]["stages"]
        },
        "timing_params": opp["timing"]["stages"],
        "size_fit": [{"value_eur": v, "value": round(size_fit_fn(v, opp["size_fit"]), 5)} for v in values],
        "size_fit_params": opp["size_fit"],
        "exponents": opp["exponents"],
    }


def comparison_detail_payload(repo: Repository, base_version: str = "1.0.0") -> dict[str, Any]:
    new = repo.scoring
    base = load_scoring(base_version)
    similarity = load_scores(new["relevance"]["witness_semantic"])
    pool = [c for c in repo.candidates.values() if c.get("assessment") and c["gate"]["passed"]]
    cap = new["relevance"]["witness_semantic"]["cap"]
    edges = [round(i * cap / 20, 4) for i in range(21)]

    def hist(cfg: dict[str, Any]) -> list[int]:
        counts = [0] * 20
        for c in pool:
            w, _ = semantic_witness(similarity.get(c["id"]), cfg["relevance"]["witness_semantic"])
            counts[min(int(w / cap * 20), 19)] += 1
        return counts

    archive = DATA_DIR / "archive" / f"v{base_version}" / "records_50.json"
    old = json.loads(archive.read_text(encoding="utf-8"))["records"] if archive.exists() else []
    cur = [repo.records[i] for i in repo.deliverable_order]

    def ranks(rs: list[dict[str, Any]]) -> dict[str, int]:
        out: dict[str, int] = {}
        for m in ("DE", "IN"):
            out.update({r["id"]: n + 1 for n, r in enumerate(r for r in rs if r["market"] == m)})
        return out

    r_old, r_new = ranks(old), ranks(cur)
    titles = {r["id"]: r["facts"]["title_original"] for r in old + cur}
    pairs = [
        {"id": i, "market": i[:2], "title": titles[i], "rank_base": r_old.get(i), "rank_new": r_new.get(i)}
        for i in sorted(set(r_old) | set(r_new))
    ]
    return {
        "base_version": base_version,
        "new_version": str(new["version"]),
        "candidates": len(pool),
        "bin_edges": edges,
        "histogram": {"base": hist(base), "new": hist(new)},
        "ranks": pairs,
    }


class StatusChange(BaseModel):
    status: str
    reviewer: str | None = Field(default=None, max_length=80)
    note: str | None = Field(default=None, max_length=40)


class GateCheckRequest(BaseModel):
    record_id: str
    quote: str = Field(max_length=4000)


class MutateRequest(BaseModel):
    record_id: str
    operator: str


def create_app(repo: Repository | None = None, store: Store | None = None) -> FastAPI:
    app = FastAPI(title="Global Business Opportunity Radar", version=__version__)
    app.add_middleware(GZipMiddleware, minimum_size=2048)
    app.state.repo = repo or Repository()
    app.state.store = store or Store()

    def R() -> Repository:
        return app.state.repo

    def S() -> Store:
        return app.state.store

    @app.exception_handler(RequestValidationError)
    async def validation_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        parts = [
            f"{'.'.join(str(p) for p in e['loc'] if p not in ('body', 'query'))}: {e['msg']}"
            for e in exc.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": "Invalid request. " + "; ".join(parts)})

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {"status": "ok", "version": __version__, "records": len(R().records)}

    @app.get("/api/records")
    def list_records(
        scope: Literal["deliverable", "all"] = "deliverable",
        market: str | None = None,
        segment: str | None = None,
        stage: str | None = None,
        status: str | None = None,
        demand_type: str | None = None,
        confidence: str | None = None,
        min_r: float | None = Query(default=None, ge=0, le=100),
        min_o: float | None = Query(default=None, ge=0, le=100),
        q: str | None = None,
        sort: str = "opportunity",
        dir: Literal["asc", "desc"] = "desc",
    ) -> dict[str, Any]:
        flt = Filters(**{k: v for k, v in locals().items() if k in Filters.model_fields})
        rows = apply_filters(R(), S(), flt)
        return {"total": len(rows), "items": rows}

    @app.get("/api/records/{record_id}")
    def get_record(record_id: str) -> dict[str, Any]:
        repo = R()
        record = repo.get(record_id)
        snapshot = repo.snapshot(record)
        facts = record["facts"]
        context = None
        q = facts.get("fact_quote")
        if q and q.get("char_start", -1) >= 0:
            context = quote_context(record, snapshot, q["char_start"], q["char_end"])
        spans = [
            {
                **s,
                "context": quote_context(record, snapshot, s["char_start"], s["char_end"])
                if s.get("char_start", -1) >= 0
                else None,
            }
            for s in facts.get("evidence_spans") or []
        ]
        return {
            "record": record,
            "deliverable": record_id in repo.records,
            "status": S().status_of(record_id),
            "history": S().history(record_id),
            "quote_context": context,
            "span_contexts": spans,
            "selection": record.get("selection") or (repo.candidates.get(record_id) or {}).get("selection"),
        }

    @app.get("/api/records/{record_id}/snapshot", response_class=PlainTextResponse)
    def get_snapshot(record_id: str, normalized: bool = False) -> str:
        """The shipped snapshot. With normalized=true, the text that quote offsets refer to."""
        repo = R()
        text = repo.snapshot(repo.get(record_id))
        return normalize(text) if normalized else text

    @app.patch("/api/records/{record_id}/status")
    def change_status(record_id: str, body: StatusChange) -> dict[str, Any]:
        R().get(record_id)
        if body.status not in STATUSES:
            raise HTTPException(
                status_code=422, detail=f"Invalid status '{body.status}'. Allowed: {', '.join(STATUSES)}"
            )
        change = S().set_status(record_id, body.status, (body.reviewer or "").strip() or None, body.note)
        return {**change, "history": S().history(record_id)}

    @app.get("/api/export")
    def export(
        format: Literal["csv", "json"] = "csv",
        scope: Literal["deliverable", "all"] = "deliverable",
        market: str | None = None,
        segment: str | None = None,
        stage: str | None = None,
        status: str | None = None,
        demand_type: str | None = None,
        confidence: str | None = None,
        min_r: float | None = Query(default=None, ge=0, le=100),
        min_o: float | None = Query(default=None, ge=0, le=100),
        q: str | None = None,
        sort: str = "opportunity",
        dir: Literal["asc", "desc"] = "desc",
    ) -> Response:
        flt = Filters(**{k: v for k, v in locals().items() if k in Filters.model_fields})
        repo = R()
        statuses = S().statuses()
        rows = apply_filters(repo, S(), flt)
        full = []
        for s in rows:
            rec = json.loads(json.dumps(repo.records.get(s["id"]) or repo.candidates[s["id"]]))
            rec.pop("hints", None)
            rec["workflow"] = {"status": statuses.get(s["id"], "new"), "history": S().history(s["id"])}
            full.append(rec)
        stamp = repo.scoring["as_of"]
        name = f"opportunity_radar_{flt.scope}_{stamp}_{len(full)}records.{format}"
        headers = {
            "Content-Disposition": f'attachment; filename="{name}"',
            "X-Export-Filename": name,
            "X-Export-Count": str(len(full)),
        }
        if format == "csv":
            return Response(to_csv(full), media_type="text/csv; charset=utf-8", headers=headers)
        meta = {
            **repo.meta,
            "count": len(full),
            "filters": flt.model_dump(exclude_none=True),
            "config_version": str(repo.scoring["version"]),
            "config_sha256": repo.scoring["_sha256"],
        }
        body = json.dumps({"meta": meta, "records": full}, ensure_ascii=False, indent=2)
        return Response(body, media_type="application/json", headers=headers)

    @app.post("/api/gate/check")
    def gate_check(body: GateCheckRequest) -> dict[str, Any]:
        repo = R()
        record = repo.get(body.record_id)
        snapshot = repo.snapshot(record)
        result = run_gate(record, snapshot, repo.scoring, mode="offline", quote_override=body.quote)
        accepted, fuzzy = (
            redteam.fuzzy_accepts(body.quote, normalize(snapshot)) if body.quote.strip() else (False, 0.0)
        )
        return {
            **result.model_dump(),
            "fuzzy_baseline": {"score": fuzzy, "would_accept": accepted, "threshold": 90},
        }

    @app.get("/api/gate/operators")
    def operators() -> list[dict[str, str]]:
        return [{"code": op.code, "label": op.label} for op in redteam.OPERATORS]

    @app.post("/api/gate/mutate")
    def gate_mutate(body: MutateRequest) -> dict[str, Any]:
        repo = R()
        if body.operator not in redteam.BY_CODE:
            raise HTTPException(status_code=422, detail=f"Unknown mutation operator '{body.operator}'")
        record = repo.get(body.record_id)
        q = record["facts"].get("fact_quote")
        if not q:
            raise HTTPException(status_code=422, detail="This candidate has no fact quote to mutate")
        others = [
            r["facts"]["fact_quote"]["text"] for rid, r in repo.records.items() if rid != body.record_id
        ]
        ctx = {"lang": q["lang"], "snapshot": repo.snapshot(record), "other_quotes": others}
        mutated = redteam.mutate(body.operator, q["text"], ctx)
        if mutated is None:
            raise HTTPException(
                status_code=422,
                detail=f"Operator '{body.operator}' does not apply to this quote (for example, no number to alter)",
            )
        return {"operator": body.operator, "original": q["text"], "mutated": mutated}

    @app.post("/api/records/{record_id}/reverify")
    def reverify(record_id: str, mode: Literal["offline", "live"] = "offline") -> dict[str, Any]:
        repo = R()
        record = repo.get(record_id)
        if mode == "offline":
            return verify_record(record, repo.scoring)
        from opportunity_radar.httpclient import PoliteClient

        client = PoliteClient(use_cache=False, timeout=20.0)
        try:
            return verify_record(record, repo.scoring, client)
        except Exception as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Live re-verification failed: the source could not be reached ({type(exc).__name__}). Offline verification is still available.",
            ) from exc
        finally:
            client.close()

    @app.get("/api/config")
    def config() -> dict[str, Any]:
        sc = R().scoring
        text = Path(sc["_path"]).read_text(encoding="utf-8")
        parsed = yaml.safe_load(text)
        changelog = (ROOT / "config" / "scoring" / "CHANGELOG.md").read_text(encoding="utf-8")
        return {
            "version": str(sc["version"]),
            "sha256": sc["_sha256"],
            "yaml": text,
            "parsed": parsed,
            "changelog": changelog,
            "path": str(Path(sc["_path"]).relative_to(ROOT)),
        }

    @app.get("/api/validation")
    def validation() -> dict[str, Any]:
        out: dict[str, Any] = {}
        for name in ("redteam", "sensitivity", "ablation", "config_comparison"):
            path = REPORTS_DIR / f"{name}.json"
            out[name] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
        return out

    @app.get("/api/overview")
    def overview() -> dict[str, Any]:
        """Read-only aggregates for the landing page. Every value is counted from shipped files."""
        return overview_payload(R())

    @app.get("/api/curves")
    def curves() -> dict[str, Any]:
        """Samples of the configured timing and size-fit functions (the same code that scored the records)."""
        return curve_payload(R().scoring)

    @app.get("/api/config/comparison-detail")
    def comparison_detail() -> dict[str, Any]:
        """AI-witness histograms under both versions and within-market ranks of every selected record."""
        return comparison_detail_payload(R())

    @app.get("/api/sensitivity/distribution")
    def sensitivity_distribution() -> dict[str, Any]:
        """Every per-run Kendall tau of the sensitivity analysis (generated artifact, summary equals the report)."""
        path = REPORTS_DIR / "sensitivity_distribution.json"
        if not path.exists():
            raise HTTPException(
                status_code=404,
                detail="No sensitivity distribution; run python -m opportunity_radar.validation.sensitivity_distribution",
            )
        return json.loads(path.read_text(encoding="utf-8"))

    @app.get("/api/redteam/record/{record_id}")
    def redteam_record(record_id: str) -> dict[str, Any]:
        """The red-team attacks on one shipped record, computed exactly as in the red-team run."""
        from opportunity_radar.validation.redteam_record import record_attacks

        repo = R()
        if record_id not in repo.records:
            raise HTTPException(status_code=404, detail=f"{record_id} is not one of the 50 shipped records")
        record = repo.records[record_id]
        quote = record["facts"]["fact_quote"]["text"]
        others = [r["facts"]["fact_quote"]["text"] for r in repo.records.values()]
        attacks = record_attacks(
            record, repo.snapshot(record), repo.scoring, [q for q in others if q != quote]
        )
        hit = [a for a in attacks if a["status"] == "attacked"]
        return {
            "record_id": record_id,
            "attacks": attacks,
            "attacked": len(hit),
            "gate_caught": sum(1 for a in hit if not a["gate_passed"]),
            "fuzzy_accepted": sum(1 for a in hit if a["fuzzy_accepts"]),
        }

    @app.get("/api/assumptions")
    def assumptions() -> dict[str, Any]:
        text = (ROOT / "docs" / "assumptions.md").read_text(encoding="utf-8")
        return {"items": [line[2:].strip() for line in text.splitlines() if line.startswith("- ")]}

    @app.get("/api/meta")
    def meta() -> dict[str, Any]:
        repo = R()
        cfg = sources_config()
        per_source: dict[str, Counter] = defaultdict(Counter)
        last_ingest: dict[str, str] = {}
        for c in repo.candidates.values():
            src = c["source"]["name"]
            per_source[src]["candidates"] += 1
            per_source[src]["gate_passed" if c["gate"]["passed"] else "gate_rejected"] += 1
            last_ingest[src] = max(last_ingest.get(src, ""), c["source"]["retrieved_at"])
        for e in repo.excluded:
            per_source[e["source"]]["excluded_privacy"] += 1
        for r in repo.records.values():
            per_source[r["source"]["name"]]["selected"] += 1
        sources = []
        for name, s in cfg["sources"].items():
            sources.append({
                "name": name, "market": s["market"], "licence": s["licence"], "licence_url": s["licence_url"],
                "attribution": s["attribution"], "api": s["api"], "counts": dict(per_source[name]), "last_ingest": last_ingest.get(name),
            })  # fmt: skip
        markets = Counter(r["market"] for r in repo.records.values())
        return {
            "title": "Global Business Opportunity Radar",
            "subtitle": "Verifiable Fact-vs-AI Opportunity Radar · Construction/Formwork SME · Germany & India",
            "as_of": str(repo.scoring["as_of"]),
            "window_days": repo.scoring["window_days"],
            "config_version": str(repo.scoring["version"]),
            "config_sha256": repo.scoring["_sha256"],
            "records": len(repo.records),
            "per_market": dict(markets),
            "candidates": len(repo.candidates),
            "sources": sources,
            "segments": sorted({s["segment"] for s in repo.summaries.values() if s["segment"]}),
            "stages": sorted({s["stage"] for s in repo.summaries.values() if s["stage"]}),
            "check_codes": CHECK_CODES,
        }

    @app.get("/api/audit")
    def audit() -> dict[str, Any]:
        repo = R()
        groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for c in repo.candidates.values():
            for chk in c["gate"]["checks"]:
                if not chk["passed"]:
                    groups[chk["code"]].append(
                        {
                            "id": c["id"],
                            "market": c["market"],
                            "title": c["facts"]["title_original"],
                            "detail": chk["detail"],
                        }
                    )
        excluded = Counter(e["reason"] for e in repo.excluded)
        return {
            "status_changes": S().history(),
            "gate_rejections": [
                {"code": code, "count": len(groups.get(code, [])), "notices": groups.get(code, [])}
                for code in CHECK_CODES
            ],
            "excluded_before_gate": [{"reason": k, "count": v} for k, v in excluded.items()],
            "runs": S().runs(),
        }

    @app.get("/api/audit.csv")
    def audit_csv() -> Response:
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(["at", "record_id", "from_status", "to_status", "reviewer", "note"])
        for h in S().history():
            w.writerow(
                [
                    h["at"],
                    h["record_id"],
                    h["from_status"],
                    h["to_status"],
                    h["reviewer"] or "",
                    h["note"] or "",
                ]
            )
        name = "opportunity_radar_audit_log.csv"
        return Response(
            buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{name}"', "X-Export-Filename": name},
        )

    @app.post("/api/admin/verify")
    def admin_verify() -> dict[str, Any]:
        summary = run_verify(live=False, records=list(R().records.values()))
        summary.pop("results")
        S().add_run(
            "verify",
            {k: summary[k] for k in ("mode", "total", "passed", "config_version")}
            | {"warnings": len(summary["warnings"])},
        )
        return summary

    @app.post("/api/admin/reset-status")
    def admin_reset(confirm: bool = False) -> dict[str, Any]:
        if not confirm:
            raise HTTPException(status_code=400, detail="Reset requires confirm=true")
        n = S().reset()
        S().add_run("reset-status", {"cleared": n})
        return {"cleared": n}

    @app.get("/api/{rest:path}")
    def api_not_found(rest: str) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": f"No API endpoint /api/{rest}"})

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> Response:
        target = (WEB_DIST / path).resolve()
        if path and target.is_file() and WEB_DIST.resolve() in target.parents:
            return FileResponse(target)
        index = WEB_DIST / "index.html"
        if index.exists():
            return FileResponse(index)
        return PlainTextResponse(
            "The UI has not been built. Run 'make web' (needs Node.js) or use the API under /api.",
            status_code=503,
        )

    return app
