"""Load and validate a versioned scoring configuration.

Each published version is pinned by SHA-256 in ``config/scoring/LOCK.json``. Editing a released file in place
changes its hash and the loader refuses it, so any change to weights requires a new version file.
"""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

import yaml

from opportunity_radar.settings import CONFIG_DIR

SCORING_DIR = CONFIG_DIR / "scoring"
LOCK_PATH = SCORING_DIR / "LOCK.json"
DEFAULT_VERSION = "1.1.0"


class ConfigError(ValueError):
    pass


def file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _weights(node: Any, path: str = "") -> list[tuple[str, float]]:
    found: list[tuple[str, float]] = []
    if isinstance(node, dict):
        for key, val in node.items():
            sub = f"{path}.{key}" if path else str(key)
            if key in ("weight", "wb_works_weight", "non_construction_weight", "cap") and isinstance(
                val, int | float
            ):
                found.append((sub, float(val)))
            else:
                found += _weights(val, sub)
    return found


def validate(cfg: dict[str, Any], version_from_name: str | None = None) -> None:
    required = [
        "version",
        "as_of",
        "window_days",
        "fx",
        "relevance",
        "opportunity",
        "confidence",
        "selection",
    ]
    missing = [k for k in required if k not in cfg]
    if missing:
        raise ConfigError(f"missing sections: {', '.join(missing)}")
    if version_from_name and str(cfg["version"]) != version_from_name:
        raise ConfigError(f"version {cfg['version']} does not match file name {version_from_name}")
    exps = cfg["opportunity"]["exponents"]
    if not math.isclose(sum(exps.values()), 1.0, abs_tol=1e-9):
        raise ConfigError(f"opportunity exponents sum to {sum(exps.values())}, expected 1")
    sem = cfg["relevance"]["witness_semantic"]
    if not 0.0 <= sem["s_low"] < sem["s_high"] <= 1.0:
        raise ConfigError(
            f"semantic mapping needs 0 <= s_low < s_high <= 1, got {sem['s_low']} and {sem['s_high']}"
        )
    cov = cfg["confidence"]["coverage_weights"]
    if not math.isclose(sum(cov.values()), 1.0, abs_tol=1e-9):
        raise ConfigError(f"coverage weights sum to {sum(cov.values())}, expected 1")
    for name, value in _weights(cfg) + [(f"exponents.{k}", v) for k, v in exps.items()]:
        if not 0.0 <= value <= 1.0:
            raise ConfigError(f"{name} = {value} is outside [0, 1]")


def read_lock() -> dict[str, str]:
    return json.loads(LOCK_PATH.read_text(encoding="utf-8")) if LOCK_PATH.exists() else {}


def load_scoring(
    version: str = DEFAULT_VERSION, path: Path | None = None, enforce_lock: bool = True
) -> dict[str, Any]:
    path = path or SCORING_DIR / f"v{version}.yaml"
    cfg = yaml.safe_load(path.read_text(encoding="utf-8"))
    validate(cfg, version if path.name == f"v{version}.yaml" else None)
    digest = file_sha256(path)
    if enforce_lock:
        locked = read_lock().get(str(cfg["version"]))
        if locked is None:
            raise ConfigError(f"version {cfg['version']} is not in {LOCK_PATH.name}")
        if locked != digest:
            raise ConfigError(
                f"config v{cfg['version']} hash {digest[:12]} does not match locked hash {locked[:12]}; "
                "create a new version instead of editing a released one"
            )
    cfg["_sha256"] = digest
    cfg["_path"] = str(path)
    return cfg
