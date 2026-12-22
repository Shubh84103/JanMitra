"""Tests for multilingual dense-embedding integration, fallback honesty, and evaluation."""

from __future__ import annotations

from collections import defaultdict
import json
from pathlib import Path
import sys
import types

from fastapi.testclient import TestClient

from app.main import app
from app.services.duplicate_detector import (
    DEFAULT_SIMILARITY_THRESHOLD,
    detect_semantic_duplicate_complaints,
)
from app.services.embedding_provider import (
    DEFAULT_EMBEDDING_MODEL,
    encode_texts,
    get_configured_embedding_model,
    get_embedding_provider_status,
    reset_embedding_provider_cache,
)

EVAL_PATH = Path(__file__).resolve().parent.parent / "datasets" / "multilingual_embedding_eval.json"
client = TestClient(app)


def test_real_environment_reports_fallback_honestly() -> None:
    reset_embedding_provider_cache()
    expected_model = get_configured_embedding_model()
    res = client.post(
        "/api/ai/analyze",
        json={
            "title": "Large pothole near hospital",
            "description": "Big pothole on the road beside government hospital.",
            "existing_complaints": [
                {
                    "id": "C-1",
                    "title": "Huge hole beside hospital",
                    "description": "Road hole next to government hospital.",
                }
            ],
        },
    )
    assert res.status_code == 200
    dup = res.json()["duplicate"]
    provider_status = get_embedding_provider_status()

    assert dup["evaluated"] is True
    assert dup["dense_embedding_model"] == expected_model
    assert dup["fallback_used"] is (not dup["uses_dense_embeddings"])

    if dup["uses_dense_embeddings"]:
        # Dense multilingual model is installed and active in this environment.
        assert dup["fallback_used"] is False
        assert dup["dense_embedding_status"] == "active"
        assert dup["dense_embedding_error"] is None
        assert "+dense_embeddings" in dup["method"]
        assert "dense multilingual embeddings active" in dup["explanation"].lower()
        assert provider_status["loaded"] is True
        assert provider_status["status"] == "active"
        if dup["similar_complaints"]:
            assert dup["similar_complaints"][0]["dense_similarity"] is not None
    else:
        # Dense model is unavailable; deterministic fallback must be reported honestly.
        assert dup["fallback_used"] is True
        assert dup["dense_embedding_status"] in {
            "package_not_installed",
            "model_load_failed",
            "inference_failed",
            "disabled",
        }
        assert dup["dense_embedding_error"] is not None
        assert "+dense_embeddings" not in dup["method"]
        assert "not active" in dup["explanation"].lower()
        assert provider_status["status"] == dup["dense_embedding_status"]


def test_api_reports_package_not_installed_fallback(monkeypatch) -> None:
    # Guarantees the package_not_installed HTTP fallback path stays tested
    # even in environments where sentence-transformers IS installed (e.g., WSL).
    reset_embedding_provider_cache()
    monkeypatch.setenv("ENABLE_DENSE_EMBEDDINGS", "true")
    monkeypatch.setitem(sys.modules, "sentence_transformers", None)
    try:
        res = client.post(
            "/api/ai/analyze",
            json={
                "title": "Large pothole near hospital",
                "description": "Big pothole on the road beside government hospital.",
                "existing_complaints": [
                    {
                        "id": "C-1",
                        "title": "Huge hole beside hospital",
                        "description": "Road hole next to government hospital.",
                    }
                ],
            },
        )
        assert res.status_code == 200
        dup = res.json()["duplicate"]
        assert dup["evaluated"] is True
        assert dup["uses_dense_embeddings"] is False
        assert dup["fallback_used"] is True
        assert dup["dense_embedding_status"] == "package_not_installed"
        assert dup["dense_embedding_model"] == DEFAULT_EMBEDDING_MODEL
        assert dup["dense_embedding_error"] is not None
        assert "+dense_embeddings" not in dup["method"]
        assert "not active" in dup["explanation"].lower()
    finally:
        reset_embedding_provider_cache()


def test_disabled_flag_skips_model_load(monkeypatch) -> None:
    reset_embedding_provider_cache()
    monkeypatch.setenv("ENABLE_DENSE_EMBEDDINGS", "false")
    batch = encode_texts(["Pothole on main road"])
    assert batch.used is False
    assert batch.status == "disabled"
    assert get_embedding_provider_status()["loaded"] is False
    reset_embedding_provider_cache()


