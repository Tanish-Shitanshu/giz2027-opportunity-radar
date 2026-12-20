"""Browser tests for the v4 pass: first-load intro, line art and depth layer."""

from __future__ import annotations

import re

import pytest
from playwright.sync_api import Page, expect

pytestmark = pytest.mark.e2e


def test_intro_plays_once_and_skip_works(app_page: Page, base):
    page = app_page
    page.goto(base)
    intro = page.get_by_test_id("intro")
    expect(intro).to_be_visible()
    page.get_by_role("button", name="Skip intro").click()
    expect(intro).to_have_count(0)
    expect(page.locator("[data-testid=scope] .blip")).to_have_count(50)
    page.reload()
    page.locator("[data-testid=scope] .blip").first.wait_for()
    expect(page.get_by_test_id("intro")).to_have_count(0)


def test_intro_ends_by_itself_and_any_key_skips(page: Page, base):
    page.add_init_script("localStorage.setItem('radar.reviewer', 'E2E Reviewer')")
    page.goto(base)
    expect(page.get_by_test_id("intro")).to_be_visible()
    page.keyboard.press("Shift")
    expect(page.get_by_test_id("intro")).to_have_count(0, timeout=1500)


def test_deep_links_never_show_the_intro(app_page: Page, base):
    page = app_page
    page.goto(f"{base}/radar")
    page.wait_for_selector("tr[data-row]")
    expect(page.get_by_test_id("intro")).to_have_count(0)
    page.get_by_role("navigation").get_by_role("link", name="Overview").click()
    expect(page).to_have_url(re.compile(r"/$"))
    page.locator("[data-testid=scope] .blip").first.wait_for()
    expect(page.get_by_test_id("intro")).to_have_count(0)


def test_no_intro_under_reduced_motion_and_line_art_is_static(app_page: Page, base):
    page = app_page
    page.emulate_media(reduced_motion="reduce")
    page.goto(base)
    page.locator("[data-testid=scope] .blip").first.wait_for()
    expect(page.get_by_test_id("intro")).to_have_count(0)
    art = page.locator(".hero-art")
    expect(art).to_have_attribute("aria-hidden", "true")
    assert "draw" not in (art.get_attribute("class") or "")


def _expected_states(base: str) -> dict[str, int]:
    import httpx

    recs = httpx.get(f"{base}/api/export", params={"format": "json", "scope": "deliverable"}).json()[
        "records"
    ]
    out: dict[str, int] = {}
    for r in recs:
        if r["market"] == "DE" and (r["facts"]["location"].get("region") or ""):
            code = r["facts"]["location"]["region"][:3]
            out[code] = out.get(code, 0) + 1
    return out


def test_globe_has_state_level_de_markers_and_one_india_pulse(app_page: Page, base):
    page = app_page
    page.add_init_script("sessionStorage.setItem('radar.intro', '1')")
    page.goto(base)
    section = page.get_by_test_id("two-markets")
    section.scroll_into_view_if_needed()
    markers = page.get_by_test_id("globe-markers")
    expected = _expected_states(base)
    expect(markers.locator("[data-kind=DE-state]")).to_have_count(len(expected))
    got = markers.locator("[data-kind=DE-state]").evaluate_all(
        "els => Object.fromEntries(els.map(e => [e.dataset.code, +e.dataset.count]))"
    )
    assert got == expected and sum(got.values()) == 25
    expect(markers.locator("[data-kind=IN-country]")).to_have_count(1)
    expect(markers).to_contain_text("approximate, state level")
    expect(markers).to_contain_text("25 records · region not published")
    expect(page.locator("footer.footer")).to_contain_text("Globe: cobe (MIT)")


def test_globe_is_a_still_frame_under_reduced_motion(app_page: Page, base):
    page = app_page
    page.emulate_media(reduced_motion="reduce")
    page.goto(base)
    globe = page.get_by_test_id("globe")
    globe.scroll_into_view_if_needed()
    expect(globe).to_have_attribute("data-motion", "still")
    expect(globe).to_have_attribute("data-ready", "true")


def test_arena_summary_matches_the_red_team_values(app_page: Page, base):
    import httpx

    page = app_page
    top = "DE-TED-872708-2026"
    exp = httpx.get(f"{base}/api/redteam/record/{top}").json()
    page.goto(f"{base}/gate-lab?record={top}")
    expect(page.get_by_test_id("gate-verdict")).to_have_attribute("data-verdict", "pass")
    page.get_by_role("button", name="Run all attacks").click()
    expect(page.get_by_test_id("arena-score")).to_have_attribute("data-done", "true", timeout=25000)
    expect(page.get_by_test_id("arena-summary")).to_have_text(
        f"{exp['gate_caught']} of {exp['attacked']} caught. Close-enough matching would have let {exp['fuzzy_accepted']} through."
    )
    expect(page.locator(".a-stamp")).to_have_count(exp["gate_caught"])


def test_p_toggles_present_mode_and_arrows_step_the_tour(app_page: Page, base):
    page = app_page
    page.add_init_script("sessionStorage.setItem('radar.intro', '1')")
    page.goto(f"{base}/radar")
    page.wait_for_selector("tr[data-row]")
    page.locator("body").click(position={"x": 5, "y": 400})
    page.keyboard.press("p")
    expect(page.locator("html")).to_have_attribute("data-present", "on")
    expect(page.get_by_test_id("present-toggle")).to_have_attribute("aria-pressed", "true")
    expect(page.locator(".tb-prov").first).to_be_hidden()
    page.keyboard.press("ArrowRight")
    expect(page.get_by_test_id("tour").locator(".tour-card")).to_have_attribute("data-stop", "1")
    page.keyboard.press("ArrowRight")
    expect(page.get_by_test_id("tour").locator(".tour-card")).to_have_attribute("data-stop", "2")
    page.keyboard.press("Escape")
    expect(page.get_by_test_id("tour")).to_have_count(0)
    page.keyboard.press("p")
    expect(page.locator("html")).not_to_have_attribute("data-present", "on")
    assert not page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
