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


if __name__ == "__main__":
    app()
