import json

import typer

app = typer.Typer(help="Global Business Opportunity Radar", no_args_is_help=True)


@app.callback()
def main() -> None:
    """Global Business Opportunity Radar command line."""


@app.command()
def version() -> None:
    """Print the package version."""
    from opportunity_radar import __version__

    typer.echo(__version__)


@app.command()
def ingest(source: list[str] = typer.Option(["TED", "WB"], help="Sources to fetch: TED, WB")) -> None:
    """Fetch notices from the official APIs, snapshot, redact, extract evidence and gate them (G1-G9)."""
    from opportunity_radar.ingest import run_ingest

    summary = run_ingest([s.upper() for s in source])
    typer.echo(json.dumps(summary, indent=2, default=str))


@app.command()
def build(offline: bool = typer.Option(False, help="Reuse recorded URL checks only; no network")) -> None:
    """Score all candidates, select 25 records per market (live G10 on the shortlist) and export."""
    from opportunity_radar.pipeline import run_build

    typer.echo(json.dumps(run_build(live=not offline), indent=2, default=str))


@app.command()
def verify(
    live: bool = typer.Option(False, help="Re-fetch every source and re-check quotes in fresh text"),
) -> None:
    """Re-run the citation gate on all 50 records against the shipped snapshots (or live sources)."""
    from opportunity_radar.verify import run_verify

    summary = run_verify(live=live)
    for row in summary["failures"]:
        typer.echo(f"FAIL {row['id']}: {', '.join(row['failed'])}")
    for row in summary["warnings"]:
        typer.echo(f"WARN {row['id']}: {row['warning']}")
    typer.echo(
        f"{summary['passed']}/{summary['total']} records passed the gate ({summary['mode']} mode); "
        f"config v{summary['config_version']} {summary['config_sha256'][:12]}"
    )
    raise typer.Exit(code=0 if summary["passed"] == summary["total"] else 1)


def _write_report(name: str, payload: dict, markdown: str) -> None:
    from opportunity_radar.settings import REPORTS_DIR

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    (REPORTS_DIR / f"{name}.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (REPORTS_DIR / f"{name}.md").write_text(markdown, encoding="utf-8")
    typer.echo(f"wrote reports/{name}.json and reports/{name}.md")


@app.command()
def redteam() -> None:
    """Apply ten hallucination operators to every shipped quote and measure gate rejection (plus a fuzzy baseline)."""
    from opportunity_radar.scoring.config import load_scoring
    from opportunity_radar.validation.redteam import redteam_markdown, run_redteam
    from opportunity_radar.verify import load_records

    rep = run_redteam(load_records(), load_scoring())
    _write_report("redteam", rep, redteam_markdown(rep))
    t = rep["totals"]
    typer.echo(
        f"rejected {t['rejected']}/{t['mutations']} hallucinated quotes; false rejections {t['false_rejections']}/{t['genuine']}"
    )


@app.command()
def sensitivity(runs: int = typer.Option(1000), seed: int = typer.Option(42)) -> None:
    """Monte Carlo weight sensitivity of the opportunity ranking."""
    from opportunity_radar.scoring.config import load_scoring
    from opportunity_radar.validation.sensitivity import run_sensitivity, sensitivity_markdown

    rep = run_sensitivity(load_scoring(), runs=runs, seed=seed)
    _write_report("sensitivity", rep, sensitivity_markdown(rep))
    typer.echo(
        f"mean Kendall tau {rep['kendall_tau']['mean']}, mean top-10 retention {rep['top10_retention']['mean']}"
    )


@app.command()
def ablation() -> None:
    """Ranking changes when the semantic witness, size fit or timing is switched off."""
    from opportunity_radar.scoring.config import load_scoring
    from opportunity_radar.scoring.embed import load_scores
    from opportunity_radar.validation.sensitivity import ablation_markdown, run_ablation

    scoring = load_scoring()
    rep = run_ablation(scoring, load_scores(scoring["relevance"]["witness_semantic"]))
    _write_report("ablation", rep, ablation_markdown(rep))


@app.command()
def compare(base: str = typer.Option("1.0.0"), new: str = typer.Option("1.1.0")) -> None:
    """Compare two scoring config versions on the same candidates (rank shifts, selection, AI ablation)."""
    from opportunity_radar.validation.compare import compare_markdown, run_compare

    rep = run_compare(base, new)
    _write_report("config_comparison", rep, compare_markdown(rep))


@app.command()
def validate() -> None:
    """Run red-team, sensitivity, ablation and the config comparison."""
    redteam()
    sensitivity(runs=1000, seed=42)
    ablation()
    compare(base="1.0.0", new="1.1.0")


@app.command()
def docs() -> None:
    """Regenerate the demo script from reports/ and data/; the report and slides PDFs are final and never rebuilt."""
    from opportunity_radar.docs_build import build_all

    typer.echo(json.dumps(build_all(), indent=2))


@app.command()
def package(out_dir: str = typer.Option("dist", help="Output directory")) -> None:
    """Build GIZ2027_Tanish_Shitanshu_ChII.zip from HEAD plus built artifacts, after secret, PII and size checks."""
    from pathlib import Path

    from opportunity_radar.package import PackageError, build

    try:
        typer.echo(json.dumps(build(Path(out_dir)), indent=2))
    except PackageError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from exc


@app.command()
def serve(
    port: int = typer.Option(8000, help="Port to listen on"),
    host: str = typer.Option("127.0.0.1", help="Interface to bind (local only by default)"),
) -> None:
    """Start the radar web app and API."""
    import uvicorn

    from opportunity_radar.api.app import create_app

    typer.echo(f"Global Business Opportunity Radar: http://{host}:{port}")
    uvicorn.run(create_app(), host=host, port=port, log_level="warning")


if __name__ == "__main__":
    app()
