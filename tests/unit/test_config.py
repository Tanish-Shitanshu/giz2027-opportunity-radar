from __future__ import annotations

import copy
import json
import shutil

import pytest
import yaml

from opportunity_radar.scoring import config as cfgmod
from opportunity_radar.scoring.config import ConfigError, load_scoring, validate
from opportunity_radar.settings import CONFIG_DIR


def raw_config() -> dict:
    return yaml.safe_load((CONFIG_DIR / "scoring" / "v1.0.0.yaml").read_text(encoding="utf-8"))


def test_released_configs_load_and_are_locked():
    old, new = load_scoring("1.0.0"), load_scoring()
    assert old["version"] == "1.0.0" and new["version"] == cfgmod.DEFAULT_VERSION == "1.1.0"
    assert len({old["_sha256"], new["_sha256"]}) == 2


def test_v1_1_changes_only_the_semantic_mapping():
    from opportunity_radar.validation.compare import config_diff

    keys = {d["key"] for d in config_diff(load_scoring("1.0.0"), load_scoring("1.1.0"))}
    assert keys == {"version", "relevance.witness_semantic.s_low", "relevance.witness_semantic.s_high"}


def test_v1_1_anchors_are_corpus_percentiles():
    import numpy as np

    scores = json.loads((CONFIG_DIR.parent / "data" / "semantic_scores.json").read_text(encoding="utf-8"))[
        "scores"
    ]
    values = np.array(list(scores.values()))
    sem = load_scoring("1.1.0")["relevance"]["witness_semantic"]
    assert sem["s_low"] == round(float(np.percentile(values, 10)), 4)
    assert sem["s_high"] == round(float(np.percentile(values, 90)), 4)
    assert sem["cap"] == load_scoring("1.0.0")["relevance"]["witness_semantic"]["cap"] == 0.40


def test_inverted_semantic_mapping_rejected():
    cfg = raw_config()
    cfg["relevance"]["witness_semantic"]["s_low"] = 0.7
    with pytest.raises(ConfigError, match="s_low < s_high"):
        validate(cfg)


def test_missing_section_rejected():
    cfg = raw_config()
    del cfg["confidence"]
    with pytest.raises(ConfigError, match="missing"):
        validate(cfg)


def test_exponents_must_sum_to_one():
    cfg = raw_config()
    assert sum(cfg["opportunity"]["exponents"].values()) == pytest.approx(1.0)
    cfg["opportunity"]["exponents"]["timing"] = 0.40
    with pytest.raises(ConfigError, match="exponents"):
        validate(cfg)


def test_coverage_weights_must_sum_to_one():
    cfg = raw_config()
    assert sum(cfg["confidence"]["coverage_weights"].values()) == pytest.approx(1.0)
    cfg["confidence"]["coverage_weights"]["value"] = 0.30
    with pytest.raises(ConfigError, match="coverage"):
        validate(cfg)


def test_weights_must_be_in_unit_interval():
    cfg = copy.deepcopy(raw_config())
    cfg["relevance"]["witness_keyword"]["families"]["formwork"]["weight"] = 1.2
    with pytest.raises(ConfigError, match="outside"):
        validate(cfg)


def test_edited_config_gets_new_hash_and_is_refused(tmp_path, monkeypatch):
    scoring_dir = tmp_path / "scoring"
    shutil.copytree(CONFIG_DIR / "scoring", scoring_dir)
    monkeypatch.setattr(cfgmod, "SCORING_DIR", scoring_dir)
    monkeypatch.setattr(cfgmod, "LOCK_PATH", scoring_dir / "LOCK.json")
    original = load_scoring("1.0.0")["_sha256"]
    path = scoring_dir / "v1.0.0.yaml"
    path.write_text(
        path.read_text(encoding="utf-8").replace("min_relevance: 40", "min_relevance: 35"), encoding="utf-8"
    )
    assert cfgmod.file_sha256(path) != original
    with pytest.raises(ConfigError, match="does not match locked hash"):
        load_scoring("1.0.0")


def test_version_must_match_file_name(tmp_path, monkeypatch):
    scoring_dir = tmp_path / "scoring"
    scoring_dir.mkdir()
    text = (
        (CONFIG_DIR / "scoring" / "v1.0.0.yaml")
        .read_text(encoding="utf-8")
        .replace("version: 1.0.0", "version: 1.0.1")
    )
    (scoring_dir / "v1.0.0.yaml").write_text(text, encoding="utf-8")
    monkeypatch.setattr(cfgmod, "SCORING_DIR", scoring_dir)
    with pytest.raises(ConfigError, match="does not match file name"):
        load_scoring("1.0.0", enforce_lock=False)


def test_every_configured_cpv_prefix_exists_in_official_vocabulary():
    reference = json.loads((CONFIG_DIR / "cpv_2008_reference.json").read_text(encoding="utf-8"))["labels_en"]
    cfg = raw_config()
    prefixes = [
        p for row in cfg["relevance"]["witness_category"]["cpv_weights"].values() for p in row["prefixes"]
    ]
    prefixes += [
        p for row in cfg["relevance"]["penalties"].values() for p in row["cpv_prefixes"] if p.startswith("45")
    ]
    for prefix in prefixes:
        assert any(code.startswith(prefix) for code in reference), prefix
