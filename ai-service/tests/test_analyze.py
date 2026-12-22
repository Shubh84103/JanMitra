"""Integration tests for the JanMitra FastAPI service."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import _resolve_cors_origins, app
from app.models.schemas import AnalyzeComplaintResponse, HealthResponse

client = TestClient(app)


def test_root_endpoint() -> None:
    response = client.get("/")

    assert response.status_code == 200
    body = response.json()
    assert body["service"] == "janmitra-ai-service"
    assert body["message"] == "JanMitra AI Service is running"


def test_health_endpoint() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "janmitra-ai-service"
    assert body["version"] == "0.1.0"
    assert "environment" in body
    assert "timestamp" in body


def test_analyze_full_pipeline_with_duplicates() -> None:
    payload = {
        "description": "Garbage accumulating near the bus stop",
        "context": {"duration_days": 2},
        "existing_complaints": [
            {"id": "C-101", "description": "Garbage accumulated near the bus stop"},
            {"id": "C-102", "description": "Frequent power outages in Sector 4"},
        ],
        "duplicate_threshold": 0.55,
    }
    response = client.post("/api/ai/analyze", json=payload)

    assert response.status_code == 200
    body = response.json()
    assert body["category"] == "Sanitation"
    assert body["category_status"] == "classified"
    assert body["priority"] == "Medium"
    assert body["priority_status"] == "assessed"
    assert body["recommended_department"] == "Sanitation and Solid Waste Management Department"
    assert body["department_status"] == "routed"
    assert body["confidence_type"] == "heuristic_estimate"
    assert 0.0 < body["confidence"] <= 0.95

    assert body["duplicate"]["evaluated"] is True
    assert body["duplicate"]["status"] == "duplicate_found"
    assert body["duplicate"]["is_duplicate"] is True
    assert body["duplicate"]["similar_complaints"][0]["id"] == "C-101"

    assert body["language"]["detected_language"] == "English"
    assert body["language"]["language_code"] == "en"
    assert body["language"]["status"] == "processed"
    assert body["language"]["requires_translation"] is False

    assert body["explanation"]["method"] == "template_based_explanation_aggregator"
    assert "no generative ai/llm" in body["explanation"]["overall_summary"].lower()
    assert "not a calibrated ml probability" in body["explanation"]["category_explanation"].lower()


def test_analyze_without_existing_complaints() -> None:
    response = client.post(
        "/api/ai/analyze",
        json={"description": "Major water pipeline burst at the hospital"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["category"] == "Water Supply"
    assert body["base_priority"] == "High"
    assert body["priority"] == "Critical"
    assert body["recommended_department"] == "Water Supply and Sewerage Board"
    assert body["duplicate"]["evaluated"] is False
    assert body["duplicate"]["status"] == "not_requested"
    assert body["duplicate"]["is_duplicate"] is False
    assert body["duplicate"]["similar_complaints"] == []


def test_analyze_with_empty_existing_complaints_list() -> None:
    response = client.post(
        "/api/ai/analyze",
        json={
            "description": "Major pothole on the main road",
            "existing_complaints": [],
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["category"] == "Roads and Infrastructure"
    assert body["duplicate"]["evaluated"] is True
    assert body["duplicate"]["status"] == "no_existing_complaints"
    assert body["duplicate"]["is_duplicate"] is False


def test_analyze_ambiguous_classification() -> None:
    response = client.post(
        "/api/ai/analyze",
        json={"description": "No water supply and power outage since last night."},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["category"] is None
    assert body["category_status"] == "ambiguous"
    assert set(body["candidate_categories"]) == {"Electricity", "Water Supply"}
    assert body["recommended_department"] is None
    assert body["department_status"] == "ambiguous_category"
    assert set(body["alternative_departments"]) == {
        "Electricity and Power Supply Department",
        "Water Supply and Sewerage Board",
    }
    assert "ambiguous" in body["explanation"]["category_explanation"].lower()


def test_analyze_empty_description_rejected() -> None:
    for blank in ("", "   ", "\t\n  ", " \n\t "):
        response = client.post("/api/ai/analyze", json={"description": blank})
        assert response.status_code == 422
        assert (
            "Complaint description cannot be empty or contain only whitespace."
            in response.text
        )


def test_analyze_strips_whitespace_and_converts_integer_duplicate_id() -> None:
    response = client.post(
        "/api/ai/analyze",
        json={
            "description": "  Garbage accumulating near the bus stop \n\t",
            "existing_complaints": [
                {"id": 101, "description": "Garbage accumulated near the bus stop"},
            ],
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["language"]["original_text"] == "Garbage accumulating near the bus stop"
    assert body["category"] == "Sanitation"
    assert body["duplicate"]["is_duplicate"] is True
    assert body["duplicate"]["similar_complaints"][0]["id"] == "101"
    assert isinstance(body["duplicate"]["similar_complaints"][0]["id"], str)


def test_analyze_telugu_and_hindi_flag_translation_required() -> None:
    te_text = "బస్సు స్టాప్ దగ్గర చెత్త పేరుకుపోయింది"
    te_res = client.post("/api/ai/analyze", json={"description": te_text})
    assert te_res.status_code == 200
    te_body = te_res.json()
    assert te_body["language"]["detected_language"] == "Telugu"
    assert te_body["language"]["language_code"] == "te"
    assert te_body["language"]["status"] == "translation_required"
    assert te_body["language"]["requires_translation"] is True
    assert te_body["language"]["processed_text"] == te_text
    assert te_body["category"] is None

    hi_text = "बस स्टॉप के पास कचरा जमा हो गया है"
    hi_res = client.post("/api/ai/analyze", json={"description": hi_text})
    assert hi_res.status_code == 200
    hi_body = hi_res.json()
    assert hi_body["language"]["detected_language"] == "Hindi"
    assert hi_body["language"]["language_code"] == "hi"
    assert hi_body["language"]["status"] == "translation_required"
    assert hi_body["language"]["requires_translation"] is True
    assert hi_body["language"]["processed_text"] == hi_text
    assert hi_body["category"] is None


def test_analyze_critical_precedence_and_duplicate_threshold() -> None:
    response = client.post(
        "/api/ai/analyze",
        json={
            "description": "Minor road damage and exposed live electrical wire",
            "existing_complaints": [
                {"id": "C-900", "description": "Minor road damage near market"}
            ],
            "duplicate_threshold": 0.95,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["priority"] == "Critical"
    assert body["duplicate"]["evaluated"] is True
    assert body["duplicate"]["is_duplicate"] is False
    assert body["duplicate"]["status"] == "no_duplicate_found"


def test_analyze_invalid_inputs_return_422() -> None:
    bad_payloads = [
        {},
        {"description": 123},
        {"description": "Pothole", "context": {"duration_days": -1}},
        {"description": "Pothole", "context": {"area_scope": "planet"}},
        {"description": "Pothole", "duplicate_threshold": 0.0},
        {"description": "Pothole", "duplicate_threshold": 1.5},
        {"description": "Pothole", "existing_complaints": [{"id": "   ", "description": "x"}]},
        {"description": "Pothole", "existing_complaints": [{"id": True, "description": "x"}]},
    ]
    for bad in bad_payloads:
        res = client.post("/api/ai/analyze", json=bad)
        assert res.status_code == 422, f"Expected 422 for {bad}, got {res.status_code}: {res.text}"


def test_cors_never_defaults_to_wildcard() -> None:
    origins = _resolve_cors_origins()
    assert "*" not in origins


def test_openapi_and_docs_register_all_endpoints() -> None:
    docs_res = client.get("/docs")
    assert docs_res.status_code == 200

    openapi_res = client.get("/openapi.json")
    assert openapi_res.status_code == 200
    paths = openapi_res.json()["paths"]
    assert "get" in paths["/"]
    assert "get" in paths["/health"]
    assert "post" in paths["/api/ai/analyze"]


def test_responses_conform_to_pydantic_schemas() -> None:
    health_res = client.get("/health")
    assert health_res.status_code == 200
    health_model = HealthResponse.model_validate(health_res.json())
    assert health_model.status == "ok"

    analyze_res = client.post(
        "/api/ai/analyze",
        json={
            "description": "Garbage accumulating near the bus stop",
            "existing_complaints": [
                {"id": "C-101", "description": "Garbage accumulated near the bus stop"},
                {"id": "C-102", "description": ""},
            ],
        },
    )
    assert analyze_res.status_code == 200
    analyze_model = AnalyzeComplaintResponse.model_validate(analyze_res.json())
    assert analyze_model.category == "Sanitation"
    assert analyze_model.duplicate.skipped_empty_count == 1

    amb_res = client.post(
        "/api/ai/analyze",
        json={"description": "No water supply and power outage since last night."},
    )
    assert amb_res.status_code == 200
    amb_model = AnalyzeComplaintResponse.model_validate(amb_res.json())
    assert amb_model.category is None
    assert amb_model.category_status == "ambiguous"


def test_malformed_json_returns_422() -> None:
    res = client.post(
        "/api/ai/analyze",
        content="{invalid json",
        headers={"Content-Type": "application/json"},
    )
    assert res.status_code == 422


def test_cors_production_requires_explicit_origins(monkeypatch) -> None:
    import importlib
    import app.main as main_module

    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    reloaded = importlib.reload(main_module)
    try:
        assert reloaded._resolve_cors_origins() == []
        monkeypatch.setenv("ALLOWED_ORIGINS", "*, https://janmitra.example.gov.in")
        assert reloaded._resolve_cors_origins() == ["https://janmitra.example.gov.in"]
    finally:
        monkeypatch.setenv("ENVIRONMENT", "development")
        monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
        importlib.reload(main_module)
