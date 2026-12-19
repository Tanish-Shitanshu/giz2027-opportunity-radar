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


if __name__ == "__main__":
    app()
