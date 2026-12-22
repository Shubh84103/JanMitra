"""Unit tests for the JanMitra rule-based department recommendation module."""

from __future__ import annotations

import pytest

from app.services.classifier import CATEGORIES, classify_complaint
from app.services.department_router import (
    DEFAULT_DEPARTMENT_MAPPING,
    ROUTER_METHOD,
    DepartmentRule,
    get_router_metadata,
    get_supported_departments,
    route_department,
    route_from_classification,
    validate_department_mapping,
)


@pytest.mark.parametrize(
    ("category", "expected_department", "expected_alternatives"),
    [
        (
            "Sanitation",
            "Sanitation and Solid Waste Management Department",
            ["Public Health Department"],
        ),
        (
            "Water Supply",
            "Water Supply and Sewerage Board",
            [
                "Sanitation and Solid Waste Management Department",
                "Public Health Department",
            ],
        ),
        (
            "Electricity",
            "Electricity and Power Supply Department",
            [
                "Roads and Public Works Department",
                "Police and Public Safety Department",
            ],
        ),
        (
            "Roads and Infrastructure",
            "Roads and Public Works Department",
            [
                "Sanitation and Solid Waste Management Department",
                "Police and Public Safety Department",
            ],
        ),
        (
            "Public Health",
            "Public Health Department",
            [
                "Sanitation and Solid Waste Management Department",
                "Water Supply and Sewerage Board",
            ],
        ),
        (
            "Public Safety",
            "Police and Public Safety Department",
            [
                "Electricity and Power Supply Department",
                "Roads and Public Works Department",
            ],
        ),
    ],
)
def test_routes_all_six_categories(
    category: str,
    expected_department: str,
    expected_alternatives: list[str],
) -> None:
    result = route_department(category)

    assert result.status == "routed"
    assert result.category == category
    assert result.recommended_department == expected_department
    assert result.alternative_departments == expected_alternatives
    assert result.method == ROUTER_METHOD
    assert expected_department in result.reason
    assert result.to_dict() == {
        "recommended_department": expected_department,
        "category": category,
        "reason": result.reason,
        "alternative_departments": expected_alternatives,
        "status": "routed",
        "method": ROUTER_METHOD,
    }


def test_category_matching_is_case_and_whitespace_insensitive() -> None:
    result = route_department("  water supply  ")

    assert result.status == "routed"
    assert result.category == "Water Supply"
    assert result.recommended_department == "Water Supply and Sewerage Board"


@pytest.mark.parametrize("missing_input", [None, "", "   \t\n  "])
def test_missing_category_does_not_invent_department(missing_input: str | None) -> None:
    result = route_department(missing_input)

    assert result.status == "missing_category"
    assert result.recommended_department is None
    assert result.category is None
    assert result.alternative_departments == []
    assert "no predicted category" in result.reason.lower()


@pytest.mark.parametrize("unknown_input", ["Cyber Crime", "Taxation", "Unknown"])
def test_unknown_category_does_not_invent_department(unknown_input: str) -> None:
    result = route_department(unknown_input)

    assert result.status == "unknown_category"
    assert result.recommended_department is None
    assert result.category == unknown_input
    assert result.alternative_departments == []
    assert "not recognized" in result.reason.lower()


def test_ambiguous_category_returns_candidate_departments_without_forcing() -> None:
    result = route_department(
        None,
        candidate_categories=["Electricity", "Water Supply"],
        classifier_status="ambiguous",
    )

    assert result.status == "ambiguous_category"
    assert result.recommended_department is None
    assert result.category is None
    assert result.alternative_departments == [
        "Electricity and Power Supply Department",
        "Water Supply and Sewerage Board",
    ]
    assert "ambiguous" in result.reason.lower()


def test_ambiguous_with_unknown_candidate_ignores_unknown_safely() -> None:
    result = route_department(
        None,
        candidate_categories=["Sanitation", "Unknown Category", "Roads and Infrastructure"],
    )

    assert result.status == "ambiguous_category"
    assert result.recommended_department is None
    assert result.alternative_departments == [
        "Sanitation and Solid Waste Management Department",
        "Roads and Public Works Department",
    ]
    assert "ignored unrecognized candidate" in result.reason.lower()


def test_ambiguous_with_no_valid_candidates_returns_empty_alternatives() -> None:
    result = route_department(
        None,
        candidate_categories=["Fake One", "Fake Two"],
        classifier_status="ambiguous",
    )

    assert result.status == "ambiguous_category"
    assert result.recommended_department is None
    assert result.alternative_departments == []


def test_route_from_classifier_result_and_dict() -> None:
    classified = classify_complaint("Garbage accumulating near the bus stop")
    routed_obj = route_from_classification(classified)
    routed_dict = route_from_classification(classified.to_dict())

    assert routed_obj.status == "routed"
    assert routed_obj.category == "Sanitation"
    assert routed_obj.recommended_department == "Sanitation and Solid Waste Management Department"
    assert routed_dict == routed_obj

    ambiguous = classify_complaint("No water supply and power outage since last night.")
    routed_amb = route_from_classification(ambiguous)
    assert routed_amb.status == "ambiguous_category"
    assert routed_amb.recommended_department is None
    assert set(routed_amb.alternative_departments) == {
        "Electricity and Power Supply Department",
        "Water Supply and Sewerage Board",
    }

    empty = classify_complaint("")
    routed_empty = route_from_classification(empty)
    assert routed_empty.status == "missing_category"
    assert routed_empty.recommended_department is None
    assert "empty_input" in routed_empty.reason


def test_metadata_and_validation() -> None:
    validate_department_mapping(DEFAULT_DEPARTMENT_MAPPING)
    supported = get_supported_departments()
    assert set(supported.keys()) == set(CATEGORIES)

    meta = get_router_metadata()
    assert meta["method"] == ROUTER_METHOD
    assert meta["is_trained_model"] is False
    assert meta["supported_categories"] == list(CATEGORIES)

    with pytest.raises(TypeError):
        route_department(123)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        route_department(None, candidate_categories="Sanitation")
    with pytest.raises(TypeError):
        route_department(None, candidate_categories=[123])  # type: ignore[list-item]
    with pytest.raises(TypeError):
        route_department("Sanitation", classifier_status=42)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        route_from_classification("not a result")
    with pytest.raises(ValueError):
        validate_department_mapping({})

    bad_mapping = dict(DEFAULT_DEPARTMENT_MAPPING)
    bad_mapping["Sanitation"] = DepartmentRule(
        category="Sanitation",
        department="Sanitation Dept",
        reason="Test rule.",
        alternative_departments=("Sanitation Dept",),
    )
    with pytest.raises(ValueError):
        validate_department_mapping(bad_mapping)