def test_singleton_loads_model_once(monkeypatch) -> None:
    reset_embedding_provider_cache()
    monkeypatch.setenv("ENABLE_DENSE_EMBEDDINGS", "true")

    load_calls = {"count": 0}

    class FakeSentenceTransformer:
        def __init__(self, model_name: str, **_kwargs) -> None:
            load_calls["count"] += 1
            self.model_name = model_name

        def encode(self, texts, **_kwargs):
            return [[0.8, 0.2, 0.0] for _ in texts]

    fake_module = types.ModuleType("sentence_transformers")
    fake_module.SentenceTransformer = FakeSentenceTransformer
    monkeypatch.setitem(sys.modules, "sentence_transformers", fake_module)

    try:
        r1 = encode_texts(["a", "b"])
        r2 = encode_texts(["c", "d"])
        assert r1.used is True and r1.status == "active" and r1.dimension == 3
        assert r2.used is True and r2.status == "active"
        assert load_calls["count"] == 1
        assert get_embedding_provider_status()["loaded"] is True
    finally:
        reset_embedding_provider_cache()


def test_model_load_failure_cached_and_falls_back(monkeypatch) -> None:
    reset_embedding_provider_cache()
    monkeypatch.setenv("ENABLE_DENSE_EMBEDDINGS", "true")
    load_calls = {"count": 0}

    class FailingST:
        def __init__(self, _model_name: str, **_kwargs) -> None:
            load_calls["count"] += 1
            raise RuntimeError("Network unavailable")

    fake_module = types.ModuleType("sentence_transformers")
    fake_module.SentenceTransformer = FailingST
    monkeypatch.setitem(sys.modules, "sentence_transformers", fake_module)

    try:
        r1 = encode_texts(["hello"])
        r2 = encode_texts(["world"])
        assert r1.used is False and r1.status == "model_load_failed"
        assert r2.used is False and r2.status == "model_load_failed"
        assert load_calls["count"] == 1  # No retry storm per request
    finally:
        reset_embedding_provider_cache()


def test_inference_error_and_bad_vectors_fall_back_safely() -> None:
    def crashing_embed(_texts):
        raise RuntimeError("CUDA OOM")

    res_crash = detect_semantic_duplicate_complaints(
        title="Large pothole near hospital",
        description="Huge pothole on road beside government hospital.",
        existing_complaints=[
            {"id": "C-1", "title": "Pothole near hospital", "description": "Big hole near government hospital."}
        ],
        embedding_fn=crashing_embed,
    )
    assert res_crash.uses_dense_embeddings is False
    assert res_crash.fallback_used is True
    assert res_crash.dense_embedding_status == "inference_failed"
    assert "cuda oom" in (res_crash.dense_embedding_error or "").lower()

    def wrong_count_embed(_texts):
        return [[1.0, 0.0]]  # Expected 2+

    res_bad = detect_semantic_duplicate_complaints(
        description="Garbage accumulating near bus stop",
        existing_complaints=[{"id": "C-2", "description": "Garbage accumulated near bus stop"}],
        embedding_fn=wrong_count_embed,
    )
    assert res_bad.uses_dense_embeddings is False
    assert res_bad.fallback_used is True
    assert res_bad.dense_embedding_status == "inference_failed"


def test_embedding_similarity_alone_never_declares_duplicate() -> None:
    # Identical dense vectors (cosine=1.0) MUST NOT override distant GPS or conflicting issues.
    perfect_embed = lambda texts: [[1.0, 0.0, 0.0] for _ in texts]

    far_away = detect_semantic_duplicate_complaints(
        title="Large pothole near Government Hospital",
        description="Large pothole near Government Hospital.",
        category="Roads and Infrastructure",
        latitude=17.5150,
        longitude=78.6250,
        existing_complaints=[
            {
                "id": "FAR-1",
                "title": "Large pothole near Government Hospital",
                "description": "Large pothole near Government Hospital.",
                "category": "Roads and Infrastructure",
                "latitude": 17.3850,
                "longitude": 78.4867,
            }
        ],
        embedding_fn=perfect_embed,
    )
    assert far_away.uses_dense_embeddings is True
    assert far_away.possible_duplicate is False

    conflicting_issue = detect_semantic_duplicate_complaints(
        title="Garbage near hospital",
        description="Garbage accumulating near government hospital.",
        category="Sanitation",
        latitude=17.3851,
        longitude=78.4868,
        existing_complaints=[
            {
                "id": "DIFF-1",
                "title": "Pothole near hospital",
                "description": "Deep pothole near government hospital.",
                "category": "Roads and Infrastructure",
                "latitude": 17.3850,
                "longitude": 78.4867,
            }
        ],
        embedding_fn=lambda texts: [[0.85, 0.52, 0.0] for _ in texts],
    )
    assert conflicting_issue.uses_dense_embeddings is True
    assert conflicting_issue.possible_duplicate is False


