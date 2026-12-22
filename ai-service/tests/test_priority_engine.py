"""Tests for the JanMitra rule-based priority prediction engine."""

from __future__ import annotations

import pytest

from app.services.priority_engine import (
    PRIORITY_ENGINE_METHOD,
    PRIORITY_LEVELS,
    extract_affected_signals,
    extract_duration_days,
    get_priority_engine_metadata,
    get_priority_levels,
    normalize_text,
    predict_priority,
)


@pytest.mark.parametrize(
    ("description", "expected_priority"),
    [
        ("Streetlight not working", "Medium"),
        ("Garbage accumulating", "Medium"),
        ("Major water pipeline burst", "High"),
        ("Exposed live electrical wire", "Critical"),
        ("Minor road damage", "Low"),
        ("Major road collapse", "Critical"),
    ],
)
def test_initial_policy_examples(description: str, expected_priority: str) -> None:
    result = predict_priority(description)

    assert result.status == "assessed"
    assert result.priority == expected_priority
    assert result.method == PRIORITY_ENGINE_METHOD
    assert result.matched_indicators
    assert result.explanation
    assert "no statistical confidence score" in result.explanation.lower()
    # Ensure no invented statistical confidence attribute/key exists.
    assert not hasattr(result, "confidence")
    assert "confidence" not in result.to_dict()


@pytest.mark.parametrize(
    ("description", "expected_priority", "expected_dimension"),
    [
        ("Faded road markings near the corner", "Low", "infrastructure_damage"),
        ("Power cut in block B", "Medium", "essential_service_disruption"),
        ("Open manhole near the market", "High", "public_safety_risk"),
        ("Gas leak reported inside the building", "Critical", "immediate_life_danger"),
    ],
)
def test_all_four_priority_levels_covered(
    description: str,
    expected_priority: str,
    expected_dimension: str,
) -> None:
    result = predict_priority(description)

    assert result.status == "assessed"
    assert result.priority == expected_priority
    assert expected_dimension in result.matched_indicators


@pytest.mark.parametrize(
    ("description", "category", "expected_priority", "expected_rule"),
    [
        (
            "Minor road damage and exposed live electrical wire",
            "Roads and Infrastructure",
            "Critical",
            "critical_life_danger_override",
        ),
        (
            "Garbage accumulating next to a gas leak in the alley",
            "Sanitation",
            "Critical",
            "critical_life_danger_override",
        ),
        (
            "Minor pothole right beside an open manhole",
            "Roads and Infrastructure",
            "High",
            "direct_high_indicator",
        ),
        (
            "Streetlight not working near a major water pipeline burst",
            "Electricity",
            "High",
            "direct_high_indicator",
        ),
    ],
)
def test_conflicting_indicators_follow_precedence(
    description: str,
    category: str,
    expected_priority: str,
    expected_rule: str,
) -> None:
    result = predict_priority(description, category=category)

    assert result.status == "assessed"
    assert result.priority == expected_priority
    assert result.applied_rule == expected_rule
    assert (
        "overrode" in result.explanation.lower()
        or "superseded" in result.explanation.lower()
    )


def test_context_life_danger_overrides_ordinary_complaint() -> None:
    result = predict_priority(
        "Minor road damage outside the gate",
        category="Roads and Infrastructure",
        context={"life_danger": True},
    )

    assert result.status == "assessed"
    assert result.priority == "Critical"
    assert result.applied_rule == "critical_life_danger_override"
    assert "immediate_life_danger" in result.matched_indicators


def test_duration_and_population_escalations() -> None:
    # Duration >= 7 days escalates Low -> Medium.
    r_duration = predict_priority("Minor road damage for 10 days")
    assert r_duration.base_priority == "Low"
    assert r_duration.priority == "Medium"
    assert r_duration.escalations

    # High affected population escalates Medium -> High.
    r_pop = predict_priority("No water supply affecting 500 residents")
    assert r_pop.base_priority == "Medium"
    assert r_pop.priority == "High"
    assert r_pop.escalations

    # Routine duration/population never silently escalate sanitation to Critical.
    r_sanitation = predict_priority(
        "Garbage accumulating in the entire colony for 2 weeks"
    )
    assert r_sanitation.base_priority == "Medium"
    assert r_sanitation.priority == "High"

    # High essential-service disruption at a critical facility escalates to Critical.
    r_hospital = predict_priority("Major water pipeline burst at the hospital")
    assert r_hospital.base_priority == "High"
    assert r_hospital.priority == "Critical"
    assert r_hospital.escalations


def test_structured_context_duration_and_scope() -> None:
    result = predict_priority(
        "Garbage accumulating",
        context={"duration_days": 9, "affected_people": 150},
    )

    assert result.base_priority == "Medium"
    assert result.priority == "High"
    assert "complaint_duration" in result.matched_indicators
    assert "affected_population" in result.matched_indicators


def test_ordinary_complaint_with_category_fallback() -> None:
    result = predict_priority(
        "Please look into this recurring issue in my locality",
        category="Sanitation",
    )

    assert result.status == "assessed"
    assert result.priority == "Medium"
    assert result.applied_rule == "category_baseline"
    assert result.category_used == "Sanitation"


