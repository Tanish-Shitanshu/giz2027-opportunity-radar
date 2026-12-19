"""Single source of truth for test counts: the JUnit reports written by 'make test' and 'make e2e'.

The interface (/api/overview) and the generated report and slides (docs_build) both read these numbers
from here, so they can never disagree and are never typed by hand.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

from opportunity_radar.settings import REPORTS_DIR

SUITES = {"unit": "unit/API", "e2e": "browser"}


def _suite(path: Path) -> dict[str, int] | None:
    if not path.exists():
        return None
    root = ET.parse(path).getroot()
    suite = root if root.tag == "testsuite" else root.find("testsuite")
    if suite is None:
        return None
    tests, failures, errors, skipped = (
        int(suite.get(k, 0)) for k in ("tests", "failures", "errors", "skipped")
    )
    return {
        "counted": tests - skipped,
        "failed": failures + errors,
        "skipped": skipped,
        "passed": tests - skipped - failures - errors,
    }


def junit_counts(reports_dir: Path = REPORTS_DIR) -> dict[str, Any]:
    """Counted tests exclude skipped ones; 'total' is the number the report and the Overview show."""
    suites = {name: _suite(reports_dir / "tests" / f"{name}.xml") for name in SUITES}
    present = {k: v for k, v in suites.items() if v}
    return {
        "suites": {k: {**v, "label": SUITES[k]} for k, v in present.items()},
        "total": sum(v["counted"] for v in present.values()),
        "failed": sum(v["failed"] for v in present.values()),
        "available": bool(present),
    }
