from __future__ import annotations

import csv
import io
import json
import re
from pathlib import Path

import pytest
from playwright.sync_api import Page, expect

pytestmark = pytest.mark.e2e

ROWS = "tr[data-row]"


def count(page: Page) -> int:
    return int(page.get_by_test_id("result-count").locator("strong").inner_text())


def pick(page: Page, label: str, option: str | None = None, index: int | None = None) -> None:
    """Choose an option in a Radix select (the v3 replacement for native <select>)."""
    page.get_by_role("combobox", name=label, exact=True).click()
    listbox = page.get_by_role("listbox")
    if index is not None:
        listbox.get_by_role("option").nth(index).click()
    else:
        listbox.get_by_role("option", name=re.compile("^" + re.escape(option) + r"\s*\d*$")).first.click()
    expect(page.get_by_role("listbox")).to_have_count(0)


def value_of(page: Page, label: str):
    return page.get_by_role("combobox", name=label, exact=True)


def open_radar(page: Page, base: str, query: str = "") -> None:
    page.goto(f"{base}/radar{query}")
    page.wait_for_selector(ROWS)


def test_reviewer_dialog_on_first_launch_and_change_link(page, base, console_errors):
    page.goto(base)
    if page.get_by_test_id("reviewer-name").inner_text() == "Visitor":
        # hosted demo build (VITE_DEFAULT_REVIEWER=Visitor): no blocking dialog, the name can still be changed
        expect(page.get_by_role("dialog")).to_have_count(0)
        page.get_by_role("button", name="change").click()
        page.get_by_label("Reviewer name").fill("")
    dialog = page.get_by_role("dialog", name="Your name (for the review log)")
    expect(dialog).to_be_visible()
    expect(dialog.get_by_role("button", name="Save name")).to_be_disabled()
    page.get_by_label("Reviewer name").fill("Asha Tester")
    dialog.get_by_role("button", name="Save name").click()
    expect(page.get_by_test_id("reviewer-name")).to_have_text("Asha Tester")
    page.get_by_role("button", name="change").click()
    page.get_by_role("dialog").get_by_role("button", name="Cancel").click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.get_by_role("button", name="change").click()
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.reload()
    expect(page.get_by_test_id("reviewer-name")).to_have_text("Asha Tester")
    assert not [e for e in console_errors if "Failed to load resource" not in e]


def test_navigation_titles_and_brand_link(app_page, base):
    page = app_page
    open_radar(page, base)
    expect(page).to_have_title(re.compile("^Radar"))
    for name, title, path in [
        ("Gate Lab", "Gate Lab", "/gate-lab"),
        ("Method", "Method", "/method"),
        ("Data & audit", "Data & audit", "/audit"),
    ]:
        page.get_by_role("navigation").get_by_role("link", name=name).click()
        expect(page).to_have_url(re.compile(path + "$"))
        expect(page).to_have_title(re.compile("^" + re.escape(title)))
        expect(page.get_by_role("navigation").get_by_role("link", name=name)).to_have_class(
            re.compile("active")
        )
    page.get_by_role("link", name="Global Business Opportunity Radar").click()
    expect(page).to_have_url(base + "/")
    page.go_back()
    expect(page).to_have_url(re.compile("/audit$"))


def test_market_segment_search_live_in_url_and_history(app_page, base):
    page = app_page
    open_radar(page, base)
    assert count(page) == 50
    page.get_by_role("group", name="Market").get_by_role("button", name="DE").click()
    expect(page).to_have_url(re.compile("market=DE"))
    assert count(page) == 25
    pick(page, "Segment", "Bridges & tunnels")
    expect(page).to_have_url(re.compile("segment=Bridges"))
    n_seg = count(page)
    assert 0 < n_seg < 25
    page.get_by_label("Search titles, buyers, winners and quotes").fill("Brueckenbau")
    expect(page).to_have_url(re.compile("q=Br"))
    expect(page.locator(f"{ROWS} mark").first).to_be_visible()
    page.reload()
    page.wait_for_selector(ROWS)
    expect(value_of(page, "Segment")).to_have_attribute("data-value", "Bridges & tunnels")
    page.go_back()
    expect(page).not_to_have_url(re.compile("segment="))
    assert count(page) == 25
    page.go_forward()
    expect(page).to_have_url(re.compile("segment="))
    page.get_by_role("button", name=re.compile("Clear all filters")).click()
    assert count(page) == 50


