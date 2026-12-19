"""Opportunity O (0-100): is this worth chasing now? Weighted product of four factors."""

from __future__ import annotations

import math
from typing import Any


def size_fit(value_eur: float | None, cfg: dict[str, Any]) -> float:
    if value_eur is None or value_eur <= 0:
        return cfg["unknown"]
    b0, b1, b2, b3 = cfg["breakpoints_eur"]
    if value_eur < b0:
        return cfg["low"]
    if value_eur < b1:
        return cfg["low"] + (1.0 - cfg["low"]) * math.log10(value_eur / b0)
    if value_eur <= b2:
        return 1.0
    if value_eur <= b3:
        return 1.0 - (1.0 - cfg["high_tail"]) * math.log10(value_eur / b2)
    return cfg["high_tail"]


def timing(stage: str, age_days: int, cfg: dict[str, Any]) -> float:
    row = cfg["stages"][stage]
    return row["weight"] * 0.5 ** (max(age_days, 0) / row["half_life"])


def actionability(has_winner: bool, has_buyer: bool, access: str, cfg: dict[str, Any]) -> float:
    contact = "winner" if has_winner else "buyer" if has_buyer else "none"
    return cfg["contact"][contact] * cfg["access"][access]


def opportunity(factors: dict[str, float], exponents: dict[str, float], floor: float) -> float:
    if factors["relevance"] <= 0:
        return 0.0
    product = 1.0
    for name, exp in exponents.items():
        product *= max(factors[name], floor) ** exp
    return 100.0 * product
