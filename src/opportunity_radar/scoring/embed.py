"""Semantic witness: cosine similarity between a notice and fixed formwork prototype texts.

Scores are computed once with the pinned model and stored in ``data/semantic_scores.json`` together with the
model id and revision, so the app, export and verification run without the model installed.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from opportunity_radar.extract import segment
from opportunity_radar.settings import DATA_DIR

SCORES_PATH = DATA_DIR / "semantic_scores.json"
TEXT_FIELDS = {
    "Notice title",
    "Procedure title",
    "Procedure description",
    "Lot title",
    "Lot description",
    "Bid description",
    "Scope of Contract",
    "body",
}
MAX_CHARS = 1200


def semantic_text(snapshot_text: str) -> str:
    parts = [u.text for u in segment(snapshot_text) if u.field in TEXT_FIELDS and "[REDACTED]" not in u.text]
    return " ".join(parts)[:MAX_CHARS]


def compute(texts: dict[str, str], cfg: dict[str, Any]) -> dict[str, float]:
    import numpy as np
    from sentence_transformers import SentenceTransformer

    model = SentenceTransformer(cfg["model"], revision=cfg["revision"], device="cpu")
    proto = model.encode(cfg["prototypes"], normalize_embeddings=True, batch_size=16)
    centre = proto.mean(axis=0)
    centre = centre / np.linalg.norm(centre)
    ids = sorted(texts)
    vectors = model.encode(
        [texts[i] for i in ids], normalize_embeddings=True, batch_size=64, show_progress_bar=False
    )
    sims = vectors @ centre
    return {i: round(float(s), 4) for i, s in zip(ids, sims, strict=True)}


def write_scores(scores: dict[str, float], cfg: dict[str, Any], path: Path = SCORES_PATH) -> None:
    payload = {
        "model": cfg["model"],
        "revision": cfg["revision"],
        "prototypes": cfg["prototypes"],
        "scores": scores,
    }
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8"
    )


def load_scores(cfg: dict[str, Any], path: Path = SCORES_PATH) -> dict[str, float]:
    if not path.exists():
        return {}
    payload = json.loads(path.read_text(encoding="utf-8"))
    if (
        payload.get("model") != cfg["model"]
        or payload.get("revision") != cfg["revision"]
        or payload.get("prototypes") != cfg["prototypes"]
    ):
        raise ValueError(
            "semantic_scores.json was produced with a different model, revision or prototype set"
        )
    return payload["scores"]