def test_remaining_filters_and_empty_state(app_page, base):
    page = app_page
    open_radar(page, base)
    pick(page, "Stage", "Contract award")
    n_award = count(page)
    assert 0 < n_award < 50
    pick(page, "Demand type", "Indirect")
    assert count(page) == n_award
    pick(page, "Confidence band", "High")
    n_high = count(page)
    pick(page, "Status filter", "New")
    assert count(page) == n_high
    page.get_by_label("Minimum relevance").fill("80")
    page.get_by_label("Minimum opportunity").fill("85")
    assert count(page) <= n_high
    page.get_by_label("Minimum opportunity").fill("100")
    expect(page.get_by_text("No records match these filters.")).to_be_visible()
    page.get_by_role("button", name="Clear filters", exact=True).click()
    assert count(page) == 50
    pick(page, "Demand type", "Direct")
    expect(page.get_by_text("No records match these filters.")).to_be_visible()


def test_sorting_by_column_headers(app_page, base):
    page = app_page
    open_radar(page, base)

    def col(i: int) -> list[float]:
        return [
            float(t)
            for t in page.locator(f"{ROWS} td:nth-child({i})").all_inner_texts()
            if t.strip() not in ("-", "")
        ]

    page.get_by_role("button", name="Relevance").click()
    expect(page).to_have_url(re.compile("sort=relevance"))
    values = col(4)
    assert values == sorted(values, reverse=True)
    page.get_by_role("button", name="Relevance").click()
    expect(page).to_have_url(re.compile("dir=asc"))
    values = col(4)
    assert values == sorted(values)
    for name in (
        "Confidence",
        "Title",
        "Mkt",
        "Segment",
        "Stage",
        "Buyer → Winner",
        "Value",
        "Published",
        "Status",
        "Opportunity",
    ):
        page.get_by_role("columnheader", name=re.compile("^" + re.escape(name))).get_by_role("button").click()
        page.wait_for_selector(ROWS)


def test_drawer_deep_link_prev_next_and_closing(app_page, base):
    page = app_page
    open_radar(page, base, "?market=IN")
    first = page.locator(ROWS).first.get_attribute("data-row")
    second = page.locator(ROWS).nth(1).get_attribute("data-row")
    page.locator(ROWS).first.click()
    expect(page).to_have_url(re.compile(f"/records/{first}\\?market=IN"))
    expect(page.get_by_test_id("quote-context").locator(".hl").first).to_be_visible()
    page.get_by_role("button", name="Next record").click()
    expect(page).to_have_url(re.compile(f"/records/{second}"))
    page.get_by_role("button", name="Previous record").click()
    expect(page).to_have_url(re.compile(f"/records/{first}"))
    page.keyboard.press("Escape")
    expect(page).to_have_url(re.compile(r"/radar\?market=IN$"))
    page.locator(ROWS).first.click()
    page.get_by_role("button", name="Back to radar").click()
    expect(page.get_by_role("dialog", name="Record details")).to_have_count(0)
    page.locator(ROWS).first.click()
    page.go_back()
    expect(page.get_by_role("dialog", name="Record details")).to_have_count(0)
    expect(page).to_have_url(re.compile(r"market=IN"))
    page.goto(f"{base}/records/{second}")
    expect(page.get_by_role("dialog", name="Record details")).to_be_visible()
    page.get_by_role("button", name="Close", exact=True).click()
    expect(page).to_have_url(base + "/radar")


