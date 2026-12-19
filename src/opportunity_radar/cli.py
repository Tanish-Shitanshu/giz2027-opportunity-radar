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