def test_active_dense_fusion_reports_telemetry() -> None:
    res = detect_semantic_duplicate_complaints(
        title="Large pothole near hospital",
        description="Road pothole beside government hospital.",
        category="Roads and Infrastructure",
        latitude=17.3851,
        longitude=78.4868,
        existing_complaints=[
            {
                "id": "H-1",
                "title": "Huge hole beside hospital",
                "description": "Big hole on road near government hospital.",
                "category": "Roads and Infrastructure",
                "latitude": 17.3850,
                "longitude": 78.4867,
            }
        ],
        embedding_fn=lambda texts: [[0.9, 0.1, 0.0] for _ in texts],
    )
    assert res.uses_dense_embeddings is True
    assert res.fallback_used is False
    assert res.dense_embedding_status == "custom_provider"
    assert res.possible_duplicate is True
    assert res.similar_complaints[0]["dense_similarity"] == 1.0


def test_multilingual_evaluation_fallback_honest_metrics() -> None:
    data = json.loads(EVAL_PATH.read_text(encoding="utf-8"))
    tp = fp = tn = fn = 0
    by_group: dict[str, dict[str, int]] = defaultdict(lambda: {"tp": 0, "fp": 0, "tn": 0, "fn": 0})
    misses: list[str] = []

    for case in data["cases"]:
        new = case["new"]
        res = detect_semantic_duplicate_complaints(
            title=new["title"],
            description=new["description"],
            category=new.get("category"),
            latitude=new.get("latitude"),
            longitude=new.get("longitude"),
            submitted_at=new.get("submitted_at"),
            existing_complaints=[case["existing"]],
            threshold=DEFAULT_SIMILARITY_THRESHOLD,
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
            misses.append(f"{case['id']} ({grp}): score={res.highest_similarity}")

    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0

    print(
        f"\n[FALLBACK EVAL - dense embeddings NOT installed] n={len(data['cases'])}: "
        f"TP={tp} FP={fp} TN={tn} FN={fn} "
        f"Precision={precision:.3f} Recall={recall:.3f} F1={f1:.3f}"
    )
    for grp, counts in sorted(by_group.items()):
        print(f"  - {grp}: {counts}")
    if misses:
        print(f"  - misses: {misses}")

    assert fp == 0
    assert precision == 1.0
    # Cross-lingual pairs score ~0.5495 (just under 0.55) without dense embeddings
    # because word/char TF-IDF across distinct scripts is 0.0.
    assert recall >= 0.60


def test_cross_script_dense_fusion_recovers_en_te_without_lowering_threshold() -> None:
    """Reproduces the exact reported MiniLM cosine scores for XL-EN-TE-1 & XL-EN-TE-2."""
    import math

    def make_pair_embed(target_cos: float):
        # Returns two L2-normalized vectors whose cosine similarity is exact target_cos.
        sin_val = math.sqrt(max(0.0, 1.0 - target_cos * target_cos))
        return lambda texts: [
            [1.0, 0.0] if i % 2 == 0 else [target_cos, sin_val]
            for i in range(len(texts))
        ]

    # XL-EN-TE-1: Pothole (reported dense_sim=0.5464)
    pothole_res = detect_semantic_duplicate_complaints(
        title="ప్రభుత్వ ఆస్పత్రి వద్ద పెద్ద గుంత",
        description="ప్రభుత్వ ఆస్పత్రి పక్కన రోడ్డులో పెద్ద గుంత ఉంది.",
        category="Roads and Infrastructure",
        latitude=17.3851,
        longitude=78.4868,
        submitted_at="2026-12-22T10:00:00Z",
        existing_complaints=[
            {
                "id": "E-XL-1",
                "title": "Large pothole near Government Hospital",
                "description": "Big pothole on the road beside the government hospital.",
                "category": "Roads and Infrastructure",
                "status": "pending",
                "latitude": 17.3850,
                "longitude": 78.4867,
                "submitted_at": "2026-12-21T10:00:00Z",
            }
        ],
        threshold=DEFAULT_SIMILARITY_THRESHOLD,
        embedding_fn=make_pair_embed(0.5464),
    )
    assert pothole_res.uses_dense_embeddings is True
    assert pothole_res.possible_duplicate is True
    assert pothole_res.similar_complaints[0]["dense_similarity"] == 0.5464
    assert pothole_res.similar_complaints[0]["similarity"] >= 0.65

    # XL-EN-TE-2: Garbage (reported dense_sim=0.4402)
    garbage_res = detect_semantic_duplicate_complaints(
        title="బస్సు స్టాప్ దగ్గర చెత్త",
        description="బస్సు స్టాప్ వద్ద చెత్త పేరుకుపోయింది.",
        category="Sanitation",
        latitude=17.3901,
        longitude=78.4911,
        submitted_at="2026-12-22T10:00:00Z",
        existing_complaints=[
            {
                "id": "E-XL-2",
                "title": "Garbage near bus stop",
                "description": "Garbage accumulating beside the bus stop.",
                "category": "Sanitation",
                "status": "pending",
                "latitude": 17.3900,
                "longitude": 78.4910,
                "submitted_at": "2026-12-21T10:00:00Z",
            }
        ],
        threshold=DEFAULT_SIMILARITY_THRESHOLD,
        embedding_fn=make_pair_embed(0.4402),
    )
    assert garbage_res.uses_dense_embeddings is True
    assert garbage_res.possible_duplicate is True
    assert garbage_res.similar_complaints[0]["dense_similarity"] == 0.4402
    assert garbage_res.similar_complaints[0]["similarity"] >= 0.60


def test_cross_script_safeguards_block_conflicts_and_far_locations() -> None:
    """Different issues sharing a landmark or far GPS stay blocked even in cross-script mode."""
    # Conflicting issue (Telugu garbage near hospital vs English pothole near hospital)
    # even with a mistakenly high dense_sim=0.80.
    import math

    def fixed_cos(c: float):
        s = math.sqrt(max(0.0, 1.0 - c * c))
        return lambda texts: [
            [1.0, 0.0] if i % 2 == 0 else [c, s]
            for i in range(len(texts))
        ]

    conflict = detect_semantic_duplicate_complaints(
        title="ప్రభుత్వ ఆస్పత్రి వద్ద చెత్త",
        description="ప్రభుత్వ ఆస్పత్రి దగ్గర చెత్త పేరుకుపోయింది.",
        category="Sanitation",
        latitude=17.3851,
        longitude=78.4868,
        existing_complaints=[
            {
                "id": "E-C-1",
                "title": "Large pothole near Government Hospital",
                "description": "Deep pothole beside government hospital.",
                "category": "Roads and Infrastructure",
                "latitude": 17.3850,
                "longitude": 78.4867,
            }
        ],
        threshold=DEFAULT_SIMILARITY_THRESHOLD,
        embedding_fn=fixed_cos(0.80),
    )
    assert conflict.uses_dense_embeddings is True
    assert conflict.possible_duplicate is False

    # Same issue across scripts but ~15 km apart stays blocked.
    far_xl = detect_semantic_duplicate_complaints(
        title="ప్రభుత్వ ఆస్పత్రి వద్ద పెద్ద గుంత",
        description="ప్రభుత్వ ఆస్పత్రి పక్కన రోడ్డులో పెద్ద గుంత ఉంది.",
        category="Roads and Infrastructure",
        latitude=17.5150,
        longitude=78.6250,
        existing_complaints=[
            {
                "id": "E-F-1",
                "title": "Large pothole near Government Hospital",
                "description": "Big pothole on the road beside the government hospital.",
                "category": "Roads and Infrastructure",
                "latitude": 17.3850,
                "longitude": 78.4867,
            }
        ],
        threshold=DEFAULT_SIMILARITY_THRESHOLD,
        embedding_fn=fixed_cos(0.95),
    )
    assert far_xl.uses_dense_embeddings is True
    assert far_xl.possible_duplicate is False


def test_cross_script_open_vocab_and_same_script_formula_preserved() -> None:
    """Open-vocab cross-script uses dense_sim; same-script keeps exact 0.50/0.20/0.12/0.18."""
    from app.services.duplicate_detector import (
        _are_cross_script_texts,
        _fuse_text_similarity,
    )

    assert _are_cross_script_texts("Large pothole", "పెద్ద గుంత") is True
    assert _are_cross_script_texts("Large pothole", "बड़ा गड्ढा") is True
    assert _are_cross_script_texts("పెద్ద గుంత", "बड़ा गड्ढा") is True
    assert _are_cross_script_texts("Large pothole", "Huge hole") is False
    assert _are_cross_script_texts("పెద్ద గుంత", "రోడ్డు గుంత") is False

    # Same-script dense formula unchanged
    same_val = _fuse_text_similarity(
        dense_sim=0.70, word_sim=0.50, char_sim=0.60, concept_sim=0.80,
        has_concepts=True, has_issue_conflict=False, is_cross_script=False,
    )
    assert round(same_val, 6) == round(0.50 * 0.70 + 0.20 * 0.50 + 0.12 * 0.60 + 0.18 * 0.80, 6)

    # Cross-script without civic concepts relies purely on dense_sim
    open_val = _fuse_text_similarity(
        dense_sim=0.68, word_sim=0.0, char_sim=0.0, concept_sim=0.0,
        has_concepts=False, has_issue_conflict=False, is_cross_script=True,
    )
    assert round(open_val, 6) == 0.68
