"""Unit tests for the JanMitra duplicate complaint detection module."""

from __future__ import annotations

import pytest

from app.services.duplicate_detector import (
    DEFAULT_SIMILARITY_THRESHOLD,
    DETECTOR_METHOD,
    detect_duplicate_complaints,
    get_detector_metadata,
    normalize_text,
    tokenize_for_similarity,
)


def test_exact_duplicate_detected() -> None:
    existing = [
        {"id": "C-101", "description": "Garbage accumulating near the bus stop"},
    ]
    result = detect_duplicate_complaints(
        "Garbage accumulating near the bus stop",
        existing,
    )

    assert result.status == "duplicate_found"
    assert result.is_duplicate is True
    assert result.highest_similarity == pytest.approx(1.0)
    assert result.similar_complaints[0]["id"] == "C-101"
    assert result.similar_complaints[0]["similarity"] == pytest.approx(1.0)
    assert result.method == DETECTOR_METHOD
    assert "human review" in result.explanation.lower()

    payload = result.to_dict()
    assert set(
        {
            "is_duplicate",
            "similar_complaints",
            "highest_similarity",
            "explanation",
            "method",
            "status",
        }
    ).issubset(payload.keys())


def test_similar_wording_matches_with_high_similarity() -> None:
    existing = [
        {
            "id": "C-201",
            "description": "Streetlights are not working on Main Street",
        },
        {
            "id": "C-202",
            "description": "Garbage accumulated near the central bus stop",
        },
    ]

    r_light = detect_duplicate_complaints(
        "Main Street streetlight not working!",
        existing,
    )
    assert r_light.status == "duplicate_found"
    assert r_light.is_duplicate is True
    assert r_light.similar_complaints[0]["id"] == "C-201"

    r_garbage = detect_duplicate_complaints(
        "Garbage accumulating near the central bus stop",
        existing,
    )
    assert r_garbage.status == "duplicate_found"
    assert r_garbage.is_duplicate is True
    assert r_garbage.similar_complaints[0]["id"] == "C-202"


def test_different_complaints_do_not_match() -> None:
    existing = [
        {"id": "C-301", "description": "Frequent power outages in Sector 4"},
        {"id": "C-302", "description": "Deep pothole near the bus stop"},
    ]
    result = detect_duplicate_complaints(
        "Garbage accumulating near the bus stop",
        existing,
    )

    assert result.status == "no_duplicate_found"
    assert result.is_duplicate is False
    assert result.similar_complaints == []
    assert 0.0 <= result.highest_similarity < DEFAULT_SIMILARITY_THRESHOLD


def test_empty_inputs_handled_safely() -> None:
    existing = [{"id": "C-401", "description": "Power cut in Block A"}]

    for blank in ("", "   \n\t  ", "!!! ???"):
        r_blank = detect_duplicate_complaints(blank, existing)
        assert r_blank.status == "empty_input"
        assert r_blank.is_duplicate is False
        assert r_blank.highest_similarity == 0.0
        assert r_blank.similar_complaints == []

    r_no_existing = detect_duplicate_complaints("Pothole on main road", [])
    assert r_no_existing.status == "no_existing_complaints"
    assert r_no_existing.is_duplicate is False
    assert r_no_existing.highest_similarity == 0.0

    r_all_empty = detect_duplicate_complaints(
        "Pothole on main road",
        [{"id": "C-402", "description": ""}, {"id": "C-403", "description": None}],
    )
    assert r_all_empty.status == "no_comparable_complaints"
    assert r_all_empty.is_duplicate is False
    assert r_all_empty.skipped_empty_count == 2


def test_multiple_existing_complaints_ranked_descending() -> None:
    existing = [
        {"id": "C-501", "description": "Broken footpath near City Hospital"},
        {"id": "C-502", "description": "Major water pipeline burst near Block C"},
        {"id": "C-503", "description": "Major water pipeline burst in Block C today"},
        {"id": "C-504", "description": ""},
    ]
    result = detect_duplicate_complaints(
        "Major water pipeline burst near Block C",
        existing,
    )

    assert result.status == "duplicate_found"
    assert result.is_duplicate is True
    assert result.compared_count == 3
    assert result.skipped_empty_count == 1
    assert [item["id"] for item in result.similar_complaints] == ["C-502", "C-503"]
    assert result.similar_complaints[0]["similarity"] > result.similar_complaints[1]["similarity"]


def test_similarity_threshold_is_configurable() -> None:
    existing = [
        {"id": "C-601", "description": "Pothole on the main road near market"},
    ]
    new_text = "Large pothole on main road"

    strict = detect_duplicate_complaints(new_text, existing, threshold=0.95)
    assert strict.is_duplicate is False
    assert strict.status == "no_duplicate_found"
    assert 0.0 < strict.highest_similarity < 0.95

    lenient = detect_duplicate_complaints(new_text, existing, threshold=0.25)
    assert lenient.is_duplicate is True
    assert lenient.status == "duplicate_found"
    assert lenient.similar_complaints[0]["id"] == "C-601"


def test_invalid_inputs_raise_explicit_errors() -> None:
    with pytest.raises(TypeError):
        detect_duplicate_complaints(None, [])  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        detect_duplicate_complaints("Pothole", "not a list")  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        detect_duplicate_complaints("Pothole", ["not a mapping"])  # type: ignore[list-item]
    with pytest.raises(ValueError):
        detect_duplicate_complaints("Pothole", [{"description": "Missing ID"}])
    with pytest.raises(ValueError):
        detect_duplicate_complaints("Pothole", [{"id": "   ", "description": "Blank ID"}])
    with pytest.raises(TypeError):
        detect_duplicate_complaints("Pothole", [{"id": "C-1", "description": 123}])
    with pytest.raises(TypeError):
        detect_duplicate_complaints("Pothole", [{"id": True, "description": "Bool ID"}])
    with pytest.raises(ValueError):
        detect_duplicate_complaints("Pothole", [], threshold=0.0)
    with pytest.raises(ValueError):
        detect_duplicate_complaints("Pothole", [], threshold=1.2)
    with pytest.raises(ValueError):
        detect_duplicate_complaints("Pothole", [], threshold=float("nan"))


def test_metadata_and_integer_ids_supported() -> None:
    meta = get_detector_metadata()
    assert meta["method"] == DETECTOR_METHOD
    assert meta["uses_pretrained_models"] is False
    assert meta["auto_merge_or_delete"] is False

    assert normalize_text("Street-Light!!") == "street light"
    assert "not" in tokenize_for_similarity("Streetlight is not working")

    result = detect_duplicate_complaints(
        "Power outage in sector 5",
        [{"id": 101, "description": "Power outage in sector 5"}],
    )
    assert result.is_duplicate is True
    assert result.similar_complaints[0]["id"] == "101"
