import json
from collections import defaultdict
from pathlib import Path

from app.services.duplicate_detector import (
    detect_semantic_duplicate_complaints,
    DEFAULT_SIMILARITY_THRESHOLD,
)
from app.services.embedding_provider import encode_texts

dataset_path = Path("datasets/multilingual_embedding_eval.json")
data = json.loads(dataset_path.read_text(encoding="utf-8"))

tp = fp = tn = fn = 0
groups = defaultdict(lambda: {"tp": 0, "fp": 0, "tn": 0, "fn": 0})
failures = []

for case in data["cases"]:
    new = case["new"]

    result = detect_semantic_duplicate_complaints(
        title=new.get("title"),
        description=new["description"],
        category=new.get("category"),
        latitude=new.get("latitude"),
        longitude=new.get("longitude"),
        submitted_at=new.get("submitted_at"),
        existing_complaints=[case["existing"]],
        threshold=DEFAULT_SIMILARITY_THRESHOLD,
        embedding_provider_fn=encode_texts,
    )

    if not result.uses_dense_embeddings:
        failures.append(
            f"{case['id']}: dense embeddings not used "
            f"(status={result.dense_embedding_status})"
        )

    predicted = result.possible_duplicate
    actual = bool(case["label"])
    group = case["group"]

    if actual and predicted:
        tp += 1
        groups[group]["tp"] += 1
    elif not actual and predicted:
        fp += 1
        groups[group]["fp"] += 1
    elif not actual and not predicted:
        tn += 1
        groups[group]["tn"] += 1
    else:
        fn += 1
        groups[group]["fn"] += 1

    print(
        f"{case['id']:15} "
        f"Actual={str(actual):5} "
        f"Predicted={str(predicted):5} "
        f"Score={result.highest_similarity:.4f} "
        f"Dense={result.uses_dense_embeddings}"
    )

precision = tp / (tp + fp) if tp + fp else 0
recall = tp / (tp + fn) if tp + fn else 0
f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0

print("\n========== DENSE EMBEDDING EVALUATION ==========")
print(f"Cases:     {len(data['cases'])}")
print(f"TP: {tp} | FP: {fp} | TN: {tn} | FN: {fn}")
print(f"Precision: {precision:.3f}")
print(f"Recall:    {recall:.3f}")
print(f"F1 Score:  {f1:.3f}")

print("\nResults by group:")
for group, counts in sorted(groups.items()):
    print(f"{group}: {counts}")

if failures:
    print("\nDENSE PROVIDER FAILURES:")
    for failure in failures:
        print(f"- {failure}")
else:
    print("\nSUCCESS: Dense embeddings were used for every case.")
