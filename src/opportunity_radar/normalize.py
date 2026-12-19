"""Text normalisation shared by snapshots, quotes and the citation gate.

The same function is applied to both sides of every comparison. It is case-sensitive and performs no
stemming or fuzzy matching: an altered quote must not survive normalisation.
"""

from __future__ import annotations

import html
import re
import unicodedata

_BLOCK_TAGS = re.compile(r"(?i)<\s*(br|/p|/div|/h[1-6]|/li|/tr|/td|/th|p|div|li|tr|h[1-6])\b[^>]*>")
_TAGS = re.compile(r"<[^>]+>")
_INVISIBLE = dict.fromkeys(map(ord, "­​‌‍⁠﻿"), None)
_QUOTES = str.maketrans(
    {
        "‘": "'",
        "’": "'",
        "‚": "'",
        "‛": "'",
        "′": "'",
        "´": "'",
        "“": '"',
        "”": '"',
        "„": '"',
        "‟": '"',
        "″": '"',
        "«": '"',
        "»": '"',
        "‐": "-",
        "‑": "-",
        "‒": "-",
        "–": "-",
        "—": "-",
        "―": "-",
        "−": "-",
    }
)
_WS = re.compile(r"\s+")


def html_to_text(value: str) -> str:
    """Convert notice HTML to plain text, keeping block boundaries as line breaks."""
    text = _BLOCK_TAGS.sub("\n", value)
    text = _TAGS.sub("", text)
    return html.unescape(text).replace("\r\n", "\n").replace("\r", "\n")


def normalize(value: str) -> str:
    text = html.unescape(_TAGS.sub(" ", value)) if "<" in value or "&" in value else value
    text = unicodedata.normalize("NFKC", text)
    text = text.translate(_INVISIBLE).translate(_QUOTES)
    return _WS.sub(" ", text).strip()
