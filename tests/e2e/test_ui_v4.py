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
