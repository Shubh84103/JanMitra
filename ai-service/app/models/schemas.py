"""Pydantic request and response schemas for the JanMitra AI FastAPI service."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

_AREA_SCOPES = frozenset({
    "individual",
    "household",
    "single",
    "localized",
    "street",
    "block",
    "building",
    "neighborhood",
    "neighbourhood",
    "colony",
    "ward",
    "city",
    "widespread",
    "critical_facility",
})

_SEVERITY_LEVELS: dict[str, str] = {
    "low": "Low",
    "medium": "Medium",
    "high": "High",
    "critical": "Critical",
}


class ExistingComplaintItem(BaseModel):
    """Existing complaint record supplied for duplicate-candidate detection."""

    id: str | int = Field(
        ...,
        description="Non-empty string or integer identifier for an existing complaint.",
    )
    title: str | None = Field(default=None)
    description: str | None = Field(
        default="",
        description="Complaint description text (empty or null records are skipped safely).",
    )
    category: str | None = Field(default=None)
    status: str | None = Field(default=None)
    latitude: float | None = Field(default=None)
    longitude: float | None = Field(default=None)
    submitted_at: str | None = Field(default=None)

    @field_validator("id", mode="before")
    @classmethod
    def validate_id(cls, value: Any) -> str | int:
        if isinstance(value, bool) or value is None:
            raise ValueError("Complaint id must be a non-empty string or integer.")
        if isinstance(value, int):
            return value
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                raise ValueError("Complaint id must not be blank.")
            return stripped
        raise ValueError("Complaint id must be a non-empty string or integer.")


class ComplaintContext(BaseModel):
    """Optional structured context passed to ``priority_engine.predict_priority``."""

    duration_days: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    duration_hours: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    affected_people: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    area_scope: str | None = Field(
        default=None,
        description=(
            "One of: individual, household, single, localized, street, block, "
            "building, neighborhood, neighbourhood, colony, ward, city, "
            "widespread, critical_facility."
        ),
    )
    life_danger: bool | None = None
    immediate_danger: bool | None = None
    essential_service_disrupted: bool | None = None
    severity: Literal["Low", "Medium", "High", "Critical"] | None = None

    @field_validator("area_scope", mode="before")
    @classmethod
    def validate_area_scope(cls, value: Any) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("area_scope must be a string.")
        normalized = value.strip().lower()
        if normalized not in _AREA_SCOPES:
            raise ValueError(
                f"Unsupported area_scope {value!r}. Expected one of {sorted(_AREA_SCOPES)}."
            )
        return normalized

    @field_validator("severity", mode="before")
    @classmethod
    def validate_severity(cls, value: Any) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("severity must be a string.")
        normalized = value.strip().lower()
        if normalized not in _SEVERITY_LEVELS:
            raise ValueError(
                f"Unsupported severity {value!r}. Expected one of Low, Medium, High, Critical."
            )
        return _SEVERITY_LEVELS[normalized]


class AnalyzeComplaintRequest(BaseModel):
    """Request body for ``POST /api/ai/analyze``."""

    title: str | None = Field(default=None)
    description: str = Field(
        ...,
        description="Citizen complaint text to analyze.",
    )
    claimed_category: str | None = Field(default=None)
    latitude: float | None = Field(default=None)
    longitude: float | None = Field(default=None)
    city: str | None = Field(default=None)
    submitted_at: str | None = Field(default=None)
    image_metadata: dict[str, Any] | None = Field(default=None)
    reporter_history: list[dict[str, Any]] | None = Field(default=None)
    context: ComplaintContext | None = Field(
        default=None,
        description="Optional structured context for priority assessment.",
    )
    existing_complaints: list[ExistingComplaintItem] | None = Field(
        default=None,
        description="Optional list of existing complaints for duplicate-candidate detection.",
    )
    duplicate_threshold: float | None = Field(
        default=None,
        gt=0.0,
        le=1.0,
        allow_inf_nan=False,
        description="Optional cosine similarity threshold in (0.0, 1.0] for duplicate detection.",
    )

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError(
                "Complaint description cannot be empty or contain only whitespace."
            )
        return stripped


class SimilarComplaintResponse(BaseModel):
    """Duplicate candidate entry returned by ``duplicate_detector``."""

    id: str
    title: str | None = None
    status: str | None = None
    similarity: float
    dense_similarity: float | None = None
    distance_km: float | None = None
    shared_terms: list[str] = Field(default_factory=list)
    shared_concepts: list[str] = Field(default_factory=list)
    explanation: str | None = None


class DuplicateAnalysisResponse(BaseModel):
    """Duplicate detection summary for the analyzed complaint."""

    evaluated: bool
    status: str
    is_duplicate: bool
    possible_duplicate: bool = False
    highest_similarity: float
    threshold: float | None = None
    compared_count: int = 0
    skipped_empty_count: int = 0
    similar_complaints: list[SimilarComplaintResponse] = Field(default_factory=list)
    warning_message: str | None = None
    method: str | None = None
    explanation: str
    uses_dense_embeddings: bool = False
    fallback_used: bool = True
    dense_embedding_status: str | None = None
    dense_embedding_model: str | None = None
    dense_embedding_error: str | None = None


class LanguageInfoResponse(BaseModel):
    """Language detection and processing summary from ``language_processor``."""

    detected_language: str | None
    language_code: str | None
    confidence: float
    confidence_type: str
    original_text: str
    processed_text: str
    status: str
    method: str
    requires_translation: bool
    translation_applied: bool
    translator_name: str | None = None
    script_breakdown: dict[str, int]
    explanation: str


class ExplanationResponse(BaseModel):
    """Structured explainability output from ``explanation_engine``."""

    category_explanation: str
    priority_explanation: str
    department_explanation: str
    duplicate_explanation: str
    evidence: dict[str, Any]
    overall_summary: str
    method: str


class AnalyzeComplaintResponse(BaseModel):
    """Structured response returned by ``POST /api/ai/analyze``."""

    category: str | None
    category_status: str
    candidate_categories: list[str]
    priority: str | None
    priority_status: str
    base_priority: str | None
    priority_escalations: list[str]
    recommended_department: str | None
    department_status: str
    alternative_departments: list[str]
    confidence: float
    confidence_type: str
    duplicate: DuplicateAnalysisResponse
    suspicious_screening: dict[str, Any] | None = None
    language: LanguageInfoResponse
    explanation: ExplanationResponse
    methods: dict[str, str | None]


class HealthResponse(BaseModel):
    """Response payload for ``GET /health``."""

    status: str
    service: str
    version: str
    environment: str
    timestamp: str
