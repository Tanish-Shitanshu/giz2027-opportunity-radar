"""Browser tests for the v3 interface: themes, Radix controls, scan log, grid rows, dossier minimap, arena,
histogram morph, reduced motion, accessibility in both themes, overflow at 1366 px, styleguide exclusion."""

from __future__ import annotations

import re
from pathlib import Path

import httpx
import pytest
from playwright.sync_api import Page, expect

pytestmark = pytest.mark.e2e

ROWS = "tr[data-row]"
TOP = "DE-TED-872708-2026"
ROUTES = [
    "/",
    "/radar",
    f"/records/{TOP}",
    "/radar?view=scope",
    "/radar?view=compare",
    f"/gate-lab?record={TOP}",
    "/method",
    "/audit",
    "/no/such/page",
]
WEB = Path(__file__).resolve().parents[2] / "web"
AXE = WEB / "node_modules" / "axe-core" / "axe.min.js"


def test_theme_toggle_persists_and_every_route_renders_in_both_themes(app_page: Page, base):
    page = app_page
    page.goto(base)
    expect(page.locator("html")).to_have_attribute("data-theme", "console")
    console_bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
    page.get_by_test_id("theme-toggle").click()
    expect(page.locator("html")).to_have_attribute("data-theme", "drawing")
    assert page.evaluate("getComputedStyle(document.body).backgroundColor") != console_bg
    page.reload()
    expect(page.locator("html")).to_have_attribute("data-theme", "drawing")
    for theme in ("drawing", "console"):
        page.evaluate(f"localStorage.setItem('radar.theme', '{theme}')")
        for route in ROUTES:
            page.goto(base + route)
            expect(page.locator("html")).to_have_attribute("data-theme", theme)
            expect(page.locator("main h1, main h2").first).to_be_visible()
    page.get_by_test_id("theme-toggle").click()
    expect(page.locator("html")).to_have_attribute("data-theme", "drawing")
    page.get_by_test_id("theme-toggle").click()


