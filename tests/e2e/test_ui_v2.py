"""Browser tests for the v2 interface: Overview, scope, inspection strip, motion, palette, tour, accessibility."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from playwright.sync_api import Page, expect

pytestmark = pytest.mark.e2e

ROWS = "tr[data-row]"


def test_overview_scope_renders_50_blips_and_opens_a_record(app_page: Page, base):
    page = app_page
    page.goto(base)
    expect(page).to_have_title(re.compile("^Overview"))
    blips = page.locator("[data-testid=scope] .blip")
    expect(blips).to_have_count(50)
    rid = blips.nth(3).get_attribute("data-id")
    blips.nth(3).click()
    expect(page).to_have_url(re.compile(f"/records/{rid}$"))
    expect(page.get_by_role("dialog", name="Record details")).to_contain_text(rid)
    page.keyboard.press("Escape")
    expect(page).to_have_url(base + "/")
    for testid in ("kpi-cand", "kpi-ver", "kpi-rt", "kpi-fz", "kpi-tau", "kpi-tests"):
        expect(page.get_by_test_id(testid)).to_be_visible()
    expect(page.get_by_test_id("funnel")).to_contain_text("5,906")


def test_old_radar_links_redirect_with_filters_intact(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/?market=DE&sort=relevance")
    expect(page).to_have_url(re.compile(r"/radar\?market=DE&sort=relevance$"))
    page.wait_for_selector(ROWS)
    assert int(page.get_by_test_id("result-count").locator("strong").inner_text()) == 25
    assert set(page.locator(f"{ROWS} .mk").all_inner_texts()) == {"DE"}


def test_sorting_reorders_rows_and_records_still_open(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/radar")
    page.wait_for_selector(ROWS)
    before = page.locator(ROWS).evaluate_all("rs => rs.map(r => r.dataset.row)")
    page.get_by_role("button", name="Relevance").click()
    expect(page).to_have_url(re.compile("sort=relevance"))
    after = page.locator(ROWS).evaluate_all("rs => rs.map(r => r.dataset.row)")
    assert sorted(before) == sorted(after) and before != after
    target = page.locator(ROWS).nth(4)
    rid = target.get_attribute("data-row")
    target.click()
    drawer = page.get_by_role("dialog", name="Record details")
    expect(drawer).to_contain_text(rid)
    expect(page).to_have_url(re.compile(f"/records/{rid}\\?sort=relevance"))


def test_record_inspection_strip_shows_ten_passed_checks(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/radar")
    page.locator(ROWS).first.click()
    strip = page.get_by_test_id("inspection")
    expect(strip.locator(".insp-cell.pass")).to_have_count(10)
    expect(page.get_by_test_id("inspection-stamp")).to_contain_text("Verified")
    strip.locator(".insp-cell").nth(2).click()
    expect(strip.locator(".insp-detail")).to_contain_text("G3_QUOTE_PRESENT")


def test_hovering_keyword_witness_highlights_its_evidence_span(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/radar")
    page.locator(ROWS).first.click()
    viewer = page.get_by_test_id("quote-context")
    expect(viewer.locator(".hl").first).to_be_visible()
    expect(viewer.locator(".span.lit")).to_have_count(0)
    page.get_by_test_id("witness-keyword").hover()
    expect(viewer.locator(".span.lit").first).to_be_visible()
    page.mouse.move(5, 5)
    expect(viewer.locator(".span.lit")).to_have_count(0)


def test_reduced_motion_freezes_sweep_and_shows_content_at_once(app_page: Page, base):
    page = app_page
    page.emulate_media(reduced_motion="reduce")
    page.goto(base)
    svg = page.locator("[data-testid=scope] svg")
    expect(svg).to_have_attribute("data-animating", "false")
    assert page.evaluate("getComputedStyle(document.querySelector('.sweep')).animationName") == "none"
    expect(page.get_by_test_id("kpi-rt").locator(".sr-only")).to_have_text("463/463")
    assert page.get_by_test_id("kpi-rt").locator("[aria-hidden=true]").inner_text() == "463/463"
    page.get_by_test_id("how-it-works").scroll_into_view_if_needed()
    expect(page.get_by_test_id("how-it-works").locator(".stamp")).to_have_css("opacity", "1")


def test_header_reduce_motion_toggle_persists(app_page: Page, base):
    page = app_page
    page.goto(base)
    svg = page.locator("[data-testid=scope] svg")
    expect(svg).to_have_attribute("data-animating", "true")
    toggle = page.get_by_role("button", name="Reduce motion")
    toggle.click()
    expect(toggle).to_have_attribute("aria-pressed", "true")
    expect(svg).to_have_attribute("data-animating", "false")
    page.reload()
    expect(page.locator("[data-testid=scope] svg")).to_have_attribute("data-animating", "false")
    page.get_by_role("button", name="Reduce motion").click()
    expect(page.locator("[data-testid=scope] svg")).to_have_attribute("data-animating", "true")


def test_radar_scope_and_compare_views_follow_filters(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/radar?market=IN")
    page.wait_for_selector(ROWS)
    page.get_by_role("group", name="View").get_by_role("button", name="Scope").click()
    expect(page).to_have_url(re.compile("view=scope"))
    view = page.get_by_test_id("scope-view")
    expect(view.locator(".blip")).to_have_count(50)
    expect(view.locator(".blip.dim")).to_have_count(25)
    page.get_by_role("group", name="View").get_by_role("button", name="Compare").click()
    compare = page.get_by_test_id("compare-view")
    expect(compare.get_by_role("region", name="IN ranked").locator("li")).to_have_count(25)
    expect(compare.get_by_role("region", name="DE ranked")).to_contain_text(
        "No records in this market match."
    )
    page.get_by_role("group", name="View").get_by_role("button", name="Table").click()
    page.wait_for_selector(ROWS)


def test_keyboard_j_k_and_status_cycle(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/radar")
    page.wait_for_selector(ROWS)
    page.locator(ROWS).first.focus()
    page.keyboard.press("j")
    second = page.locator(ROWS).nth(1)
    expect(second).to_be_focused()
    rid = second.get_attribute("data-row")
    page.keyboard.press("s")
    expect(page.get_by_role("combobox", name=f"Status of {rid}", exact=True)).to_have_attribute(
        "data-value", "reviewed"
    )
    expect(page.locator(".toast").filter(has_text=f"{rid} marked reviewed")).to_be_visible()
    page.keyboard.press("k")
    expect(page.locator(ROWS).first).to_be_focused()


TOP = "DE-TED-872708-2026"


def test_gate_lab_one_character_attack_fails_g3_with_one_changed_character(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/gate-lab?record={TOP}")
    verdict = page.get_by_test_id("gate-verdict")
    expect(verdict).to_have_attribute("data-verdict", "pass")
    page.locator("[data-operator=char_substitution]").click()
    expect(page.get_by_label("Fact quote under test")).to_have_value(re.compile("WU-Eeton"))
    expect(verdict).to_have_attribute("data-verdict", "fail")
    rows = page.get_by_test_id("gate-checklist")
    expect(rows.locator("li[data-code=G3_QUOTE_PRESENT]")).to_have_attribute("data-state", "fail")
    assert rows.locator("li[data-state=fail]").count() == 1
    diff = page.get_by_test_id("chardiff")
    expect(diff).to_have_attribute("data-changed", "1")
    expect(diff.locator("[data-diff=changed]")).to_have_text("E")
    expect(page.get_by_test_id("fuzzy-baseline")).to_contain_text("would ACCEPT")


def test_gate_lab_genuine_quote_passes_all_ten_checks(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/gate-lab?record={TOP}&attack=char_substitution")
    verdict = page.get_by_test_id("gate-verdict")
    expect(verdict).to_have_attribute("data-verdict", "fail")
    page.get_by_role("button", name="Reset to genuine quote").click()
    expect(verdict).to_have_attribute("data-verdict", "pass")
    expect(page.get_by_test_id("gate-checklist").locator("li[data-state=pass]")).to_have_count(10)
    expect(page.get_by_test_id("chardiff")).to_have_attribute("data-changed", "0")


def test_command_palette_finds_record_by_buyer(app_page: Page, base):
    page = app_page
    page.goto(base)
    page.locator("[data-testid=scope] .blip").first.wait_for()
    page.keyboard.press("Control+k")
    dialog = page.get_by_role("dialog", name="Command palette")
    expect(dialog).to_be_visible()
    dialog.get_by_role("combobox").fill("Staatliches Bauamt Bayreuth")
    first = dialog.get_by_role("option").filter(has_text="Bayreuth").first
    expect(first).to_be_visible()
    page.keyboard.press("Enter")
    expect(page).to_have_url(re.compile(f"/records/{TOP}$"))
    expect(page.get_by_role("dialog", name="Record details")).to_contain_text("Staatliches Bauamt Bayreuth")
    page.keyboard.press("Control+k")
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog", name="Command palette")).to_have_count(0)


def test_method_whatif_slider_reorders_and_reset_restores(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/method")
    lst = page.get_by_test_id("whatif-DE")
    expect(lst.locator("li")).to_have_count(25)
    order = lambda: lst.locator("li").evaluate_all("els => els.map(e => e.dataset.id)")  # noqa: E731
    original = order()
    page.get_by_role("slider", name="timing").focus()
    page.keyboard.press("End")
    page.get_by_role("slider", name="size fit").focus()
    page.keyboard.press("Home")
    expect(page.get_by_test_id("whatif-changed")).not_to_have_text(
        "0 of 50 records change rank within their market"
    )
    assert order() != original
    page.get_by_role("button", name="Reset to v1.1.0").click()
    expect(page.get_by_test_id("whatif-changed")).to_have_text(
        "0 of 50 records change rank within their market"
    )
    assert order() == original
    expect(page.get_by_test_id("noisy-or-r")).to_have_text("95.2")


def test_audit_verification_grid_fills_to_fifty(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/audit?band=privacy")
    expect(page.get_by_test_id("band-detail")).to_contain_text("1,273")
    page.get_by_role("button", name="Run verification now").click()
    expect(page.get_by_test_id("verify-summary")).to_contain_text("50 of 50 records passed")
    expect(page.get_by_test_id("verify-grid").locator("span.pass")).to_have_count(50)


def test_tour_runs_through_seven_stops_and_escape_closes(app_page: Page, base):
    page = app_page
    page.goto(base)
    page.get_by_role("button", name="Start the guided tour").click()
    tour = page.get_by_test_id("tour")
    for stop in range(1, 8):
        card = tour.locator(".tour-card")
        expect(card).to_have_attribute("data-stop", str(stop))
        expect(tour.locator(".tour-hole")).to_have_css("width", re.compile(r"^[1-9]\d*(\.\d+)?px$"))
        if stop < 7:
            page.keyboard.press("ArrowRight")
    expect(page).to_have_url(re.compile("/method$"))
    page.keyboard.press("ArrowLeft")
    expect(tour.locator(".tour-card")).to_have_attribute("data-stop", "6")
    page.keyboard.press("Escape")
    expect(page.get_by_test_id("tour")).to_have_count(0)


AXE = Path(__file__).resolve().parents[2] / "web" / "node_modules" / "axe-core" / "axe.min.js"


@pytest.mark.skipif(not AXE.exists(), reason="axe-core not installed (run npm ci in web/)")
def test_axe_finds_no_serious_or_critical_violations(app_page: Page, base):
    page = app_page
    routes = [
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
    problems = []
    for route in routes:
        page.goto(base + route)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(900)
        page.add_script_tag(path=str(AXE))
        result = page.evaluate(
            "async () => (await axe.run(document, {resultTypes: ['violations']})).violations"
        )
        for v in result:
            if v["impact"] in ("serious", "critical"):
                problems.append(
                    f"{route}: {v['id']} ({v['impact']}) x{len(v['nodes'])}: {v['nodes'][0]['target']}"
                )
    assert not problems, "\n".join(problems)


def test_overview_test_kpi_matches_the_junit_reports(app_page: Page, base):
    from opportunity_radar.testcounts import junit_counts

    page = app_page
    page.goto(base)
    expected = junit_counts()
    kpi = page.get_by_test_id("kpi-tests")
    expect(kpi.locator(".sr-only").first).to_have_text(f"{expected['total']:,}")
    for suite in expected["suites"].values():
        expect(kpi).to_contain_text(f"{suite['counted']} {suite['label']}")


def test_overview_gate_kpi_matches_the_funnel_and_explains_scored(app_page: Page, base):
    import httpx

    page = app_page
    o = httpx.get(f"{base}/api/overview").json()
    page.goto(base)
    kpi = page.get_by_test_id("kpi-cand")
    expect(kpi).to_contain_text(f"{o['gate_passed']:,} passed")
    expect(page.get_by_test_id("funnel")).to_contain_text(f"{o['gate_passed']:,}")
    title = kpi.get_attribute("title")
    assert (
        f"{o['scored']:,} notices received scores" in title
        and f"{o['gate_passed']:,} passed the gate" in title
    )


def test_method_slope_chart_lines_end_at_their_real_new_rank(app_page: Page, base):
    import json

    page = app_page
    page.goto(f"{base}/method")
    chart = page.get_by_test_id("slope-chart")
    chart.scroll_into_view_if_needed()
    info = chart.evaluate(
        """s => ({
            width: s.viewBox.baseVal.width,
            right: [...s.querySelectorAll('[data-axis=right]')].map(t => { const b = t.getBBox(); return [b.x, b.x + b.width]; }),
            lines: [...s.querySelectorAll('line.slope-line')].map(l => ({
                id: l.dataset.id, market: l.closest('[data-market]').dataset.market,
                base: l.dataset.rankBase, next: l.dataset.rankNew,
                y1: +l.getAttribute('y1'), y2: +l.getAttribute('y2') })),
        })"""
    )
    assert len(info["right"]) == 2 and all(a >= 0 and b <= info["width"] for a, b in info["right"])
    for market in ("DE", "IN"):
        lines = [x for x in info["lines"] if x["market"] == market and x["next"]]
        by_rank = sorted(lines, key=lambda x: int(x["next"]))
        ys = [x["y2"] for x in by_rank]
        assert ys == sorted(ys) and len(set(ys)) == len(ys), "end points must follow the new ranks"
    report = json.loads(
        (Path(__file__).resolve().parents[2] / "reports" / "config_comparison.json").read_text()
    )
    for m in report["rank_shift_of_kept"]["biggest"]:
        line = next(x for x in info["lines"] if x["id"] == m["id"])
        assert (int(line["base"]), int(line["next"])) == (m["rank_v1_0"], m["rank_v1_1"])
        assert line["y1"] != line["y2"]


def test_audit_hides_no_op_reset_runs(app_page: Page, base):
    import httpx

    httpx.post(f"{base}/api/admin/reset-status", params={"confirm": True})  # clears nothing: a no-op run
    page = app_page
    page.goto(f"{base}/audit")
    expect(page.get_by_test_id("audit-log")).to_be_visible()
    expect(page.get_by_text("reset-status cleared 0")).to_have_count(0)
