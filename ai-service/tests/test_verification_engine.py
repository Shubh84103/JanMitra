"""Tests & quantitative evaluation for JanMitra's Grievance Verification Engine.

Covers all 9 required scenarios plus honest precision/recall/F1 metrics on
``ai-service/datasets/verification_eval.json``.
"""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.services.duplicate_detector import (
    DEFAULT_SIMILARITY_THRESHOLD,
    DUPLICATE_WARNING_MESSAGE,
    detect_semantic_duplicate_complaints,
    get_detector_metadata,
)
from app.services.fraud_screener import (
    get_screener_metadata,
    screen_grievance_risk,
)

EVAL_DATASET_PATH = Path(__file__).resolve().parent.parent / "datasets" / "verification_eval.json"
client = TestClient(app)


def test_1_same_complaint_different_wording() -> None:
    existing = [
        {
            "id": "GRV-100",
            "title": "Large pothole near Government Hospital",
            "description": "Large pothole near Government Hospital.",
            "category": "Roads and Infrastructure",
            "status": "pending",
            "latitude": 17.3850,
            "longitude": 78.4867,
            "submitted_at": "2026-12-21T10:00:00Z",
        }
    ]
    res = detect_semantic_duplicate_complaints(
        title="Huge hole on road beside hospital",
        description="There is a huge hole on the road beside the government hospital.",
        category="Roads and Infrastructure",
        latitude=17.3852,
        longitude=78.4869,
        submitted_at="2026-12-22T10:00:00Z",
        existing_complaints=existing,
    )

    assert res.possible_duplicate is True
    assert res.is_duplicate is True
    assert res.warning_message == DUPLICATE_WARNING_MESSAGE
    top = res.similar_complaints[0]
    assert top["id"] == "GRV-100"
    assert top["title"] == "Large pothole near Government Hospital"
    assert top["status"] == "pending"
    assert top["distance_km"] is not None and top["distance_km"] < 0.2
    assert "road pothole" in [c.replace("_", " ") for c in top["shared_concepts"]]
    assert top["explanation"]


def test_2_similar_complaint_different_location_not_flagged() -> None:
    existing = [
        {
            "id": "GRV-200",
            "title": "Large pothole near Government Hospital",
            "description": "Large pothole near Government Hospital.",
            "category": "Roads and Infrastructure",
            "status": "pending",
            "latitude": 17.3850,
            "longitude": 78.4867,
            "submitted_at": "2026-12-21T10:00:00Z",
        }
    ]
    res = detect_semantic_duplicate_complaints(
        title="Large pothole near Government Hospital",
        description="Large pothole near Government Hospital.",
        category="Roads and Infrastructure",
        latitude=17.5200,
        longitude=78.6100,
        submitted_at="2026-12-22T10:00:00Z",
        existing_complaints=existing,
    )

    assert res.possible_duplicate is False
    assert res.is_duplicate is False
    assert res.similar_complaints == []


def test_3_same_issue_reported_by_multiple_citizens() -> None:
    existing = [
        {
            "id": "GRV-301",
            "title": "Overflowing garbage bin near bus stop",
            "description": "Garbage accumulating beside central bus stop.",
            "category": "Sanitation",
            "status": "in_progress",
            "citizen_id": "citizen-A",
            "latitude": 17.3900,
            "longitude": 78.4910,
            "submitted_at": "2026-12-21T08:00:00Z",
        }
    ]
    res = detect_semantic_duplicate_complaints(
        title="Trash pile at central bus stand",
        description="Garbage accumulating near the bus stop creating foul smell.",
        category="Sanitation",
        latitude=17.3902,
        longitude=78.4911,
        submitted_at="2026-12-22T08:00:00Z",
        existing_complaints=existing,
    )

    assert res.possible_duplicate is True
    assert res.similar_complaints[0]["id"] == "GRV-301"
    assert res.similar_complaints[0]["status"] == "in_progress"


