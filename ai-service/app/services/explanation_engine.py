"""Deterministic Explainable AI aggregation module for JanMitra.

This module combines actual outputs from:
    - :mod:`app.services.classifier`
    - :mod:`app.services.priority_engine`
    - :mod:`app.services.department_router`
    - :mod:`app.services.duplicate_detector` (optional)

into a single structured, human-readable explanation for both citizens and
government officials.

Honesty guarantees:
    - Uses **deterministic templates**, NOT a generative AI or LLM model.
    - Surfaces only actual reasons, matched indicators, scores, and metadata
      returned by the upstream modules; never invents evidence.
    - Explicitly distinguishes heuristic confidence estimates from calibrated
      machine-learning probabilities.
    - Safely handles missing (``None``) or ambiguous upstream results without
      forcing categories, priorities, or departments.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

EXPLANATION_METHOD = "template_based_explanation_aggregator"

_CLASSIFIER_KEYS: frozenset[str] = frozenset({
    "predicted_category",
    "confidence",
    "confidence_type",
    "explanation",
    "status",
    "method",
    "matched_terms",
    "category_scores",
    "candidate_categories",
})
_PRIORITY_KEYS: frozenset[str] = frozenset({
    "priority",
    "explanation",
    "matched_indicators",
    "method",
    "status",
    "base_priority",
    "escalations",
    "applied_rule",
    "category_used",
})
_DEPARTMENT_KEYS: frozenset[str] = frozenset({
    "recommended_department",
    "category",
    "reason",
    "alternative_departments",
    "status",
    "method",
})
_DUPLICATE_KEYS: frozenset[str] = frozenset({
    "is_duplicate",
    "similar_complaints",
    "highest_similarity",
    "explanation",
    "method",
    "status",
    "threshold",
    "compared_count",
    "skipped_empty_count",
})


@dataclass(frozen=True)
class ExplanationResult:
    """Structured explanation combining JanMitra service outputs.

    Attributes:
        category_explanation: Readable explanation of category classification.
        priority_explanation: Readable explanation of priority assignment.
        department_explanation: Readable explanation of department routing.
        duplicate_explanation: Readable explanation of duplicate check (or
            explicit note when unavailable).
        evidence: Structured factual evidence extracted directly from each
            supplied upstream result.
        overall_summary: Concise end-to-end summary for citizens and officials.
        method: Always ``"template_based_explanation_aggregator"`` (not an LLM).
    """

    category_explanation: str
    priority_explanation: str
    department_explanation: str
    duplicate_explanation: str
    evidence: dict[str, Any]
    overall_summary: str
    method: str = EXPLANATION_METHOD

    def to_dict(self) -> dict[str, Any]:
        """Serialize the explanation result to a JSON-compatible dictionary."""
        return {
            "category_explanation": self.category_explanation,
            "priority_explanation": self.priority_explanation,
            "department_explanation": self.department_explanation,
            "duplicate_explanation": self.duplicate_explanation,
            "evidence": dict(self.evidence),
            "overall_summary": self.overall_summary,
            "method": self.method,
        }


def get_explanation_engine_metadata() -> dict[str, Any]:
    """Return transparent metadata about the explanation engine."""
    return {
        "method": EXPLANATION_METHOD,
        "uses_generative_ai": False,
        "uses_trained_model": False,
        "inputs": [
            "classifier_result (optional)",
            "priority_result (optional)",
            "department_result (optional)",
            "duplicate_result (optional)",
        ],
        "note": (
            "Formats actual upstream outputs with deterministic templates. "
            "Heuristic confidence scores are explicitly distinguished from "
            "calibrated ML probabilities."
        ),
    }


def _normalize_result_input(
    obj: Any,
    *,
    label: str,
    recognized_keys: frozenset[str],
) -> dict[str, Any] | None:
    """Convert an upstream result object or mapping into a validated dict.

    Raises:
        TypeError: If ``obj`` is neither ``None``, a ``Mapping``, nor an object
            with a callable ``to_dict()`` returning a ``Mapping``.
        ValueError: If a non-empty mapping contains none of ``recognized_keys``.
    """
    if obj is None:
        return None

    if isinstance(obj, Mapping):
        data = dict(obj)
    elif hasattr(obj, "to_dict") and callable(obj.to_dict):
        converted = obj.to_dict()
        if not isinstance(converted, Mapping):
            raise TypeError(
                f"{label}.to_dict() must return a mapping, got {type(converted).__name__}."
            )
        data = dict(converted)
    else:
        raise TypeError(
            f"{label} must be a mapping, a result object with to_dict(), or None; "
            f"got {type(obj).__name__}."
        )

    if data and not recognized_keys.intersection(data.keys()):
        raise ValueError(
            f"{label} does not contain any recognized keys "
            f"(expected at least one of: {', '.join(sorted(recognized_keys))})."
        )
    return data


def _format_confidence_note(confidence: Any, confidence_type: Any) -> str:
    """Explicitly distinguish heuristic confidence from calibrated probability."""
    if not isinstance(confidence, (int, float)) or isinstance(confidence, bool):
        return "No confidence score was reported by the classifier."
    if confidence_type == "heuristic_estimate":
        return (
            f"Confidence score is {confidence:.2f} (heuristic estimate based on "
            "rule matches, NOT a calibrated ML probability)."
        )
    if confidence_type:
        return f"Confidence score is {confidence:.2f} (reported type: '{confidence_type}')."
    return (
        f"Confidence score is {confidence:.2f} (score type not specified; "
        "do not assume it is a calibrated ML probability)."
    )


def _format_category_section(data: dict[str, Any] | None) -> tuple[str, dict[str, Any] | None]:
    """Build explanation and factual evidence for classifier output."""
    if data is None:
        return "Category classification result was not provided.", None

    predicted = data.get("predicted_category")
    status = data.get("status")
    confidence = data.get("confidence")
    confidence_type = data.get("confidence_type")
    method = data.get("method")
    matched_terms = data.get("matched_terms") or {}
    category_scores = data.get("category_scores") or {}
    candidates = data.get("candidate_categories") or []
    upstream_explanation = data.get("explanation")

    evidence = {
        "status": status,
        "predicted_category": predicted,
        "confidence": confidence,
        "confidence_type": confidence_type,
        "method": method,
        "matched_terms": matched_terms,
        "category_scores": category_scores,
        "candidate_categories": list(candidates),
    }

    conf_note = _format_confidence_note(confidence, confidence_type)
    method_note = f" Source method: '{method}'." if method else ""

    if status == "classified" and predicted:
        terms = matched_terms.get(predicted) or []
        terms_text = (
            ", ".join(repr(t) for t in terms)
            if terms
            else "no individual matched terms recorded"
        )
        score = category_scores.get(predicted)
        score_text = f" (score {score:.2f})" if isinstance(score, (int, float)) else ""
        text = (
            f"The complaint was classified as '{predicted}'{score_text} based on "
            f"actual matched terms: {terms_text}. {conf_note}{method_note}"
        )
        return text, evidence

    if status == "ambiguous":
        if candidates:
            cand_details = []
            for cand in candidates:
                score = category_scores.get(cand)
                if isinstance(score, (int, float)):
                    cand_details.append(f"'{cand}' (score {score:.2f})")
                else:
                    cand_details.append(f"'{cand}'")
            cand_text = ", ".join(cand_details)
        else:
            cand_text = "unspecified competing categories"
        text = (
            f"No single category was forced because the classification was ambiguous "
            f"between {cand_text}. Manual review is recommended. {conf_note}{method_note}"
        )
        return text, evidence

    detail = f" Upstream note: {upstream_explanation}" if upstream_explanation else ""
    status_label = status or "unassigned"
    text = (
        f"No category was assigned (status: '{status_label}'). "
        f"{conf_note}{detail}{method_note}"
    )
    return text, evidence


def _format_priority_section(data: dict[str, Any] | None) -> tuple[str, dict[str, Any] | None]:
    """Build explanation and factual evidence for priority engine output."""
    if data is None:
        return "Priority assessment result was not provided.", None

    priority = data.get("priority")
    status = data.get("status")
    base_priority = data.get("base_priority")
    escalations = data.get("escalations") or []
    applied_rule = data.get("applied_rule")
    matched_indicators = data.get("matched_indicators") or {}
    category_used = data.get("category_used")
    method = data.get("method")
    upstream_explanation = data.get("explanation")

    evidence = {
        "status": status,
        "priority": priority,
        "base_priority": base_priority,
        "applied_rule": applied_rule,
        "escalations": list(escalations),
        "matched_indicators": matched_indicators,
        "category_used": category_used,
        "method": method,
    }

    method_note = f" Source method: '{method}'." if method else ""
    prob_note = " Priority assignment does not use a calibrated ML probability or confidence score."

    if priority is None:
        detail = f" Upstream note: {upstream_explanation}" if upstream_explanation else ""
        status_label = status or "unassigned"
        return (
            f"No priority was assigned (status: '{status_label}')."
            f"{prob_note}{detail}{method_note}",
            evidence,
        )

    parts = [f"Priority was assessed as '{priority}'"]
    if base_priority and base_priority != priority:
        parts.append(f"(escalated from base priority '{base_priority}')")
    elif base_priority:
        parts.append(f"(base priority '{base_priority}')")
    sentence = " ".join(parts) + "."

    if applied_rule:
        sentence += f" Applied rule: '{applied_rule}'."
    if matched_indicators:
        ind_summary = "; ".join(
            f"{dim}: {', '.join(repr(item) for item in items)}"
            for dim, items in matched_indicators.items()
            if items
        )
        if ind_summary:
            sentence += f" Matched indicators — {ind_summary}."
    if escalations:
        sentence += f" Escalation note(s): {'; '.join(str(e) for e in escalations)}."
    sentence += prob_note
    if upstream_explanation and "Ignored non-active indicator(s):" in str(upstream_explanation):
        idx = str(upstream_explanation).find("Ignored non-active indicator(s):")
        end = str(upstream_explanation).find(" Method:", idx)
        ignored = (
            str(upstream_explanation)[idx:end].strip()
            if end != -1
            else str(upstream_explanation)[idx:].strip()
        )
        sentence += f" {ignored}"
    sentence += method_note
    return sentence, evidence


def _format_department_section(data: dict[str, Any] | None) -> tuple[str, dict[str, Any] | None]:
    """Build explanation and factual evidence for department router output."""
    if data is None:
        return "Department recommendation result was not provided.", None

    recommended = data.get("recommended_department")
    category = data.get("category")
    reason = data.get("reason")
    alternatives = data.get("alternative_departments") or []
    status = data.get("status")
    method = data.get("method")

    evidence = {
        "status": status,
        "recommended_department": recommended,
        "category": category,
        "alternative_departments": list(alternatives),
        "method": method,
    }

    method_note = f" Source method: '{method}'." if method else ""

    if status == "routed" and recommended:
        cat_label = f" for category '{category}'" if category else ""
        text = f"Recommended department{cat_label}: '{recommended}'."
        if reason:
            text += f" Reason: {reason}"
        if alternatives:
            alt_text = ", ".join(f"'{alt}'" for alt in alternatives)
            text += f" Related alternative department(s): {alt_text}."
        return text, evidence

    if status == "ambiguous_category":
        text = "No single department was assigned because the complaint category is ambiguous."
        if alternatives:
            alt_text = ", ".join(f"'{alt}'" for alt in alternatives)
            text += f" Candidate departments for manual review: {alt_text}."
        if reason:
            text += f" Reason: {reason}"
        return text, evidence

    status_label = status or "unassigned"
    text = f"No department was recommended (status: '{status_label}')."
    if reason:
        text += f" Reason: {reason}"
    elif method_note:
        text += method_note
    return text, evidence


def _format_duplicate_section(data: dict[str, Any] | None) -> tuple[str, dict[str, Any] | None]:
    """Build explanation and factual evidence for duplicate detector output."""
    if data is None:
        return "Duplicate detection was not run or no result was provided.", None

    is_duplicate = data.get("is_duplicate")
    similar = data.get("similar_complaints") or []
    highest = data.get("highest_similarity")
    threshold = data.get("threshold")
    compared_count = data.get("compared_count")
    skipped_empty = data.get("skipped_empty_count")
    status = data.get("status")
    method = data.get("method")
    upstream_explanation = data.get("explanation")

    evidence = {
        "status": status,
        "is_duplicate": is_duplicate,
        "similar_complaints": [dict(item) if isinstance(item, Mapping) else item for item in similar],
        "highest_similarity": highest,
        "threshold": threshold,
        "compared_count": compared_count,
        "skipped_empty_count": skipped_empty,
        "method": method,
    }

    method_note = f" Source method: '{method}'." if method else ""

    if is_duplicate:
        items_text = []
        for entry in similar:
            if isinstance(entry, Mapping):
                cid = entry.get("id", "unknown")
                sim = entry.get("similarity")
                if isinstance(sim, (int, float)):
                    items_text.append(f"'{cid}' (similarity {sim:.4f})")
                else:
                    items_text.append(f"'{cid}'")
            else:
                items_text.append(repr(entry))
        joined = ", ".join(items_text) if items_text else "details unavailable"
        thresh_note = (
            f" at threshold {threshold:.2f}" if isinstance(threshold, (int, float)) else ""
        )
        return (
            f"Potential duplicate candidate(s) flagged{thresh_note}: {joined}. "
            "These are lexical similarity matches for human review only and are "
            f"not automatically merged or deleted.{method_note}",
            evidence,
        )

    if status == "no_duplicate_found":
        sim_note = (
            f"highest similarity was {highest:.4f}"
            if isinstance(highest, (int, float))
            else "no match exceeded threshold"
        )
        thresh_note = (
            f" (threshold {threshold:.2f})" if isinstance(threshold, (int, float)) else ""
        )
        count_note = (
            f" across {compared_count} compared complaint(s)"
            if isinstance(compared_count, int)
            else ""
        )
        return (
            f"No potential duplicates found{count_note}; {sim_note}{thresh_note}.{method_note}",
            evidence,
        )

    detail = f" Upstream note: {upstream_explanation}" if upstream_explanation else ""
    status_label = status or "unavailable"
    return (
        f"Duplicate check did not produce matches (status: '{status_label}').{detail}{method_note}",
        evidence,
    )


def _build_overall_summary(
    *,
    category_data: dict[str, Any] | None,
    priority_data: dict[str, Any] | None,
    department_data: dict[str, Any] | None,
    duplicate_data: dict[str, Any] | None,
) -> str:
    """Create a concise, plain-language summary for citizens and officials."""
    segments: list[str] = []

    if category_data is None:
        segments.append("Category: not provided.")
    elif category_data.get("status") == "classified" and category_data.get("predicted_category"):
        cat = category_data["predicted_category"]
        conf = category_data.get("confidence")
        ctype = category_data.get("confidence_type")
        if isinstance(conf, (int, float)) and not isinstance(conf, bool):
            label = "heuristic confidence" if ctype == "heuristic_estimate" else "confidence"
            segments.append(f"Category: {cat} ({label} {conf:.2f}, not a calibrated probability).")
        else:
            segments.append(f"Category: {cat}.")
    elif category_data.get("status") == "ambiguous":
        cands = ", ".join(category_data.get("candidate_categories") or []) or "multiple categories"
        segments.append(f"Category: ambiguous ({cands}) — manual review needed.")
    else:
        segments.append(
            f"Category: unassigned (status: {category_data.get('status') or 'unassigned'})."
        )

    if priority_data is None:
        segments.append("Priority: not provided.")
    elif priority_data.get("priority"):
        segments.append(f"Priority: {priority_data['priority']} (rule-based, no probability score).")
    else:
        segments.append(
            f"Priority: unassigned (status: {priority_data.get('status') or 'unassigned'})."
        )

    if department_data is None:
        segments.append("Department: not provided.")
    elif department_data.get("status") == "routed" and department_data.get("recommended_department"):
        segments.append(f"Department: {department_data['recommended_department']}.")
    elif department_data.get("status") == "ambiguous_category":
        alts = ", ".join(department_data.get("alternative_departments") or []) or "multiple options"
        segments.append(f"Department: manual review needed ({alts}).")
    else:
        segments.append(
            f"Department: unassigned (status: {department_data.get('status') or 'unassigned'})."
        )

    if duplicate_data is None:
        segments.append("Duplicates: not checked.")
    elif duplicate_data.get("is_duplicate"):
        count = len(duplicate_data.get("similar_complaints") or [])
        segments.append(
            f"Duplicates: {count} candidate(s) flagged for human review."
        )
    elif duplicate_data.get("status") == "no_duplicate_found":
        segments.append("Duplicates: none above threshold.")
    else:
        segments.append(
            f"Duplicates: not evaluated (status: {duplicate_data.get('status') or 'unavailable'})."
        )

    segments.append(
        "Generated using deterministic templates from actual module outputs (no generative AI/LLM)."
    )
    return " ".join(segments)


def generate_explanation(
    *,
    classifier_result: Mapping[str, Any] | Any | None = None,
    priority_result: Mapping[str, Any] | Any | None = None,
    department_result: Mapping[str, Any] | Any | None = None,
    duplicate_result: Mapping[str, Any] | Any | None = None,
) -> ExplanationResult:
    """Combine outputs from JanMitra's analysis modules into a readable explanation.

    Args:
        classifier_result: Optional result object or dict from ``classifier.py``.
        priority_result: Optional result object or dict from ``priority_engine.py``.
        department_result: Optional result object or dict from ``department_router.py``.
        duplicate_result: Optional result object or dict from ``duplicate_detector.py``.

    Returns:
        :class:`ExplanationResult` grounded strictly in supplied outputs.

    Raises:
        TypeError: If any argument is not ``None``, a mapping, or an object with
            a callable ``to_dict()`` returning a mapping.
        ValueError: If a non-empty mapping contains no recognized keys for its
            corresponding module.
    """
    category_data = _normalize_result_input(
        classifier_result, label="classifier_result", recognized_keys=_CLASSIFIER_KEYS
    )
    priority_data = _normalize_result_input(
        priority_result, label="priority_result", recognized_keys=_PRIORITY_KEYS
    )
    department_data = _normalize_result_input(
        department_result, label="department_result", recognized_keys=_DEPARTMENT_KEYS
    )
    duplicate_data = _normalize_result_input(
        duplicate_result, label="duplicate_result", recognized_keys=_DUPLICATE_KEYS
    )

    category_explanation, category_evidence = _format_category_section(category_data)
    priority_explanation, priority_evidence = _format_priority_section(priority_data)
    department_explanation, department_evidence = _format_department_section(department_data)
    duplicate_explanation, duplicate_evidence = _format_duplicate_section(duplicate_data)

    evidence = {
        "classification": category_evidence,
        "priority": priority_evidence,
        "department": department_evidence,
        "duplicate_check": duplicate_evidence,
    }
    overall_summary = _build_overall_summary(
        category_data=category_data,
        priority_data=priority_data,
        department_data=department_data,
        duplicate_data=duplicate_data,
    )
    return ExplanationResult(
        category_explanation=category_explanation,
        priority_explanation=priority_explanation,
        department_explanation=department_explanation,
        duplicate_explanation=duplicate_explanation,
        evidence=evidence,
        overall_summary=overall_summary,
        method=EXPLANATION_METHOD,
    )
