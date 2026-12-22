"""Evaluate multilingual duplicate detection using the real encode_texts provider.

Usage (from ai-service/):
    python scripts/evaluate_multilingual_dense.py
"""

from __future__ import annotations

from collections import defaultdict
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services.duplicate_detector import (  # noqa: E402
    DEFAULT_SIMILARITY_THRESHOLD,
    detect_semantic_duplicate_complaints,
)
from app.services.embedding_provider import (  # noqa: E402
    encode_texts,
    get_embedding_provider_status,
)

DATASET_PATH = ROOT / "datasets" / "multilingual_embedding_eval.json"
FOCUS_IDS = ("XL-EN-TE-1", "XL-EN-TE-2")


def main() -> int:
    data = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    cases = data["cases"]

    # Probe dense provider once so we report exact runtime usage honestly.
    probe = encode_texts(["evaluation probe"])
    status = get_embedding_provider_status()
    print("=== Dense Embedding Provider ===")
    print(f"Configured model : {status['configured_model']}")
    print(f"Provider status  : {probe.status}")
    print(f"Dense active     : {probe.used}")
    if probe.error:
        print(f"Provider note    : {probe.error}")
    print()

    tp = fp = tn = fn = 0
    by_group: dict[str, dict[str, int]] = defaultdict(
        lambda: {"tp": 0, "fp": 0, "tn": 0, "fn": 0}
    )
    focus_details: list[dict[str, object]] = []
    misses: list[str] = []

    for case in cases:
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
            threshold=DEFAULT_SIMILARITY_THRESHOLD,
            embedding_provider_fn=encode_texts,
        )
        pred = res.possible_duplicate
        truth = bool(case["label"])
        grp = case["group"]

        if truth and pred:
            tp += 1
            by_group[grp]["tp"] += 1
        elif not truth and pred:
            fp += 1
            by_group[grp]["fp"] += 1
        elif not truth and not pred:
            tn += 1
            by_group[grp]["tn"] += 1
        else:
            fn += 1
            by_group[grp]["fn"] += 1
            misses.append(f"{case['id']} ({grp}): score={res.highest_similarity:.4f}")

        if case["id"] in FOCUS_IDS:
            # Run with low threshold purely to inspect individual component scores.
            detail_res = detect_semantic_duplicate_complaints(
                title=new["title"],
                description=new["description"],
                category=new.get("category"),
                latitude=new.get("latitude"),
                longitude=new.get("longitude"),
                submitted_at=new.get("submitted_at"),
                existing_complaints=[existing],
                threshold=0.01,
                embedding_provider_fn=encode_texts,
            )
            item = detail_res.similar_complaints[0] if detail_res.similar_complaints else {}
            focus_details.append({
                "id": case["id"],
                "detected_at_default_threshold": pred,
                "uses_dense": res.uses_dense_embeddings,
                "similarity": item.get("similarity", res.highest_similarity),
                "text_similarity": item.get("text_similarity"),
                "dense_similarity": item.get("dense_similarity"),
                "word_similarity": item.get("word_similarity"),
                "char_ngram_similarity": item.get("char_ngram_similarity"),
                "concept_similarity": item.get("concept_similarity"),
                "title_similarity": item.get("title_similarity"),
                "category_compatibility": item.get("category_compatibility"),
                "distance_km": item.get("distance_km"),
            })

    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0

    print("=== Overall Metrics ===")
    print(f"Dataset size : {len(cases)}")
    print(f"Threshold    : {DEFAULT_SIMILARITY_THRESHOLD:.2f}")
    print(f"TP={tp}  FP={fp}  TN={tn}  FN={fn}")
    print(f"Precision    : {precision:.3f}")
    print(f"Recall       : {recall:.3f}")
    print(f"F1           : {f1:.3f}")
    print()

    print("=== Results by Group ===")
    for grp, counts in sorted(by_group.items()):
        print(f"  {grp:36s}: {counts}")
    print()

    print("=== Focus Cases (XL-EN-TE-1 & XL-EN-TE-2) ===")
    for detail in focus_details:
        print(f"  {detail}")
    print()

    if misses:
        print("=== Missed Positives ===")
        for m in misses:
            print(f"  - {m}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