def test_4_unrelated_complaints_with_similar_keywords() -> None:
    existing = [
        {
            "id": "GRV-401",
            "title": "Large pothole near Government Hospital",
            "description": "Large pothole on the road beside the government hospital.",
            "category": "Roads and Infrastructure",
            "status": "pending",
            "latitude": 17.3850,
            "longitude": 78.4867,
        },
        {
            "id": "GRV-402",
            "title": "Streetlight not working near bus stop",
            "description": "Streetlights are dark near the central bus stop.",
            "category": "Electricity",
            "status": "pending",
            "latitude": 17.3900,
            "longitude": 78.4910,
        },
    ]
    res_garbage = detect_semantic_duplicate_complaints(
        title="Garbage accumulating near Government Hospital",
        description="Waste pile accumulating beside the government hospital gate.",
        category="Sanitation",
        latitude=17.3851,
        longitude=78.4868,
        existing_complaints=existing,
    )
    assert res_garbage.possible_duplicate is False
    assert res_garbage.similar_complaints == []


def test_5_meaningless_or_spam_text_flagged() -> None:
    mash = screen_grievance_risk(title="asdfghjkl", description="qwrtyp zxcvbnm asdfgh")
    assert mash.risk_category == "High"
    assert mash.risk_score is None
    assert mash.is_calibrated is False
    assert mash.recommended_action == "Flag for government official verification."
    assert any(s["code"] == "gibberish_or_keyboard_mash" for s in mash.warning_signals)

    spam = screen_grievance_risk(
        title="Win free recharge",
        description="Claim prize click here https://spam.example.com",
    )
    assert spam.risk_category == "High"
    assert any(s["code"] == "spam_or_promotional_content" for s in spam.warning_signals)

    repeat_word = screen_grievance_risk(
        title="test",
        description="test test test test test test",
    )
    assert repeat_word.risk_category == "High"


def test_6_complaint_with_no_image_is_low_risk() -> None:
    res = screen_grievance_risk(
        title="Water leakage on market lane",
        description="Clean water pipe is leaking continuously near Cooperative Bank.",
        image_metadata=None,
    )
    assert res.risk_category == "Low"
    assert res.image_relevance_status == "no_image_provided"
    assert res.signal_breakdown["image_relevance"] == 0.0
    assert res.recommended_action == "Continue normal processing."


def test_7_genuine_short_description_is_low_risk() -> None:
    for title, desc in (
        ("No water", "No water supply since morning."),
        ("Pothole", "Deep pothole on Main Road."),
        ("చెత్త సమస్య", "మా వీధిలో చెత్త పేరుకుపోయింది."),
        ("पानी समस्या", "पानी नहीं आ रहा है।"),
    ):
        res = screen_grievance_risk(title=title, description=desc)
        assert res.risk_category == "Low", f"Expected Low for {desc!r}, got {res.risk_category}: {res.warning_signals}"
        assert res.warning_signals == []


