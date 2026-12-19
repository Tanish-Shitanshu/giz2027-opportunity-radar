"""Browser tests for the v2 interface: Overview, scope, inspection strip, motion, palette, tour, accessibility."""

from __future__ import annotations

import re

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
    expect(page.get_by_label(f"Status of {rid}")).to_have_value("reviewed")
    expect(page.locator(".toast").filter(has_text=f"{rid} marked reviewed")).to_be_visible()
    page.keyboard.press("k")
    expect(page.locator(ROWS).first).to_be_focused()