def test_inline_status_with_undo_and_persistence(app_page, base):
    page = app_page
    open_radar(page, base)
    rid = page.locator(ROWS).first.get_attribute("data-row")
    select = value_of(page, f"Status of {rid}")
    pick(page, f"Status of {rid}", "Reviewed")
    toast = page.locator(".toast").filter(has_text=f"{rid} marked reviewed")
    expect(toast).to_be_visible()
    toast.get_by_role("button", name="Undo").click()
    expect(select).to_have_attribute("data-value", "new")
    pick(page, f"Status of {rid}", "Discarded")
    expect(page.locator(".toast").filter(has_text="marked discarded")).to_be_visible()
    page.reload()
    page.wait_for_selector(ROWS)
    expect(value_of(page, f"Status of {rid}")).to_have_attribute("data-value", "discarded")
    pick(page, "Status filter", "Discarded")
    assert count(page) == 1


def test_drawer_status_history_reverify_citation_and_links(app_page, base, context):
    context.grant_permissions(["clipboard-read", "clipboard-write"])
    page = app_page
    open_radar(page, base)
    page.locator(ROWS).first.click()
    drawer = page.get_by_role("dialog", name="Record details")
    drawer.get_by_role("group", name="Status").get_by_role("button", name="Reviewed").click()
    expect(drawer.get_by_role("list", name="Status history")).to_contain_text(
        "new → reviewed by E2E Reviewer"
    )
    page.locator(".toast").get_by_role("button", name="Undo").click()
    expect(drawer.get_by_role("group", name="Status").get_by_role("button", name="New")).to_have_attribute(
        "aria-pressed", "true"
    )
    drawer.get_by_role("button", name="Re-verify offline").click()
    expect(page.get_by_test_id("reverify-result")).to_contain_text("All checks passed")
    page.route(
        "**/reverify?mode=live",
        lambda route: route.fulfill(
            status=503,
            content_type="application/json",
            body=json.dumps(
                {"detail": "Live re-verification failed: the source could not be reached (ConnectError)."}
            ),
        ),
    )
    drawer.get_by_role("button", name="Re-verify live").click()
    expect(drawer.locator(".banner.error")).to_contain_text("could not be reached")
    drawer.get_by_role("button", name="Retry offline").click()
    expect(page.get_by_test_id("reverify-result")).to_contain_text("All checks passed")
    drawer.get_by_role("button", name="Copy citation").click()
    expect(page.locator(".toast").filter(has_text="Citation copied")).to_be_visible()
    clip = page.evaluate("navigator.clipboard.readText()")
    assert "snapshot sha256" in clip and "https://" in clip
    href = drawer.get_by_role("link", name="Open source notice").get_attribute("href")
    assert href.startswith("https://ted.europa.eu/") or href.startswith("https://projects.worldbank.org/")
    drawer.get_by_role("link", name="Test in Gate Lab").click()
    expect(page).to_have_url(re.compile("/gate-lab\\?record="))


def test_csv_and_json_export_match_current_view(app_page, base):
    page = app_page
    open_radar(page, base, "?market=IN&min_r=50&sort=relevance")
    visible = page.locator(ROWS).evaluate_all("rows => rows.map(r => r.dataset.row)")
    with page.expect_download() as dl:
        page.get_by_role("button", name="Export CSV").click()
    text = Path(dl.value.path()).read_text(encoding="utf-8")
    rows = list(csv.DictReader(io.StringIO(text)))
    assert [r["id"] for r in rows] == visible
    assert dl.value.suggested_filename.endswith(f"{len(visible)}records.csv")
    expect(page.locator(".toast").filter(has_text="Exported")).to_be_visible()
    with page.expect_download() as dl:
        page.get_by_role("button", name="Export JSON").click()
    payload = json.loads(Path(dl.value.path()).read_text(encoding="utf-8"))
    assert [r["id"] for r in payload["records"]] == visible
    assert payload["meta"]["config_version"] == "1.1.0"


