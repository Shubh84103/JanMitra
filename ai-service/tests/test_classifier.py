"""Regression and unit tests for the JanMitra rule-based complaint classifier."""

from __future__ import annotations

import pytest

from app.services.classifier import (
    CATEGORIES,
    DEFAULT_CATEGORY_RULES,
    classify_complaint,
    classify_complaints_batch,
    get_classifier_metadata,
    get_supported_categories,
    validate_category_rules,
)


def test_garbage_accumulating_near_bus_stop_classifies_as_sanitation() -> None:
    result = classify_complaint("Garbage accumulating near the bus stop")

    assert result.status == "classified"
    assert result.predicted_category == "Sanitation"
    assert result.confidence_type == "heuristic_estimate"
    assert 0.0 < result.confidence <= 0.95
    assert "garbage accumulating" in result.matched_terms["Sanitation"]
    # "bus stop" remains active for genuine infrastructure context.
    assert "bus stop" in result.matched_terms["Roads and Infrastructure"]
    assert result.category_scores["Sanitation"] > result.category_scores["Roads and Infrastructure"]
    assert "Sanitation" in result.explanation
    assert "garbage accumulating" in result.explanation


@pytest.mark.parametrize(
    ("text", "expected_phrase"),
    [
        ("Garbage accumulating near the bus stop", "garbage accumulating"),
        ("There is severe garbage accumulation near the bus stop", "garbage accumulation"),
        ("Accumulated garbage beside the bus stop needs removal", "accumulated garbage"),
        ("Waste accumulation next to the bus stop is spreading smell", "waste accumulation"),
        ("Waste accumulating at the corner bus stop", "waste accumulating"),
        ("Garbage has accumulated around the bus stop", "garbage has accumulated"),
    ],
)
def test_sanitation_accumulation_phrases_outweigh_bus_stop_location(
    text: str,
    expected_phrase: str,
) -> None:
    result = classify_complaint(text)

    assert result.status == "classified"
    assert result.predicted_category == "Sanitation"
    assert expected_phrase in result.matched_terms["Sanitation"]
    assert "bus stop" in result.matched_terms["Roads and Infrastructure"]
    # Ensure the phrase match did not double-count bare "garbage" or "waste".
    assert "garbage" not in result.matched_terms["Sanitation"]
    assert "waste" not in result.matched_terms["Sanitation"]


def test_major_pothole_on_main_road_classifies_as_roads_and_infrastructure() -> None:
    result = classify_complaint("Major pothole on the main road")

    assert result.status == "classified"
    assert result.predicted_category == "Roads and Infrastructure"
    assert "pothole" in result.matched_terms["Roads and Infrastructure"]
    assert result.category_scores["Roads and Infrastructure"] > 0
    assert "Roads and Infrastructure" in result.explanation


def test_bus_stop_rule_preserved_for_infrastructure_complaints() -> None:
    result = classify_complaint("The bus stop needs repair near the corner")

    assert result.status == "classified"
    assert result.predicted_category == "Roads and Infrastructure"
    assert "bus stop" in result.matched_terms["Roads and Infrastructure"]


@pytest.mark.parametrize(
    ("text", "expected_candidates"),
    [
        (
            "No water supply and power outage since last night.",
            ["Electricity", "Water Supply"],
        ),
        (
            "Garbage dump and broken footpath near the market.",
            ["Roads and Infrastructure", "Sanitation"],
        ),
    ],
)
def test_ambiguous_complaints_are_not_forced(
    text: str,
    expected_candidates: list[str],
) -> None:
    result = classify_complaint(text)

    assert result.status == "ambiguous"
    assert result.predicted_category is None
    assert sorted(result.candidate_categories) == expected_candidates
    assert "too close" in result.explanation.lower()


@pytest.mark.parametrize(
    ("text", "expected_category"),
    [
        (
            "Garbage has not been collected for four days and the overflowing drain causes a foul smell.",
            "Sanitation",
        ),
        (
            "A water pipeline burst near Block C and there is no drinking water supply.",
            "Water Supply",
        ),
        (
            "Frequent power outages and low voltage fluctuations after the transformer fault.",
            "Electricity",
        ),
        (
            "Deep potholes and a broken footpath along the main road near the flyover.",
            "Roads and Infrastructure",
        ),
        (
            "Stagnant water caused mosquito breeding and rising dengue fever cases with no fogging.",
            "Public Health",
        ),
        (
            "Multiple chain snatching incidents at night with no police patrol or CCTV camera.",
            "Public Safety",
        ),
    ],
)
def test_all_six_categories_supported(text: str, expected_category: str) -> None:
    result = classify_complaint(text)

    assert result.status == "classified"
    assert result.predicted_category == expected_category
    assert result.to_dict()["predicted_category"] == expected_category


@pytest.mark.parametrize("text", ["", "   \n\t  ", "!!! ??? ---"])
def test_empty_and_punctuation_only_inputs_handled_safely(text: str) -> None:
    result = classify_complaint(text)

    assert result.status == "empty_input"
    assert result.predicted_category is None
    assert result.confidence == 0.0


@pytest.mark.parametrize("text", ["water", "road", "power", "health", "hello need help"])
def test_weak_or_unclear_inputs_do_not_force_category(text: str) -> None:
    result = classify_complaint(text)

    assert result.status == "insufficient_evidence"
    assert result.predicted_category is None


def test_metadata_and_validation() -> None:
    assert get_supported_categories() == CATEGORIES
    validate_category_rules(DEFAULT_CATEGORY_RULES)
    meta = get_classifier_metadata()
    assert meta["is_trained_model"] is False
    assert meta["confidence_type"] == "heuristic_estimate"

    batch = classify_complaints_batch(
        ["Garbage accumulating near the bus stop", "Major pothole on the main road"]
    )
    assert [r.predicted_category for r in batch] == [
        "Sanitation",
        "Roads and Infrastructure",
    ]

    with pytest.raises(TypeError):
        classify_complaint(None)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        classify_complaints_batch("not a list")
    with pytest.raises(ValueError):
        classify_complaint("pothole", min_score=0)