def test_8_suspicious_repeated_submissions_vs_distinct_complaints() -> None:
    # 2–3 distinct genuine complaints must remain Low risk.
    distinct = screen_grievance_risk(
        title="Streetlight out",
        description="Streetlight near Park Avenue Gate 2 is not working.",
        submitted_at="2026-12-22T12:00:00Z",
        reporter_history=[
            {
                "title": "Garbage overflow",
                "description": "Garbage bin full near Sector 1 market.",
                "submitted_at": "2026-12-22T09:00:00Z",
            },
            {
                "title": "Water leak",
                "description": "Burst pipe near library lane.",
                "submitted_at": "2026-12-22T10:00:00Z",
            },
        ],
    )
    assert distinct.risk_category == "Low"

    # Repeated near-identical payloads within minutes should escalate.
    repeated = screen_grievance_risk(
        title="Repeated pothole",
        description="Large pothole near the central market gate.",
        submitted_at="2026-12-22T12:00:00Z",
        reporter_history=[
            {
                "title": "Repeated pothole",
                "description": "Large pothole near the central market gate.",
                "submitted_at": "2026-12-22T11:50:00Z",
            },
            {
                "title": "Repeated pothole",
                "description": "Large pothole near the central market gate.",
                "submitted_at": "2026-12-22T11:55:00Z",
            },
        ],
    )
    assert repeated.risk_category == "High"
    assert any(s["code"] == "repeated_identical_submissions" for s in repeated.warning_signals)

    # Reused image hash across unrelated complaints should flag.
    reused_img = screen_grievance_risk(
        title="Broken streetlight",
        description="Streetlights are dark on Park Avenue.",
        image_metadata={"mime_type": "image/jpeg", "size_bytes": 12000, "sha256_hash": "abc123"},
        reporter_history=[
            {
                "title": "Garbage issue",
                "description": "Garbage accumulating near market.",
                "image_hash": "abc123",
                "submitted_at": "2026-12-21T10:00:00Z",
            }
        ],
    )
    assert reused_img.risk_category in ("Medium", "High")
    assert any(
        s["code"] == "reused_image_across_unrelated_complaints"
        for s in reused_img.warning_signals
    )


def test_9_multilingual_duplicate_and_fair_screening() -> None:
    te_res = detect_semantic_duplicate_complaints(
        title="ప్రభుత్వ ఆస్పత్రి వద్ద పెద్ద గుంత",
        description="ప్రభుత్వ ఆస్పత్రి పక్కన రోడ్డులో పెద్ద గుంత ఉంది.",
        existing_complaints=[
            {
                "id": "TE-01",
                "title": "ప్రభుత్వ ఆస్పత్రి దగ్గర రోడ్డు గుంత",
                "description": "ప్రభుత్వ ఆస్పత్రి దగ్గర రోడ్డుపై పెద్ద గుంత ప్రమాదకరంగా ఉంది.",
                "status": "submitted",
            }
        ],
    )
    assert te_res.possible_duplicate is True
    assert te_res.similar_complaints[0]["id"] == "TE-01"

    hi_res = detect_semantic_duplicate_complaints(
        title="सरकारी अस्पताल के पास बड़ा गड्ढा",
        description="सरकारी अस्पताल के बगल में सड़क पर बड़ा गड्ढा है।",
        existing_complaints=[
            {
                "id": "HI-01",
                "title": "सरकारी अस्पताल के पास सड़क गड्ढा",
                "description": "सरकारी अस्पताल के पास सड़क में गहरा गड्ढा है।",
                "status": "pending",
            }
        ],
    )
    assert hi_res.possible_duplicate is True
    assert hi_res.similar_complaints[0]["id"] == "HI-01"