def test_gate_lab_typing_presets_and_reset(app_page, base):
    page = app_page
    page.goto(f"{base}/gate-lab")
    verdict = page.get_by_test_id("gate-verdict")
    expect(verdict).to_have_attribute("data-verdict", "pass")
    box = page.get_by_label("Fact quote under test")
    box.press("End")
    box.type(" invented")
    expect(verdict).to_have_attribute("data-verdict", "fail")
    page.get_by_role("button", name="Reset to genuine quote").click()
    expect(verdict).to_have_attribute("data-verdict", "pass")
    codes = page.locator("[data-operator]").evaluate_all("els => els.map(e => e.dataset.operator)")
    assert len(codes) == 10
    reset = page.get_by_role("button", name="Reset to genuine quote")
    for code in codes:
        if reset.is_enabled():
            reset.click()
        expect(verdict).to_have_attribute("data-verdict", "pass")
        page.locator(f"[data-operator={code}]").click()
        toast = page.locator(".toast.error")
        if toast.count() and "does not apply" in toast.first.inner_text():
            continue
        expect(verdict).to_have_attribute("data-verdict", "fail")
    expect(page.get_by_test_id("fuzzy-baseline")).to_be_visible()
    pick(page, "Record to test", index=30)
    expect(page).to_have_url(re.compile("record=IN-"))
    expect(verdict).to_have_attribute("data-verdict", "pass")
    page.get_by_role("link", name="Open record").click()
    expect(page.get_by_role("dialog", name="Record details")).to_be_visible()


def test_method_page_formula_config_and_whatif(app_page, base):
    page = app_page
    page.goto(f"{base}/method")
    expect(page.get_by_test_id("formula").locator(".katex").first).to_be_visible()
    expect(page.get_by_test_id("whatif-changed")).to_have_text(
        "0 of 50 records change rank within their market"
    )
    page.get_by_text("Show the YAML file").click()
    expect(page.locator("pre.yaml").first).to_contain_text("version: 1.1.0")
    page.get_by_text("Show the configuration changelog").click()
    expect(page.locator("pre.yaml").nth(1)).to_contain_text("1.1.0 (2026-12-19)")
    page.get_by_role("slider", name="timing").focus()
    page.keyboard.press("End")
    expect(page.get_by_test_id("whatif-changed")).not_to_have_text(
        "0 of 50 records change rank within their market"
    )
    page.get_by_role("button", name="Reset to v1.1.0").click()
    expect(page.get_by_test_id("whatif-changed")).to_have_text(
        "0 of 50 records change rank within their market"
    )
    expect(page.get_by_test_id("sensitivity")).to_be_visible()
    expect(page.get_by_test_id("ablation")).to_be_visible()
    panel = page.get_by_test_id("config-comparison")
    expect(panel).to_contain_text("Config v1.0.0 vs v1.1.0")
    expect(panel).to_contain_text("s_low 0.2")
    expect(panel).to_contain_text("AI ablation under each version")
    expect(page.get_by_test_id("formula")).to_contain_text("0.3602")