@pytest.mark.parametrize("text", ["", "   \n\t  ", "!!! ??? ---"])
def test_empty_input_handled_safely(text: str) -> None:
    result = predict_priority(text, category="Public Safety")

    assert result.status == "empty_input"
    assert result.priority is None
    assert result.matched_indicators == {}
    assert result.applied_rule == "empty_input"


@pytest.mark.parametrize("text", ["Hello I have a question", "asdfgh 12345 qwerty"])
def test_unclear_input_without_category_does_not_force_priority(text: str) -> None:
    result = predict_priority(text)

    assert result.status == "insufficient_evidence"
    assert result.priority is None
    assert result.applied_rule == "insufficient_evidence"


def test_helper_functions_and_metadata() -> None:
    assert get_priority_levels() == PRIORITY_LEVELS
    meta = get_priority_engine_metadata()
    assert meta["method"] == PRIORITY_ENGINE_METHOD
    assert meta["is_trained_model"] is False
    assert meta["has_confidence_scores"] is False

    norm = normalize_text("Street-light NOT working for 2 weeks!")
    days, signals = extract_duration_days(norm)
    assert days == 14.0
    assert signals

    scope, critical_facility, affected = extract_affected_signals(
        normalize_text("Affecting 250 residents near the government hospital")
    )
    assert scope == "high"
    assert critical_facility is True
    assert affected


def test_input_validation_errors() -> None:
    with pytest.raises(TypeError):
        predict_priority(None)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        predict_priority("Pothole", category=123)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        predict_priority("Pothole", context="invalid")  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        predict_priority("Pothole", context={"life_danger": "yes"})
    with pytest.raises(ValueError):
        predict_priority("Pothole", context={"duration_days": -2})
    with pytest.raises(ValueError):
        predict_priority("Pothole", context={"affected_people": float("nan")})
    with pytest.raises(ValueError):
        predict_priority("Pothole", context={"area_scope": "planet"})
    with pytest.raises(ValueError):
        predict_priority("Pothole", context={"severity": "extreme"})


@pytest.mark.parametrize(
    "description",
    [
        "No exposed live electrical wire",
        "No exposed live wire",
        "No gas leak in the building",
        "There is no fire",
    ],
)
def test_negated_critical_phrases_do_not_trigger_critical(description: str) -> None:
    result = predict_priority(description)

    assert result.priority != "Critical"
    assert result.status == "insufficient_evidence"
    assert result.priority is None


def test_negated_critical_phrase_keeps_other_active_indicators() -> None:
    low_result = predict_priority("No exposed live electrical wire, just minor road damage")
    assert low_result.status == "assessed"
    assert low_result.priority == "Low"
    assert "negated" in low_result.explanation.lower()

    crit_result = predict_priority("No exposed live wire, but there is a gas leak")
    assert crit_result.status == "assessed"
    assert crit_result.priority == "Critical"
    assert "immediate_life_danger" in crit_result.matched_indicators


def test_absence_based_service_phrases_not_suppressed_by_negation() -> None:
    water = predict_priority("No water supply in block A")
    assert water.status == "assessed"
    assert water.priority == "Medium"

    elec = predict_priority("No electricity since morning")
    assert elec.status == "assessed"
    assert elec.priority == "Medium"

    combined = predict_priority("No water supply and gas leak in block A")
    assert combined.status == "assessed"
    assert combined.priority == "Critical"
    assert combined.applied_rule == "critical_life_danger_override"


def test_resolved_historical_gas_leak_is_not_critical() -> None:
    result = predict_priority("A gas leak happened last month but was repaired")

    assert result.priority != "Critical"
    assert result.status == "insufficient_evidence"
    assert result.priority is None
    assert "historical/resolved" in result.explanation.lower()


def test_unresolved_or_renewed_hazard_after_history_stays_critical() -> None:
    unresolved = predict_priority("A gas leak happened last month and is still not repaired")
    assert unresolved.status == "assessed"
    assert unresolved.priority == "Critical"

    renewed = predict_priority(
        "A gas leak happened last month but was repaired, and now there is an exposed live electrical wire"
    )
    assert renewed.status == "assessed"
    assert renewed.priority == "Critical"
    assert "historical/resolved" in renewed.explanation.lower()


@pytest.mark.parametrize(
    ("description", "category", "expected_priority"),
    [
        ("Minor garbage near the school", "Sanitation", "Low"),
        ("Garbage accumulating near the school", "Sanitation", "Medium"),
        ("Minor road damage near the clinic", "Roads and Infrastructure", "Low"),
        ("Streetlight not working near the school", "Electricity", "Medium"),
    ],
)
def test_non_major_complaints_at_critical_facility_do_not_auto_escalate_to_high(
    description: str,
    category: str,
    expected_priority: str,
) -> None:
    result = predict_priority(description, category=category)

    assert result.status == "assessed"
    assert result.priority == expected_priority
    assert result.escalations == []
    assert "affected_population" in result.matched_indicators


def test_major_essential_service_disruption_at_hospital_escalates() -> None:
    major = predict_priority("Major water pipeline burst at the hospital")
    assert major.status == "assessed"
    assert major.base_priority == "High"
    assert major.priority == "Critical"
    assert any("critical facility" in note.lower() for note in major.escalations)

    outage = predict_priority("No water supply at the government hospital")
    assert outage.status == "assessed"
    assert outage.base_priority == "Medium"
    assert outage.priority == "High"
    assert any("critical facility" in note.lower() for note in outage.escalations)