def test_radix_controls_are_keyboard_operable(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/radar")
    page.wait_for_selector(ROWS)
    seg = page.get_by_role("combobox", name="Segment", exact=True)
    seg.focus()
    page.keyboard.press("Enter")
    expect(page.get_by_role("listbox")).to_be_visible()
    expect(page.locator("[role=option][data-highlighted]")).to_have_count(1)
    page.keyboard.press("ArrowDown")
    expect(page.locator("[role=option][data-highlighted]")).not_to_have_text("All segments")
    page.keyboard.press("Enter")
    expect(page.get_by_role("listbox")).to_have_count(0)
    expect(page).to_have_url(re.compile("segment="))
    switch = page.get_by_role("switch", name="Show all candidates")
    switch.focus()
    page.keyboard.press("Space")
    expect(page).to_have_url(re.compile("scope=all"))
    expect(switch).to_have_attribute("aria-checked", "true")
    page.wait_for_selector(ROWS)
    switch.focus()
    page.keyboard.press("Space")
    expect(page).not_to_have_url(re.compile("scope=all"))
    page.goto(f"{base}/method")
    slider = page.get_by_role("slider", name="timing")
    before = slider.get_attribute("aria-valuenow")
    slider.focus()
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    expect(slider).not_to_have_attribute("aria-valuenow", before)
    expect(page.get_by_test_id("whatif-changed")).to_be_visible()


def test_scan_log_appends_only_real_record_ids(app_page: Page, base):
    page = app_page
    real = {r["id"] for r in httpx.get(f"{base}/api/records").json()["items"]}
    page.goto(base)
    log = page.get_by_test_id("scan-log")
    expect(log.locator("li[data-id]").first).to_be_visible(timeout=12000)
    page.wait_for_timeout(2500)
    ids = log.locator("li[data-id]").evaluate_all("els => els.map(e => e.dataset.id)")
    assert ids and len(ids) <= 8
    assert set(ids) <= real
    page.get_by_role("button", name="Pause the scan log").click()
    frozen = log.locator("li[data-id]").evaluate_all("els => els.map(e => e.dataset.id)")
    page.wait_for_timeout(1500)
    assert log.locator("li[data-id]").evaluate_all("els => els.map(e => e.dataset.id)") == frozen


def test_grid_row_expands_and_bulk_status_bar_works(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/radar")
    page.wait_for_selector(ROWS)
    first = page.locator(ROWS).first
    rid = first.get_attribute("data-row")
    page.get_by_role("button", name=f"Expand evidence for {rid}").click()
    ev = page.get_by_test_id("row-evidence")
    expect(ev).to_be_visible()
    expect(ev.locator(".ev-bar")).to_have_count(3)
    first.focus()
    page.keyboard.press("Space")
    expect(page.get_by_test_id("row-evidence")).to_have_count(0)
    second = page.locator(ROWS).nth(1).get_attribute("data-row")
    page.get_by_role("checkbox", name=f"Select {rid}").click()
    page.get_by_role("checkbox", name=f"Select {second}").click()
    bar = page.get_by_role("region", name="Bulk actions")
    expect(bar).to_contain_text("2 selected")
    bar.get_by_role("button", name="Mark reviewed").click()
    expect(page.locator(".toast").filter(has_text="2 records marked reviewed")).to_be_visible()
    expect(page.get_by_role("region", name="Bulk actions")).to_have_count(0)
    for r in (rid, second):
        expect(page.get_by_role("combobox", name=f"Status of {r}", exact=True)).to_have_attribute(
            "data-value", "reviewed"
        )
    page.locator(".toast").filter(has_text="2 records marked reviewed").get_by_role(
        "button", name="Undo"
    ).click()
    expect(page.get_by_role("combobox", name=f"Status of {rid}", exact=True)).to_have_attribute(
        "data-value", "new"
    )


def test_dossier_minimap_marks_and_witness_hover(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/records/{TOP}")
    mm = page.get_by_test_id("minimap")
    expect(mm.locator("[data-mark=quote]")).to_have_count(1)
    detail = httpx.get(f"{base}/api/records/{TOP}").json()
    spans = detail["record"]["facts"]["evidence_spans"]
    expect(mm.locator(".mm-mark.span")).to_have_count(len(spans))
    page.get_by_test_id("witness-keyword").hover()
    expect(page.get_by_test_id("quote-context").locator(".span.lit").first).to_be_visible()
    expect(mm.locator(".mm-mark.lit")).to_have_count(1)
    page.keyboard.press("j")
    expect(page).not_to_have_url(re.compile(f"/records/{TOP}"))
    page.keyboard.press("k")
    expect(page).to_have_url(re.compile(f"/records/{TOP}"))


def test_run_all_attacks_arena_matches_the_red_team(app_page: Page, base):
    page = app_page
    expected = httpx.get(f"{base}/api/redteam/record/{TOP}").json()
    page.goto(f"{base}/gate-lab?record={TOP}")
    expect(page.get_by_test_id("gate-verdict")).to_have_attribute("data-verdict", "pass")
    page.get_by_role("button", name="Run all attacks").click()
    score = page.get_by_test_id("arena-score")
    expect(score).to_have_attribute("data-done", "true", timeout=25000)
    assert score.get_attribute("data-attacked") == str(expected["attacked"]) == "10"
    assert score.get_attribute("data-caught") == str(expected["gate_caught"]) == "10"
    assert score.get_attribute("data-fuzzy") == str(expected["fuzzy_accepted"])
    expect(score).to_contain_text(f"Gate caught {expected['gate_caught']}/{expected['attacked']}")


def test_method_histogram_toggle_morphs_and_shows_the_medians(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/method#ch-versioning")
    hist = page.get_by_test_id("witness-histogram")
    hist.scroll_into_view_if_needed()
    expect(hist).to_have_attribute("data-version", "1.1.0")
    expect(hist).to_contain_text("median 0.198")
    heights_new = hist.locator("rect").evaluate_all("rs => rs.map(r => r.getAttribute('height'))")
    page.get_by_role("group", name="Histogram version").get_by_role("button", name="v1.0.0").click()
    expect(hist).to_have_attribute("data-version", "1.0.0")
    expect(hist).to_contain_text("median 0.275")
    page.wait_for_timeout(1200)
    assert hist.locator("rect").evaluate_all("rs => rs.map(r => r.getAttribute('height'))") != heights_new


def test_reduced_motion_runs_no_animations_and_hides_nothing(app_page: Page, base):
    page = app_page
    page.emulate_media(reduced_motion="reduce")
    for route in ("/", "/radar", f"/records/{TOP}", "/method"):
        page.goto(base + route)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(600)
        running = page.evaluate("document.getAnimations().filter(a => a.playState === 'running').length")
        assert running == 0, f"{route}: {running} running animations"
    page.goto(base)
    expect(page.get_by_test_id("how-it-works").locator(".stamp")).to_have_css("opacity", "1")
    expect(page.get_by_test_id("scan-log").locator("li[data-id]")).to_have_count(8)


@pytest.mark.skipif(not AXE.exists(), reason="axe-core not installed (run npm ci in web/)")
def test_axe_clean_in_the_drawing_theme(app_page: Page, base):
    page = app_page
    page.add_init_script("localStorage.setItem('radar.theme', 'drawing')")
    problems = []
    for route in ROUTES:
        page.goto(base + route)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(900)
        page.add_script_tag(path=str(AXE))
        result = page.evaluate(
            "async () => (await axe.run(document, {resultTypes: ['violations']})).violations"
        )
        problems += [
            f"{route}: {v['id']} ({v['impact']}) x{len(v['nodes'])}: {v['nodes'][0]['target']}"
            for v in result
            if v["impact"] in ("serious", "critical")
        ]
    assert not problems, "\n".join(problems)


def test_no_horizontal_overflow_at_1366(page: Page, base):
    page.set_viewport_size({"width": 1366, "height": 768})
    page.add_init_script("localStorage.setItem('radar.reviewer', 'E2E Reviewer')")
    for theme in ("console", "drawing"):
        page.add_init_script(f"localStorage.setItem('radar.theme', '{theme}')")
        for route in ROUTES:
            page.goto(base + route)
            page.wait_for_load_state("networkidle")
            page.wait_for_timeout(400)
            assert not page.evaluate("document.documentElement.scrollWidth > window.innerWidth"), (
                f"{route} overflows at 1366 ({theme})"
            )


def test_styleguide_is_not_in_the_production_build(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/styleguide")
    expect(page.get_by_role("heading", name="This page isn't on the plan.")).to_be_visible()
    built = "\n".join(
        p.read_text(encoding="utf-8", errors="ignore") for p in (WEB / "dist" / "assets").glob("*.js")
    )
    assert "Component kit" not in built and "StyleguidePage" not in built
