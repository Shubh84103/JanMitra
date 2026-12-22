"""Diagnostic script for English-Telugu cross-lingual duplicate scoring.

Evaluates only ``group == "en_vs_te"`` cases from
``datasets/multilingual_embedding_eval.json`` using ``threshold=0.000001``
(never modifies ``_validate_threshold()``) and prints every scoring component.

Usage (from ai-service/):
    python scripts/diagnose_en_te.py
"""

from __future__ import annotations

import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services.duplicate_detector import (  # noqa: E402
    DEFAULT_SIMILARITY_THRESHOLD,
    _compute_geo_factor,
    _compute_time_and_status_factor,
    _parse_timestamp,
    detect_semantic_duplicate_complaints,
)
from app.services.embedding_provider import (  # noqa: E402
    encode_texts,
    get_embedding_provider_status,
)

DATASET_PATH = ROOT / "datasets" / "multilingual_embedding_eval.json"
DIAGNOSTIC_THRESHOLD = 0.000001


def main() -> int:
    data = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    en_te_cases = [c for c in data["cases"] if c.get("group") == "en_vs_te"]

    probe = encode_texts(["diagnostic probe"])
    provider_status = get_embedding_provider_status()

    print("=== Dense Embedding Provider Verification ===")
    print(f"Configured model  : {provider_status['configured_model']}")
    print(f"Provider status   : {probe.status}")
    print(f"Dense active      : {probe.used}")
    if probe.dimension is not None:
        print(f"Embedding dim     : {probe.dimension}")
    if probe.error:
        print(f"Provider note     : {probe.error}")
    print(f"Diagnostic thresh : {DIAGNOSTIC_THRESHOLD:.6f} (default={DEFAULT_SIMILARITY_THRESHOLD:.2f})")
    print()

    for case in en_te_cases:
        new = case["new"]
        existing = case["existing"]
        res = detect_semantic_duplicate_complaints(
            title=new["title"],
            description=new["description"],
            category=new.get("category"),
            latitude=new.get("latitude"),
            longitude=new.get("longitude"),
            submitted_at=new.get("submitted_at"),
            existing_complaints=[existing],
            threshold=DIAGNOSTIC_THRESHOLD,
            embedding_provider_fn=encode_texts,
        )

        item = res.similar_complaints[0] if res.similar_complaints else {}
        distance_km = item.get("distance_km")
        geo_factor = _compute_geo_factor(distance_km)
        time_status_factor, time_diff_days, status_group = _compute_time_and_status_factor(
            _parse_timestamp(new.get("submitted_at")),
            _parse_timestamp(existing.get("submitted_at")),
            existing.get("status"),
        )
        final_sim = item.get("similarity", res.highest_similarity)

        print(f"--- {case['id']} (expected label={case['label']}) ---")
        print(f"  New title             : {new['title']}")
        print(f"  Existing title        : {existing['title']}")
        print(f"  Dense embeddings used : {res.uses_dense_embeddings} (status={res.dense_embedding_status}, fallback={res.fallback_used})")
        print(f"  Method                : {res.method}")
        print(f"  Final similarity      : {final_sim:.4f} (passes {DEFAULT_SIMILARITY_THRESHOLD:.2f}? {final_sim >= DEFAULT_SIMILARITY_THRESHOLD})")
        print(f"  Text similarity       : {item.get('text_similarity')}")
        print(f"  Dense similarity      : {item.get('dense_similarity')}")
        print(f"  Word similarity       : {item.get('word_similarity')}")
        print(f"  Char n-gram sim       : {item.get('char_ngram_similarity')}")
        print(f"  Concept similarity    : {item.get('concept_similarity')} (shared={item.get('shared_concepts')})")
        print(f"  Title similarity      : {item.get('title_similarity')}")
        print(f"  Category compatibility: {item.get('category_compatibility')}")
        print(f"  Geo distance / factor : distance_km={distance_km}, geo_factor={geo_factor}")
        print(f"  Time/status factor    : factor={time_status_factor:.4f} (diff_days={time_diff_days}, status_group={status_group})")
        print()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
