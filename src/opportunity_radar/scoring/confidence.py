"""Confidence C (0-1) = coverage of inputs x agreement between the relevance witnesses."""

from __future__ import annotations

from typing import Any


def coverage(present: dict[str, bool], weights: dict[str, float]) -> float:
    return sum(weights[k] for k, flag in present.items() if flag)


def agreement(witnesses: dict[str, float | None], threshold: float) -> float:
    """Share of present witnesses that agree with the majority vote; a 1-1 split gives 0.5."""
    votes = [value >= threshold for value in witnesses.values() if value is not None]
    if not votes:
        return 0.0
    yes = sum(votes)
    return max(yes, len(votes) - yes) / len(votes)


def band(c: float, cfg: dict[str, Any]) -> str:
    if c >= cfg["high"]:
        return "high"
    if c >= cfg["medium"]:
        return "medium"
    return "low"
