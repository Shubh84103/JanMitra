"""FastAPI entrypoint for the JanMitra AI service."""

from __future__ import annotations

from datetime import datetime, timezone
import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.models.schemas import HealthResponse
from app.routes.analyze import router as analyze_router

load_dotenv()

SERVICE_NAME = "janmitra-ai-service"
SERVICE_VERSION = "0.1.0"
ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()


def _resolve_cors_origins() -> list[str]:
    """Return explicitly allowed CORS origins without wildcard production access.

    Development configuration:
        - Reads comma-separated ``ALLOWED_ORIGINS`` if provided.
        - Otherwise, when ``ENVIRONMENT`` is ``development``, ``dev``, or
          ``local``, allows only the local backend (``BACKEND_URL``, default
          ``http://localhost:5000``) and frontend (``FRONTEND_URL``, default
          ``http://localhost:5173``).
        - Outside development, allows no origins unless ``ALLOWED_ORIGINS`` is
          explicitly configured (never defaults to ``*``).
    """
    raw_origins = os.getenv("ALLOWED_ORIGINS", "").strip()
    if raw_origins:
        return [
            origin.strip()
            for origin in raw_origins.split(",")
            if origin.strip() and origin.strip() != "*"
        ]

    if ENVIRONMENT in {"development", "dev", "local"}:
        backend_url = os.getenv("BACKEND_URL", "http://localhost:5000").strip()
        frontend_url = os.getenv("FRONTEND_URL", "http://localhost:5173").strip()
        return list(dict.fromkeys(url for url in (backend_url, frontend_url) if url))

    return []


app = FastAPI(
    title="JanMitra AI Service",
    description=(
        "Rule-based citizen grievance classification, priority assessment, "
        "department recommendation, lightweight duplicate-candidate detection, "
        "Unicode script language detection, and template-based explanation API."
    ),
    version=SERVICE_VERSION,
)

# Development-scoped CORS configuration (no unrestricted wildcard origins).
allowed_origins = _resolve_cors_origins()
if allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

app.include_router(analyze_router)


@app.get("/", tags=["Service"])
def read_root() -> dict[str, str]:
    """Return basic service metadata."""
    return {
        "service": SERVICE_NAME,
        "version": SERVICE_VERSION,
        "message": "JanMitra AI Service is running",
    }


@app.get("/health", response_model=HealthResponse, tags=["Service"])
def health_check() -> HealthResponse:
    """Return service health status and UTC timestamp."""
    return HealthResponse(
        status="ok",
        service=SERVICE_NAME,
        version=SERVICE_VERSION,
        environment=ENVIRONMENT,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
