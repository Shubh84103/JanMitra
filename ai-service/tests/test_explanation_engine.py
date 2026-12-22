"""Unit tests for the JanMitra deterministic Explainable AI module."""

from __future__ import annotations

import pytest

from app.services.classifier import classify_complaint
from app.services.department_router import route_from_classification
from app.services.duplicate_detector import detect_duplicate_complaints
from app.services.explanation_engine import (
    EXPLANATION_METHOD,
    generate_explanation,
    get_explanation_engine_metadata,
)
from app.services.priority_engine import predict_priority


def test_full_normal_pipeline_explanation() -> None:
    text = "Garbage accumulating near the bus stop"
    clf = classify_complaint(text)
    pri = predict_priority(text, category=clf.predicted_category)
    dept = route_from_classification(clf)
    dup = detect_duplicate_complaints(
        text,
        [{"id": "C-101", "description": "Garbage accumulated near the bus stop"}],
    )

    result = generate_explanation(
        classifier_result=clf,
        priority_result=pri,
        department_result=dept,
        duplicate_result=dup,
    )

    assert result.method == EXPLANATION_METHOD
    assert "Sanitation" in result.category_explanation
    assert "garbage accumulating" in result.category_explanation
    assert "not a calibrated ml probability" in result.category_explanation.lower()
    assert "Medium" in result.priority_explanation
    assert "does not use a calibrated ml probability" in result.priority_explanation.lower()
    assert "Sanitation and Solid Waste Management Department" in result.department_explanation
    assert "C-101" in result.duplicate_explanation
    assert "human review" in result.duplicate_explanation.lower()
    assert "no generative ai/llm" in result.overall_summary.lower()

    assert result.evidence["classification"]["predicted_category"] == "Sanitation"
    assert result.evidence["priority"]["priority"] == "Medium"
    assert (
        result.evidence["department"]["recommended_department"]
        == "Sanitation and Solid Waste Management Department"
    )
    assert result.evidence["duplicate_check"]["is_duplicate"] is True

    payload = result.to_dict()
    for key in (
        "category_explanation",
        "priority_explanation",
        "department_explanation",
        "duplicate_explanation",
        "evidence",
        "overall_summary",
        "method",
    ):
        assert key in payload


def test_accepts_dict_payloads_and_no_duplicates() -> None:
    text = "Major water pipeline burst at the hospital"
    clf = classify_complaint(text).to_dict()
    pri = predict_priority(text, category=clf["predicted_category"]).to_dict()
    dept = route_from_classification(clf).to_dict()
    dup = detect_duplicate_complaints(
        text,
        [{"id": "C-202", "description": "Faded road markings near the park"}],
    ).to_dict()

    result = generate_explanation(
        classifier_result=clf,
        priority_result=pri,
        department_result=dept,
        duplicate_result=dup,
    )

    assert "Water Supply" in result.category_explanation
    assert "Critical" in result.priority_explanation
    assert "escalated from base priority 'High'" in result.priority_explanation
    assert "critical facility" in result.priority_explanation.lower()
    assert "Water Supply and Sewerage Board" in result.department_explanation
    assert "no potential duplicates found" in result.duplicate_explanation.lower()


def test_ambiguous_classification_and_routing_handled_safely() -> None:
    text = "No water supply and power outage since last night."
    clf = classify_complaint(text)
    dept = route_from_classification(clf)
    pri = predict_priority(text, category=clf.predicted_category)

    result = generate_explanation(
        classifier_result=clf,
        priority_result=pri,
        department_result=dept,
    )

    assert "ambiguous" in result.category_explanation.lower()
    assert "Electricity" in result.category_explanation
    assert "Water Supply" in result.category_explanation
    assert "manual review" in result.category_explanation.lower()
    assert "no single department was assigned" in result.department_explanation.lower()
    assert "Electricity and Power Supply Department" in result.department_explanation
    assert "Water Supply and Sewerage Board" in result.department_explanation
    assert "not run or no result was provided" in result.duplicate_explanation.lower()
    assert result.evidence["duplicate_check"] is None


def test_all_missing_results_handled_safely() -> None:
    result = generate_explanation()

    assert "not provided" in result.category_explanation.lower()
    assert "not provided" in result.priority_explanation.lower()
    assert "not provided" in result.department_explanation.lower()
    assert "not run or no result was provided" in result.duplicate_explanation.lower()
    assert result.evidence == {
        "classification": None,
        "priority": None,
        "department": None,
        "duplicate_check": None,
    }
    assert "not provided" in result.overall_summary.lower()
    assert "not checked" in result.overall_summary.lower()


def test_negated_or_resolved_priority_note_preserved() -> None:
    pri = predict_priority("A gas leak happened last month but was repaired")
    result = generate_explanation(priority_result=pri)

    assert "no priority was assigned" in result.priority_explanation.lower()
    assert "historical/resolved" in result.priority_explanation.lower()


def test_metadata_is_honest_about_not_using_generative_ai() -> None:
    meta = get_explanation_engine_metadata()
    assert meta["method"] == EXPLANATION_METHOD
    assert meta["uses_generative_ai"] is False
    assert meta["uses_trained_model"] is False


def test_invalid_inputs_raise_explicit_errors() -> None:
    with pytest.raises(TypeError):
        generate_explanation(classifier_result="invalid")
    with pytest.raises(TypeError):
        generate_explanation(priority_result=123)
    with pytest.raises(TypeError):
        generate_explanation(department_result=["bad"])
    with pytest.raises(TypeError):
        generate_explanation(duplicate_result=object())
    with pytest.raises(ValueError):
        generate_explanation(classifier_result={"unrelated": True})
    with pytest.raises(ValueError):
        generate_explanation(priority_result={"foo": "bar"})
    with pytest.raises(ValueError):
        generate_explanation(department_result={"x": 1})
    with pytest.raises(ValueError):
        generate_explanation(duplicate_result={"y": 2})

    class _BadToDict:
        def to_dict(self) -> str:
            return "not a mapping"

    with pytest.raises(TypeError):
        generate_explanation(classifier_result=_BadToDict())
