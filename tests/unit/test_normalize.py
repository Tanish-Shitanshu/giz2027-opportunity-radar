from opportunity_radar.keywords import find_terms, term_in
from opportunity_radar.normalize import html_to_text, normalize


def test_normalize_collapses_whitespace_and_variants():
    assert normalize("  Neubau der\n\tBrücke – „Los 1“ ") == 'Neubau der Brücke - "Los 1"'


def test_normalize_removes_invisible_characters():
    assert normalize("Scha­lung​") == "Schalung"


def test_normalize_is_case_sensitive():
    assert normalize("Ortbeton") != normalize("ortbeton")


def test_html_to_text_keeps_block_breaks():
    assert html_to_text("<p>a</p><p>b&amp;c</p>").split() == ["a", "b&c"]


def test_german_compound_and_english_word_boundaries():
    fam = {"de": ["Schalung"], "en": ["RCC", "dam"]}
    assert find_terms("Schalungsarbeiten für Decken", "f", fam)
    assert not find_terms("according to the damaged accord", "f", fam)
    assert find_terms("RCC check dam", "f", fam)


def test_cladding_is_not_formwork():
    assert not term_in("Holzverschalung der Fassade", "Schalung", ("verschalung", "holzverschalung"))
