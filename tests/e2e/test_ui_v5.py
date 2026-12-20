"""Browser tests for the v5 pass: interactive G1-G10 check cards."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from playwright.sync_api import Page, expect

pytestmark = pytest.mark.e2e

RID = "DE-TED-872708-2026"
AXE = Path(__file__).resolve().parents[2] / "web" / "node_modules" / "axe-core" / "axe.min.js"
CODES = [
    "G1_SOURCE_ALLOWLIST",
    "G2_SNAPSHOT_INTEGRITY",
    "G3_QUOTE_PRESENT",
    "G4_QUOTE_LENGTH",
    "G5_QUOTE_UNEDITED",
    "G6_QUOTE_NO_PII",
    "G7_DATE_IN_WINDOW",
    "G8_FIELD_GROUNDING",
    "G9_EVIDENCE_BINDING",
    "G10_URL_REACHABLE",
]


def _record(page: Page, base: str) -> dict:
    return page.request.get(f"{base}/api/records/{RID}").json()["record"]


def _open_dossier(page: Page, base: str):
    page.add_init_script("localStorage.setItem('radar.reduceMotion', '1')")
    page.goto(f"{base}/records/{RID}")
    strip = page.get_by_test_id("inspection")
    expect(strip.locator(".insp-cell.pass")).to_have_count(10)
    return strip


def test_every_inspection_cell_opens_its_card_with_real_values(app_page: Page, base):
    page = app_page
    rec = _record(page, base)
    strip = _open_dossier(page, base)
    card = page.get_by_test_id("check-card")
    for i, code in enumerate(CODES):
        cell = strip.locator(".insp-cell").nth(i)
        expect(cell).to_have_attribute("aria-haspopup", "dialog")
        cell.click()
        expect(card).to_have_attribute("data-code", code)
        expect(cell).to_have_attribute("aria-expanded", "true")
        expect(card.get_by_test_id("cc-stamp")).to_have_text("PASS")
        expect(card).to_contain_text(f"reason code {code}")
        expect(card.get_by_test_id("cc-compared")).not_to_be_empty()
        expect(card).to_be_focused()
        page.keyboard.press("Escape")
        expect(card).to_have_count(0)
    # G3: the offsets are the record's own fact-quote offsets
    strip.locator(".insp-cell").nth(2).click()
    q = rec["facts"]["fact_quote"]
    expect(card.get_by_test_id("cc-offsets")).to_have_text(f"{q['char_start']}–{q['char_end']}")
    expect(card.locator("mark.cc-sweep")).to_have_text(q["text"])
    expect(card).to_be_focused()
    page.keyboard.press("Escape")
    expect(card).to_have_count(0)
    # G8: every fact field is listed with a tick, and the buyer has a real offset
    strip.locator(".insp-cell").nth(7).click()
    table = card.get_by_test_id("cc-fields")
    expect(table.locator("tr[data-field=buyer] td").nth(1)).to_have_text(rec["facts"]["buyer"])
    expect(table.locator("tr[data-field=buyer] td").nth(2)).to_have_text(re.compile(r"^\d+$"))
    expect(table.locator("tr[data-field='winners[0]'] td").nth(1)).to_have_text(rec["facts"]["winners"][0])
    expect(table.locator("td.cc-tick.n")).to_have_count(0)


def test_arrows_step_escape_closes_and_focus_returns(app_page: Page, base):
    page = app_page
    strip = _open_dossier(page, base)
    card = page.get_by_test_id("check-card")
    cell = strip.locator(".insp-cell").nth(0)
    cell.click()
    expect(card).to_have_attribute("data-code", "G1_SOURCE_ALLOWLIST")
    expect(card).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(card).to_have_attribute("data-code", "G2_SNAPSHOT_INTEGRITY")
    expect(strip.locator(".insp-cell").nth(1)).to_have_attribute("aria-expanded", "true")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowLeft")
    expect(card).to_have_attribute("data-code", "G10_URL_REACHABLE")
    card.get_by_role("button", name="Next check").click()
    expect(card).to_have_attribute("data-code", "G1_SOURCE_ALLOWLIST")
    page.keyboard.press("Escape")
    expect(card).to_have_count(0)
    expect(cell).to_be_focused()
    expect(cell).to_have_attribute("aria-expanded", "false")
    # Esc closed only the card, not the dossier
    expect(page.get_by_test_id("inspection")).to_be_visible()


def test_overview_and_gate_lab_cells_open_cards(app_page: Page, base):
    page = app_page
    page.add_init_script("localStorage.setItem('radar.reduceMotion', '1')")
    page.goto(base)
    cell = page.locator("button.tick-cell[data-card-cell=G8_FIELD_GROUNDING]")
    cell.scroll_into_view_if_needed()
    cell.click()
    card = page.get_by_test_id("check-card")
    expect(card).to_have_attribute("data-code", "G8_FIELD_GROUNDING")
    expect(card.get_by_test_id("cc-fields").locator("tbody tr").first).to_be_visible()
    expect(card).to_be_focused()
    page.keyboard.press("Escape")
    expect(cell).to_be_focused()

    page.goto(f"{base}/gate-lab?record={RID}")
    rows = page.get_by_test_id("gate-checklist")
    expect(rows.locator("li[data-state=pass]")).to_have_count(10)
    rows.locator("button[data-card-cell=G3_QUOTE_PRESENT]").click()
    expect(card).to_have_attribute("data-code", "G3_QUOTE_PRESENT")
    rec_q = _record(page, base)["facts"]["fact_quote"]
    expect(card.get_by_test_id("cc-offsets")).to_have_text(f"{rec_q['char_start']}–{rec_q['char_end']}")
    expect(card).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(card).to_have_attribute("data-code", "G4_QUOTE_LENGTH")
    page.keyboard.press("Escape")
    expect(card).to_have_count(0)


@pytest.mark.skipif(not AXE.exists(), reason="axe-core not installed (run npm ci in web/)")
@pytest.mark.parametrize("theme", ["console", "drawing"])
def test_axe_clean_with_a_card_open(app_page: Page, base, theme):
    page = app_page
    page.add_init_script(f"localStorage.setItem('radar.theme', '{theme}')")
    strip = _open_dossier(page, base)
    strip.locator(".insp-cell").nth(7).click()
    expect(page.get_by_test_id("check-card").get_by_test_id("cc-fields")).to_be_visible()
    page.wait_for_timeout(400)
    page.add_script_tag(path=str(AXE))
    result = page.evaluate("async () => (await axe.run(document, {resultTypes: ['violations']})).violations")
    problems = [f"{v['id']} ({v['impact']}) x{len(v['nodes'])}: {v['nodes'][0]['target']}" for v in result if v["impact"] in ("serious", "critical")]
    assert not problems, "\n".join(problems)


def test_market_cards_list_the_real_top_three_and_open_them(app_page: Page, base):
    page = app_page
    page.add_init_script("localStorage.setItem('radar.reduceMotion', '1'); sessionStorage.setItem('radar.intro', '1')")
    items = page.request.get(f"{base}/api/records").json()["items"]
    page.goto(base)
    for m in ("DE", "IN"):
        top = sorted([r for r in items if r["market"] == m and r["opportunity"] is not None], key=lambda r: -r["opportunity"])[:3]
        rows = page.get_by_test_id(f"market-top-{m}").locator("button")
        expect(rows).to_have_count(3)
        for i, r in enumerate(top):
            expect(rows.nth(i)).to_have_attribute("data-id", r["id"])
            expect(rows.nth(i).locator(".mt-o")).to_have_text(f"{r['opportunity']:.1f}")
        expect(page.get_by_test_id(f"swarm-{m}").locator("circle.swarm-dot.enc")).to_have_count(25)
    first = page.get_by_test_id("market-top-DE").locator("button").first
    rid = first.get_attribute("data-id")
    first.click()
    expect(page).to_have_url(re.compile(rf"/records/{rid}$"))
