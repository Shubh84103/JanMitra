"""Rule-based department recommendation module for JanMitra.

This module maps a predicted complaint category from
:mod:`app.services.classifier` to the appropriate government department using
an explicit, transparent lookup table. It **does not** reclassify raw complaint
text and **does not** use machine learning.

Supported categories (imported directly from :mod:`app.services.classifier`):
    - Sanitation
    - Water Supply
    - Electricity
    - Roads and Infrastructure
    - Public Health
    - Public Safety

Safety guarantees:
    - Missing, empty, unknown, or ambiguous categories never invent or force a
      department (``recommended_department`` is ``None``).
    - When a classifier marks a complaint as ambiguous and provides competing
      ``candidate_categories``, their mapped departments are returned in
      ``alternative_departments`` for human triage.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from app.services.classifier import CATEGORIES

ROUTER_METHOD = "rule_based_mapping"

_CATEGORY_LOOKUP: dict[str, str] = {name.lower(): name for name in CATEGORIES}


@dataclass(frozen=True)
class DepartmentRule:
    """Routing rule associating a supported category with its departments."""

    category: str
    department: str
    reason: str
    alternative_departments: tuple[str, ...] = ()


@dataclass(frozen=True)
class DepartmentRoutingResult:
    """Structured recommendation returned by :func:`route_department`.

    Attributes:
        recommended_department: Primary government department name, or ``None``
            when the category is missing, unknown, or ambiguous.
        category: Canonical category from :data:`CATEGORIES`, the trimmed
            unknown category string when unrecognized, or ``None`` when missing
            or ambiguous.
        reason: Transparent explanation of the routing decision.
        alternative_departments: Related secondary departments (for single
            category routing) or candidate departments (for ambiguous inputs).
        status: One of ``"routed"``, ``"missing_category"``,
            ``"unknown_category"``, or ``"ambiguous_category"``.
        method: Always ``"rule_based_mapping"``.
    """

    recommended_department: str | None
    category: str | None
    reason: str
    alternative_departments: list[str]
    status: str
    method: str = ROUTER_METHOD

    def to_dict(self) -> dict[str, Any]:
        """Serialize the routing result to a JSON-compatible dictionary."""
        return {
            "recommended_department": self.recommended_department,
            "category": self.category,
            "reason": self.reason,
            "alternative_departments": list(self.alternative_departments),
            "status": self.status,
            "method": self.method,
        }


DEFAULT_DEPARTMENT_MAPPING: dict[str, DepartmentRule] = {
    "Sanitation": DepartmentRule(
        category="Sanitation",
        department="Sanitation and Solid Waste Management Department",
        reason=(
            "Category 'Sanitation' covers solid waste collection, garbage dumping, "
            "drains, sewage, and public cleanliness."
        ),
        alternative_departments=("Public Health Department",),
    ),
    "Water Supply": DepartmentRule(
        category="Water Supply",
        department="Water Supply and Sewerage Board",
        reason=(
            "Category 'Water Supply' covers municipal water distribution, pipelines, "
            "leaks, pressure, tankers, and drinking water access."
        ),
        alternative_departments=(
            "Sanitation and Solid Waste Management Department",
            "Public Health Department",
        ),
    ),
    "Electricity": DepartmentRule(
        category="Electricity",
        department="Electricity and Power Supply Department",
        reason=(
            "Category 'Electricity' covers power outages, voltage fluctuations, "
            "transformers, exposed wires, meters, and streetlights."
        ),
        alternative_departments=(
            "Roads and Public Works Department",
            "Police and Public Safety Department",
        ),
    ),
    "Roads and Infrastructure": DepartmentRule(
        category="Roads and Infrastructure",
        department="Roads and Public Works Department",
        reason=(
            "Category 'Roads and Infrastructure' covers potholes, road repairs, "
            "footpaths, bridges, culverts, and civic structures."
        ),
        alternative_departments=(
            "Sanitation and Solid Waste Management Department",
            "Police and Public Safety Department",
        ),
    ),
    "Public Health": DepartmentRule(
        category="Public Health",
        department="Public Health Department",
        reason=(
            "Category 'Public Health' covers hospitals, clinics, medicines, "
            "disease outbreaks, vector control, and health hazards."
        ),
        alternative_departments=(
            "Sanitation and Solid Waste Management Department",
            "Water Supply and Sewerage Board",
        ),
    ),
    "Public Safety": DepartmentRule(
        category="Public Safety",
        department="Police and Public Safety Department",
        reason=(
            "Category 'Public Safety' covers crime, harassment, violence, "
            "policing, CCTV, emergency incidents, and public safety hazards."
        ),
        alternative_departments=(
            "Electricity and Power Supply Department",
            "Roads and Public Works Department",
        ),
    ),
}


def validate_department_mapping(mapping: Mapping[str, DepartmentRule]) -> None:
    """Validate that a department mapping covers the exact six categories.

    Raises:
        TypeError: If ``mapping`` is not a mapping or contains invalid rule objects.
        ValueError: If keys do not match :data:`CATEGORIES`, department names are
            blank, or a rule lists its primary department as an alternative.
    """
    if not isinstance(mapping, Mapping):
        raise TypeError("mapping must be a mapping of category name to DepartmentRule.")

    expected = set(CATEGORIES)
    actual = set(mapping.keys())
    if actual != expected:
        missing = sorted(expected - actual)
        extra = sorted(actual - expected)
        raise ValueError(
            f"mapping must contain exactly the supported categories. "
            f"Missing: {missing}; Extra: {extra}."
        )

    for category_name, rule in mapping.items():
        if not isinstance(rule, DepartmentRule):
            raise TypeError(
                f"Entry for category '{category_name}' must be a DepartmentRule instance."
            )
        if rule.category != category_name:
            raise ValueError(
                f"Mapping key '{category_name}' does not match rule.category '{rule.category}'."
            )
        if not isinstance(rule.department, str) or not rule.department.strip():
            raise ValueError(
                f"Category '{category_name}' must specify a non-empty department name."
            )
        if not isinstance(rule.reason, str) or not rule.reason.strip():
            raise ValueError(
                f"Category '{category_name}' must specify a non-empty reason."
            )
        for alt in rule.alternative_departments:
            if not isinstance(alt, str) or not alt.strip():
                raise ValueError(
                    f"Category '{category_name}' contains an empty alternative department."
                )
            if alt.strip().lower() == rule.department.strip().lower():
                raise ValueError(
                    f"Category '{category_name}' cannot list its primary department "
                    f"'{rule.department}' as an alternative."
                )


def _canonicalize_category(category: str) -> str | None:
    """Map a category string case-insensitively to its canonical name, if known."""
    return _CATEGORY_LOOKUP.get(category.strip().lower())


def _deduplicate(items: Iterable[str]) -> list[str]:
    """Return unique strings preserving first-seen order."""
    seen: set[str] = set()
    ordered: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            ordered.append(item)
    return ordered


def _validate_candidate_categories(
    candidate_categories: Iterable[str] | None,
) -> list[str]:
    """Validate and trim optional candidate category strings."""
    if candidate_categories is None:
        return []
    if isinstance(candidate_categories, (str, bytes)):
        raise TypeError(
            "candidate_categories must be an iterable of category strings, not a single str/bytes."
        )

    cleaned: list[str] = []
    for item in candidate_categories:
        if not isinstance(item, str):
            raise TypeError(
                f"Each candidate category must be a str, got {type(item).__name__}."
            )
        stripped = item.strip()
        if stripped:
            cleaned.append(stripped)
    return cleaned


def get_supported_departments(
    mapping: Mapping[str, DepartmentRule] = DEFAULT_DEPARTMENT_MAPPING,
) -> dict[str, str]:
    """Return a copy of the canonical category-to-department mapping."""
    validate_department_mapping(mapping)
    return {category: mapping[category].department for category in CATEGORIES}


def get_router_metadata() -> dict[str, Any]:
    """Return transparent metadata about the rule-based department router."""
    return {
        "method": ROUTER_METHOD,
        "is_trained_model": False,
        "supported_categories": list(CATEGORIES),
        "department_mapping": get_supported_departments(),
    }


def route_department(
    category: str | None,
    *,
    candidate_categories: Iterable[str] | None = None,
    classifier_status: str | None = None,
    mapping: Mapping[str, DepartmentRule] = DEFAULT_DEPARTMENT_MAPPING,
) -> DepartmentRoutingResult:
    """Recommend a government department from a predicted complaint category.

    Does not inspect or reclassify raw complaint text. Missing, unknown, or
    ambiguous categories safely return ``recommended_department=None``.

    Args:
        category: Predicted category produced by :mod:`app.services.classifier`.
        candidate_categories: Optional competing category names when the
            classifier reported an ambiguous prediction.
        classifier_status: Optional status string from the classifier
            (e.g. ``"classified"``, ``"ambiguous"``, ``"empty_input"``,
            ``"insufficient_evidence"``).
        mapping: Category-to-department rule table covering exactly
            :data:`CATEGORIES`.

    Returns:
        :class:`DepartmentRoutingResult` with the recommendation and rationale.

    Raises:
        TypeError: If arguments have invalid types.
        ValueError: If ``mapping`` fails validation.
    """
    validate_department_mapping(mapping)

    if category is not None and not isinstance(category, str):
        raise TypeError(f"category must be a str or None, got {type(category).__name__}.")
    if classifier_status is not None and not isinstance(classifier_status, str):
        raise TypeError(
            f"classifier_status must be a str or None, got {type(classifier_status).__name__}."
        )

    cleaned_category = category.strip() if isinstance(category, str) else ""
    cleaned_candidates = _validate_candidate_categories(candidate_categories)
    normalized_status = classifier_status.strip().lower() if classifier_status else ""

    # Handle ambiguous classifier outcomes safely without forcing a winner.
    if normalized_status == "ambiguous" or (not cleaned_category and len(cleaned_candidates) >= 2):
        valid_candidates: list[str] = []
        unknown_candidates: list[str] = []
        for cand in cleaned_candidates:
            canonical = _canonicalize_category(cand)
            if canonical is not None:
                valid_candidates.append(canonical)
            else:
                unknown_candidates.append(cand)

        unique_valid = _deduplicate(valid_candidates)
        if not unique_valid:
            reason = (
                "No department recommended because the category is ambiguous and no "
                "supported candidate categories were provided. "
                f"Supported categories: {', '.join(CATEGORIES)}. "
                f"Method: {ROUTER_METHOD}."
            )
            return DepartmentRoutingResult(
                recommended_department=None,
                category=None,
                reason=reason,
                alternative_departments=[],
                status="ambiguous_category",
            )

        candidate_departments = _deduplicate(
            mapping[name].department for name in unique_valid
        )
        reason = (
            "No single department forced because the complaint category is ambiguous "
            f"between {', '.join(repr(c) for c in unique_valid)}. "
            "Candidate departments are listed in alternative_departments for manual review."
        )
        if unknown_candidates:
            reason += (
                f" Ignored unrecognized candidate(s): "
                f"{', '.join(repr(c) for c in _deduplicate(unknown_candidates))}."
            )
        reason += f" Method: {ROUTER_METHOD}."
        return DepartmentRoutingResult(
            recommended_department=None,
            category=None,
            reason=reason,
            alternative_departments=candidate_departments,
            status="ambiguous_category",
        )

    # Missing category (and not ambiguous with multiple candidates).
    if not cleaned_category:
        reason = (
            "No department recommended because no predicted category was provided."
        )
        if normalized_status in {"empty_input", "insufficient_evidence"}:
            reason += f" Upstream classifier status: '{normalized_status}'."
        reason += f" Method: {ROUTER_METHOD}."
        return DepartmentRoutingResult(
            recommended_department=None,
            category=None,
            reason=reason,
            alternative_departments=[],
            status="missing_category",
        )

    canonical = _canonicalize_category(cleaned_category)
    if canonical is None:
        reason = (
            f"No department recommended because category '{cleaned_category}' is not "
            f"recognized. Expected one of: {', '.join(CATEGORIES)}. "
            f"Method: {ROUTER_METHOD}."
        )
        return DepartmentRoutingResult(
            recommended_department=None,
            category=cleaned_category,
            reason=reason,
            alternative_departments=[],
            status="unknown_category",
        )

    rule = mapping[canonical]
    reason = (
        f"Routed category '{rule.category}' to '{rule.department}'. "
        f"{rule.reason} Method: {ROUTER_METHOD}."
    )
    return DepartmentRoutingResult(
        recommended_department=rule.department,
        category=rule.category,
        reason=reason,
        alternative_departments=list(rule.alternative_departments),
        status="routed",
    )


def route_from_classification(
    classification_result: Mapping[str, Any] | Any,
    *,
    mapping: Mapping[str, DepartmentRule] = DEFAULT_DEPARTMENT_MAPPING,
) -> DepartmentRoutingResult:
    """Route a department directly from a classifier result object or dictionary.

    Reads only ``predicted_category``, ``candidate_categories``, and ``status``
    fields without reclassifying complaint text.
    """
    if isinstance(classification_result, Mapping):
        category = classification_result.get("predicted_category")
        candidates = classification_result.get("candidate_categories")
        status = classification_result.get("status")
    else:
        required_attr = "predicted_category"
        if not hasattr(classification_result, required_attr):
            raise TypeError(
                "classification_result must be a mapping or an object with a "
                "'predicted_category' attribute."
            )
        category = getattr(classification_result, "predicted_category")
        candidates = getattr(classification_result, "candidate_categories", None)
        status = getattr(classification_result, "status", None)

    return route_department(
        category,
        candidate_categories=candidates,
        classifier_status=status,
        mapping=mapping,
    )
