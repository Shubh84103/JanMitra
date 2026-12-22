"""API routes for complaint analysis in the JanMitra AI service."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, status

from app.models.schemas import (
    AnalyzeComplaintRequest,
    AnalyzeComplaintResponse,
    DuplicateAnalysisResponse,
    ExplanationResponse,
    LanguageInfoResponse,
    SimilarComplaintResponse,
)
from app.services.classifier import classify_complaint
from app.services.department_router import route_from_classification
from app.services.duplicate_detector import (
    DEFAULT_SIMILARITY_THRESHOLD,
    detect_semantic_duplicate_complaints,
)
from app.services.explanation_engine import generate_explanation
from app.services.fraud_screener import screen_grievance_risk
from app.services.language_processor import process_complaint_language
from app.services.priority_engine import predict_priority

router = APIRouter(prefix="/api/ai", tags=["Analysis"])


@router.post(
    "/analyze",
    response_model=AnalyzeComplaintResponse,
    summary="Analyze a citizen complaint",
    description=(
        "Runs language processing, category classification, priority assessment, "
        "department routing, optional duplicate-candidate detection, and "
        "deterministic explanation generation. Empty or whitespace-only "
        "descriptions are rejected with HTTP 422."
    ),
)
def analyze_complaint(payload: AnalyzeComplaintRequest) -> AnalyzeComplaintResponse:
    """Analyze a citizen complaint using the six existing JanMitra service modules."""
    try:
        # 1. Language detection / safe normalization (never pretends detection is translation).
        language_result = process_complaint_language(payload.description)
        analysis_text = language_result.processed_text

        # 2. Category classification (rule-based baseline; heuristic confidence).
        classification_result = classify_complaint(analysis_text)

        # 3. Priority assessment (rule-based baseline; no statistical confidence score).
        context_dict = (
            payload.context.model_dump(exclude_none=True)
            if payload.context is not None
            else None
        )
        priority_result = predict_priority(
            analysis_text,
            category=classification_result.predicted_category,
            context=context_dict,
        )

        # 4. Department recommendation (maps classifier result without reclassifying).
        department_result = route_from_classification(classification_result)

        # 5. Optional duplicate-candidate detection (only when existing_complaints provided).
        duplicate_result = None
        if payload.existing_complaints is not None:
            existing_records = [
                {
                    "id": item.id,
                    "title": item.title,
                    "description": item.description,
                    "category": item.category,
                    "status": item.status,
                    "latitude": item.latitude,
                    "longitude": item.longitude,
                    "submitted_at": item.submitted_at,
                }
                for item in payload.existing_complaints
            ]
            threshold = (
                payload.duplicate_threshold
                if payload.duplicate_threshold is not None
                else DEFAULT_SIMILARITY_THRESHOLD
            )
            duplicate_result = detect_semantic_duplicate_complaints(
                title=payload.title,
                description=analysis_text,
                category=payload.claimed_category,
                latitude=payload.latitude,
                longitude=payload.longitude,
                submitted_at=payload.submitted_at,
                existing_complaints=existing_records,
                threshold=threshold,
            )

        # 6. Suspicious / risk screening (human-in-the-loop only).
        screening_result = screen_grievance_risk(
            title=payload.title,
            description=payload.description,
            claimed_category=payload.claimed_category,
            predicted_category=classification_result.predicted_category,
            classifier_confidence=classification_result.confidence,
            latitude=payload.latitude,
            longitude=payload.longitude,
            city=payload.city,
            submitted_at=payload.submitted_at,
            image_metadata=payload.image_metadata,
            reporter_history=payload.reporter_history,
        )

        # 7. Deterministic explanation aggregation (no generative AI/LLM).
        explanation_result = generate_explanation(
            classifier_result=classification_result,
            priority_result=priority_result,
            department_result=department_result,
            duplicate_result=duplicate_result,
        )
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    if duplicate_result is not None:
        duplicate_response = DuplicateAnalysisResponse(
            evaluated=True,
            status=duplicate_result.status,
            is_duplicate=duplicate_result.is_duplicate,
            possible_duplicate=duplicate_result.possible_duplicate,
            highest_similarity=duplicate_result.highest_similarity,
            threshold=duplicate_result.threshold,
            compared_count=duplicate_result.compared_count,
            skipped_empty_count=duplicate_result.skipped_empty_count,
            similar_complaints=[
                SimilarComplaintResponse(
                    id=str(item["id"]),
                    title=item.get("title"),
                    status=item.get("status"),
                    similarity=item["similarity"],
                    dense_similarity=item.get("dense_similarity"),
                    distance_km=item.get("distance_km"),
                    shared_terms=item.get("shared_terms", []),
                    shared_concepts=item.get("shared_concepts", []),
                    explanation=item.get("explanation"),
                )
                for item in duplicate_result.similar_complaints
            ],
            warning_message=duplicate_result.warning_message,
            method=duplicate_result.method,
            explanation=duplicate_result.explanation,
            uses_dense_embeddings=duplicate_result.uses_dense_embeddings,
            fallback_used=duplicate_result.fallback_used,
            dense_embedding_status=duplicate_result.dense_embedding_status,
            dense_embedding_model=duplicate_result.dense_embedding_model,
            dense_embedding_error=duplicate_result.dense_embedding_error,
        )
    else:
        duplicate_response = DuplicateAnalysisResponse(
            evaluated=False,
            status="not_requested",
            is_duplicate=False,
            possible_duplicate=False,
            highest_similarity=0.0,
            threshold=None,
            compared_count=0,
            skipped_empty_count=0,
            similar_complaints=[],
            method=None,
            explanation=(
                "Duplicate detection was not run because no existing_complaints "
                "collection was provided in the request."
            ),
        )

    language_response = LanguageInfoResponse(
        detected_language=language_result.detected_language,
        language_code=language_result.language_code,
        confidence=language_result.confidence,
        confidence_type=language_result.confidence_type,
        original_text=language_result.original_text,
        processed_text=language_result.processed_text,
        status=language_result.status,
        method=language_result.method,
        requires_translation=language_result.requires_translation,
        translation_applied=language_result.translation_applied,
        translator_name=language_result.translator_name,
        script_breakdown=dict(language_result.script_breakdown),
        explanation=language_result.explanation,
    )

    explanation_response = ExplanationResponse(
        category_explanation=explanation_result.category_explanation,
        priority_explanation=explanation_result.priority_explanation,
        department_explanation=explanation_result.department_explanation,
        duplicate_explanation=explanation_result.duplicate_explanation,
        evidence=dict(explanation_result.evidence),
        overall_summary=explanation_result.overall_summary,
        method=explanation_result.method,
    )

    return AnalyzeComplaintResponse(
        category=classification_result.predicted_category,
        category_status=classification_result.status,
        candidate_categories=list(classification_result.candidate_categories),
        priority=priority_result.priority,
        priority_status=priority_result.status,
        base_priority=priority_result.base_priority,
        priority_escalations=list(priority_result.escalations),
        recommended_department=department_result.recommended_department,
        department_status=department_result.status,
        alternative_departments=list(department_result.alternative_departments),
        confidence=classification_result.confidence,
        confidence_type=classification_result.confidence_type,
        duplicate=duplicate_response,
        suspicious_screening=screening_result.to_dict(),
        language=language_response,
        explanation=explanation_response,
        methods={
            "language_processor": language_result.method,
            "classifier": classification_result.method,
            "priority_engine": priority_result.method,
            "department_router": department_result.method,
            "duplicate_detector": (
                duplicate_result.method if duplicate_result is not None else None
            ),
            "fraud_screener": screening_result.method,
            "explanation_engine": explanation_result.method,
        },
    )
