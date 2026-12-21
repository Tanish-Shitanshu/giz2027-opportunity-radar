from __future__ import annotations

import importlib.util
import os
import socket
import threading
import time

import httpx
import pytest
import uvicorn

from opportunity_radar.api.app import WEB_DIST, create_app
from opportunity_radar.store import Store

REVIEWER = "E2E Reviewer"
# Run the browser suite against an already running deployment (the Docker image or the hosted demo) instead of
# an in-process server, e.g. RADAR_E2E_BASE_URL=http://127.0.0.1:8100 pytest -m e2e tests/e2e
EXTERNAL = os.environ.get("RADAR_E2E_BASE_URL", "").rstrip("/")

if importlib.util.find_spec("playwright") is None:
    collect_ignore_glob = ["test_*.py"]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="session")
def server(tmp_path_factory):
    if EXTERNAL:
        httpx.get(f"{EXTERNAL}/api/health", timeout=90).raise_for_status()  # also wakes a sleeping free instance
        yield EXTERNAL
        return
    if not (WEB_DIST / "index.html").exists():
        pytest.skip("web/dist is not built; run 'make web'")
    store = Store(tmp_path_factory.mktemp("db") / "e2e.db")
    app = create_app(store=store)
    port = _free_port()
    srv = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=srv.run, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            if httpx.get(f"{base}/api/health", timeout=1).status_code == 200:
                break
        except httpx.HTTPError:
            time.sleep(0.1)
    yield base
    srv.should_exit = True
    thread.join(timeout=5)


@pytest.fixture
def base(server):
    httpx.post(f"{server}/api/admin/reset-status", params={"confirm": True})
    return server


@pytest.fixture
def browser_context_args(browser_context_args):
    return {**browser_context_args, "viewport": {"width": 1440, "height": 900}, "accept_downloads": True}


@pytest.fixture
def console_errors(page):
    errors: list[str] = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    return errors


@pytest.fixture
def app_page(page, base, console_errors):
    page.add_init_script(f"window.localStorage.setItem('radar.reviewer', '{REVIEWER}')")
    yield page
    unexpected = [e for e in console_errors if "Failed to load resource" not in e]
    assert not unexpected, unexpected