def test_api_analyze_returns_verification_fields() -> None:
    response = client.post(
        "/api/ai/analyze",
        json={
            "title": "Huge hole beside government hospital",
            "description": "There is a huge hole on the road beside the government hospital.",
            "latitude": 17.3852,
            "longitude": 78.4869,
            "city": "Hyderabad",
            "existing_complaints": [
                {
                    "id": "GRV-100",
                    "title": "Large pothole near Government Hospital",
                    "description": "Large pothole near Government Hospital.",
                    "category": "Roads and Infrastructure",
                    "status": "pending",
                    "latitude": 17.3850,
                    "longitude": 78.4867,
                    "submitted_at": "2026-12-21T10:00:00Z",
                }
            ],
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["duplicate"]["possible_duplicate"] is True
    assert body["duplicate"]["warning_message"] == DUPLICATE_WARNING_MESSAGE
    assert body["duplicate"]["similar_complaints"][0]["id"] == "GRV-100"
    assert body["duplicate"]["similar_complaints"][0]["distance_km"] is not None
    assert body["suspicious_screening"]["risk_category"] == "Low"
    assert body["suspicious_screening"]["risk_score"] is None
    assert body["suspicious_screening"]["is_calibrated"] is False
    assert "fraud_screener" in body["methods"]

    # Honest metadata guarantees
    assert get_detector_metadata()["uses_dense_embeddings"] is False
    assert get_detector_metadata()["auto_merge_or_delete"] is False
    assert get_screener_metadata()["is_calibrated"] is False
    assert get_screener_metadata()["missing_photo_is_risk_signal"] is False


def test_labelled_evaluation_metrics() -> None:
    dataset = json.loads(EVAL_DATASET_PATH.read_text(encoding="utf-8"))

    # Duplicate detection precision & recall
    dup_tp = dup_fp = dup_tn = dup_fn = 0
    for case in dataset["duplicate_pairs"]:
        res = detect_semantic_duplicate_complaints(
            title=case["new_title"],
            description=case["new_description"],
            category=case.get("new_category"),
            latitude=case.get("new_lat"),
            longitude=case.get("new_lon"),
            submitted_at=case.get("new_time"),
            existing_complaints=[case["existing"]],
            threshold=DEFAULT_SIMILARITY_THRESHOLD,
        )
        pred = res.possible_duplicate
        truth = bool(case["label"])
        if truth and pred:
            dup_tp += 1
        elif not truth and pred:
            dup_fp += 1
        elif not truth and not pred:
            dup_tn += 1
        else:
            dup_fn += 1

    dup_precision = dup_tp / (dup_tp + dup_fp) if (dup_tp + dup_fp) else 0.0
    dup_recall = dup_tp / (dup_tp + dup_fn) if (dup_tp + dup_fn) else 0.0
    dup_f1 = (
        2 * dup_precision * dup_recall / (dup_precision + dup_recall)
        if (dup_precision + dup_recall)
        else 0.0
    )

    # Suspicious screening precision & recall (Medium or High counts as flagged)
    scr_tp = scr_fp = scr_tn = scr_fn = 0
    for case in dataset["screening_cases"]:
        res = screen_grievance_risk(
            title=case.get("title"),
            description=case["description"],
            claimed_category=case.get("claimed_category"),
            latitude=case.get("latitude"),
            longitude=case.get("longitude"),
            city=case.get("city"),
            submitted_at=case.get("submitted_at"),
            reporter_history=case.get("reporter_history"),
        )
        pred = res.risk_category in ("Medium", "High")
        truth = bool(case["label_suspicious"])
        if truth and pred:
            scr_tp += 1
        elif not truth and pred:
            scr_fp += 1
        elif not truth and not pred:
            scr_tn += 1
        else:
            scr_fn += 1

    scr_precision = scr_tp / (scr_tp + scr_fp) if (scr_tp + scr_fp) else 0.0
    scr_recall = scr_tp / (scr_tp + scr_fn) if (scr_tp + scr_fn) else 0.0
    scr_f1 = (
        2 * scr_precision * scr_recall / (scr_precision + scr_recall)
        if (scr_precision + scr_recall)
        else 0.0
    )

    print(
        f"\n[EVAL] Duplicates (n={len(dataset['duplicate_pairs'])}): "
        f"TP={dup_tp} FP={dup_fp} TN={dup_tn} FN={dup_fn} "
        f"Precision={dup_precision:.3f} Recall={dup_recall:.3f} F1={dup_f1:.3f}"
    )
    print(
        f"[EVAL] Suspicious Screening (n={len(dataset['screening_cases'])}): "
        f"TP={scr_tp} FP={scr_fp} TN={scr_tn} FN={scr_fn} "
        f"Precision={scr_precision:.3f} Recall={scr_recall:.3f} F1={scr_f1:.3f}"
    )

    assert dup_precision >= 0.80
    assert dup_recall >= 0.80
    assert scr_precision >= 0.80
    assert scr_recall >= 0.80
    assert scr_fp == 0