def test_audit_actions(app_page, base):
    page = app_page
    open_radar(page, base)
    rid = page.locator(ROWS).first.get_attribute("data-row")
    pick(page, f"Status of {rid}", "Reviewed")
    expect(page.locator(".toast").filter(has_text="marked reviewed")).to_be_visible()
    page.get_by_role("navigation").get_by_role("link", name="Data & audit").click()
    expect(page.get_by_test_id("audit-log")).to_contain_text(rid)
    page.get_by_label("Filter audit log").fill("nothing-matches")
    expect(page.get_by_text("No log entries match this filter.")).to_be_visible()
    page.get_by_role("button", name="Clear filter").click()
    expect(page.get_by_test_id("audit-log")).to_contain_text("E2E Reviewer")
    page.get_by_role("button", name="Run verification now").click()
    expect(page.get_by_test_id("verify-summary")).to_contain_text("50 of 50 records passed")
    with page.expect_download() as dl:
        page.get_by_role("button", name="Download audit log (CSV)").click()
    assert rid in Path(dl.value.path()).read_text(encoding="utf-8")
    page.get_by_role("button", name="Reset statuses for demo").click()
    page.get_by_role("dialog").get_by_role("button", name="Cancel").click()
    expect(page.get_by_test_id("audit-log")).to_contain_text(rid)
    page.get_by_role("button", name="Reset statuses for demo").click()
    page.get_by_role("dialog").get_by_role("button", name="Reset statuses").click()
    expect(page.locator(".toast").filter(has_text="Reset 1 statuses")).to_be_visible()
    expect(page.get_by_text("No status changes yet.")).to_be_visible()
    page.get_by_role("link", name="Go to the radar").click()
    expect(page).to_have_url(base + "/radar")
    page.goto(f"{base}/audit")
    page.get_by_test_id("gate-stats").locator("summary").filter(has_text="G3").click()
    expect(page.get_by_test_id("gate-stats").locator("details[open] a").first).to_be_visible()
    page.get_by_test_id("gate-stats").locator("details[open] a").first.click()
    expect(page.get_by_role("dialog", name="Record details")).to_contain_text("Gate rejected")


def test_all_candidates_toggle_and_pagination(app_page, base):
    page = app_page
    open_radar(page, base)
    page.get_by_label("Show all candidates").check()
    expect(page).to_have_url(re.compile("scope=all"))
    page.wait_for_selector(ROWS)
    assert count(page) > 4000
    page.goto(f"{base}/?scope=all&page=999")
    page.wait_for_selector(ROWS)
    expect(page.locator(".chip.rejected").first).to_be_visible()
    page.goto(f"{base}/?scope=all")
    page.wait_for_selector(ROWS)
    page.get_by_role("button", name="Next page").click()
    expect(page).to_have_url(re.compile("page=2"))
    expect(page.get_by_text(re.compile("Page 2 of"))).to_be_visible()
    page.get_by_role("button", name="Previous page").click()
    expect(page.get_by_text(re.compile("Page 1 of"))).to_be_visible()
    page.get_by_label("Show all candidates").uncheck()
    page.wait_for_selector(ROWS)
    assert count(page) == 50


def test_keyboard_shortcuts(app_page, base):
    page = app_page
    open_radar(page, base)
    page.locator("body").click(position={"x": 5, "y": 300})
    page.keyboard.press("/")
    expect(page.get_by_label("Search titles, buyers, winners and quotes")).to_be_focused()
    page.locator(ROWS).first.focus()
    page.keyboard.press("ArrowDown")
    second = page.locator(ROWS).nth(1)
    expect(second).to_be_focused()
    page.keyboard.press("Enter")
    expect(page).to_have_url(re.compile(f"/records/{second.get_attribute('data-row')}"))
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog", name="Record details")).to_have_count(0)


def test_not_found_page_and_unknown_record(app_page, base):
    page = app_page
    page.goto(f"{base}/no/such/page")
    expect(page.get_by_role("heading", name="This page isn't on the plan.")).to_be_visible()
    expect(page).to_have_title(re.compile("^Page not found"))
    page.get_by_role("link", name="Open the radar").click()
    expect(page).to_have_url(base + "/radar")
    page.go_back()
    page.get_by_role("link", name="Go to the Overview").click()
    expect(page).to_have_url(base + "/")
    page.goto(f"{base}/records/DE-TED-000000-2026")
    expect(page.get_by_role("alert")).to_contain_text("No record or candidate with id")
    page.get_by_role("button", name="Retry").click()
    expect(page.get_by_role("alert")).to_contain_text("No record or candidate with id")


def test_api_unreachable_shows_message_and_retry(app_page, base):
    page = app_page
    page.route("**/api/records?*", lambda route: route.abort())
    page.goto(f"{base}/radar")
    expect(page.get_by_role("alert")).to_contain_text("not reachable")
    page.unroute("**/api/records?*")
    page.get_by_role("button", name="Retry").click()
    page.wait_for_selector(ROWS)
    assert count(page) == 50
