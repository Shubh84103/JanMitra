"""Singleton multilingual sentence-embedding provider for JanMitra.

Candidate model:
    ``sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2``
    (supports English, Telugu, Hindi, and cross-lingual semantic comparison).

Design guarantees:
    - **Load once**: Uses thread-safe double-checked locking so the model is
      initialized once per process instead of per HTTP request.
    - **Honest telemetry**: Never claims dense embeddings were used when the
      package is missing, model loading/download fails, inference raises, or
      embeddings are disabled via ``ENABLE_DENSE_EMBEDDINGS=false``.
    - **Safe failure**: Missing dependencies, offline download failures, or
      runtime inference errors never crash FastAPI endpoints; callers receive
      explicit status metadata and fall back deterministically to TF-IDF +
      character n-gram + multilingual concept-vector similarity.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
import math
import os
import threading
from typing import Any

DEFAULT_EMBEDDING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"

_LOCK = threading.Lock()
_CACHED_MODEL: Any = None
_CACHED_MODEL_NAME: str | None = None
_LOAD_ATTEMPTED: bool = False
_LOAD_STATUS: str = "not_loaded"
_LOAD_ERROR: str | None = None


@dataclass(frozen=True)
class EmbeddingBatchResult:
    """Result returned by :func:`encode_texts` with honest runtime telemetry."""

    vectors: list[list[float]] | None
    used: bool
    status: str  # "active" | "disabled" | "package_not_installed" | "model_load_failed" | "inference_failed" | "empty_input"
    model_name: str | None
    error: str | None = None
    dimension: int | None = None


def is_dense_embeddings_enabled() -> bool:
    """Return ``True`` unless ``ENABLE_DENSE_EMBEDDINGS`` is explicitly falsy."""
    raw = os.getenv("ENABLE_DENSE_EMBEDDINGS", "true").strip().lower()
    return raw not in {"0", "false", "no", "off", "disabled"}


def get_configured_embedding_model() -> str:
    """Return the configured multilingual embedding model identifier."""
    return (
        os.getenv("EMBEDDING_MODEL_NAME", DEFAULT_EMBEDDING_MODEL).strip()
        or DEFAULT_EMBEDDING_MODEL
    )


def _validate_vectors(raw_vectors: Any, expected_count: int) -> list[list[float]] | None:
    """Convert numpy/torch/list outputs into validated finite float vectors."""
    if raw_vectors is None:
        return None
    if hasattr(raw_vectors, "tolist"):
        raw_vectors = raw_vectors.tolist()
    if not isinstance(raw_vectors, Sequence) or isinstance(raw_vectors, (str, bytes)):
        return None
    if len(raw_vectors) != expected_count:
        return None

    validated: list[list[float]] = []
    expected_dim: int | None = None
    for vec in raw_vectors:
        if hasattr(vec, "tolist"):
            vec = vec.tolist()
        if not isinstance(vec, Sequence) or isinstance(vec, (str, bytes)):
            return None
        row: list[float] = []
        for value in vec:
            if isinstance(value, bool):
                return None
            num = float(value)
            if not math.isfinite(num):
                return None
            row.append(num)
        if not row:
            return None
        if expected_dim is None:
            expected_dim = len(row)
        elif len(row) != expected_dim:
            return None
        validated.append(row)
    return validated


def _ensure_model_loaded(model_name: str) -> tuple[Any, str, str | None]:
    """Thread-safe singleton loader for ``SentenceTransformer``."""
    global _CACHED_MODEL, _CACHED_MODEL_NAME, _LOAD_ATTEMPTED, _LOAD_STATUS, _LOAD_ERROR

    if _LOAD_ATTEMPTED and _CACHED_MODEL_NAME == model_name:
        return _CACHED_MODEL, _LOAD_STATUS, _LOAD_ERROR

    with _LOCK:
        if _LOAD_ATTEMPTED and _CACHED_MODEL_NAME == model_name:
            return _CACHED_MODEL, _LOAD_STATUS, _LOAD_ERROR

        _CACHED_MODEL_NAME = model_name
        _LOAD_ATTEMPTED = True

        try:
            from sentence_transformers import SentenceTransformer  # type: ignore[import-not-found]
        except Exception as exc:
            _CACHED_MODEL = None
            _LOAD_STATUS = "package_not_installed"
            _LOAD_ERROR = (
                "Optional package 'sentence-transformers' is not installed in this "
                f"Python environment ({type(exc).__name__}). Install "
                "ai-service/requirements-embeddings.txt on a compatible Python "
                "environment (Python 3.11–3.13 recommended; verify cp315 wheels on 3.15)."
            )
            return None, _LOAD_STATUS, _LOAD_ERROR

        try:
            local_only = os.getenv("HF_LOCAL_FILES_ONLY", "false").strip().lower() in {
                "1", "true", "yes",
            }
            model_kwargs: dict[str, Any] = {}
            if local_only:
                model_kwargs["local_files_only"] = True
            _CACHED_MODEL = SentenceTransformer(model_name, **model_kwargs)
            _LOAD_STATUS = "active"
            _LOAD_ERROR = None
            return _CACHED_MODEL, _LOAD_STATUS, None
        except Exception as exc:
            _CACHED_MODEL = None
            _LOAD_STATUS = "model_load_failed"
            _LOAD_ERROR = (
                f"Failed to load embedding model '{model_name}': "
                f"{type(exc).__name__}: {exc}"
            )
            return None, _LOAD_STATUS, _LOAD_ERROR


def encode_texts(
    texts: Sequence[str],
    *,
    model_name: str | None = None,
    batch_size: int = 32,
) -> EmbeddingBatchResult:
    """Encode a batch of multilingual texts using the singleton embedding model.

    Never raises for missing dependencies, failed downloads, or inference errors;
    returns ``used=False`` with explicit ``status`` and ``error`` instead.
    """
    active_model = (model_name or get_configured_embedding_model()).strip()

    if not is_dense_embeddings_enabled():
        return EmbeddingBatchResult(
            vectors=None,
            used=False,
            status="disabled",
            model_name=active_model,
            error="Dense embeddings are disabled via ENABLE_DENSE_EMBEDDINGS=false.",
        )

    text_list = list(texts)
    if not text_list:
        return EmbeddingBatchResult(
            vectors=[],
            used=False,
            status="empty_input",
            model_name=active_model,
            error=None,
        )

    model, load_status, load_error = _ensure_model_loaded(active_model)
    if model is None:
        return EmbeddingBatchResult(
            vectors=None,
            used=False,
            status=load_status,
            model_name=active_model,
            error=load_error,
        )

    try:
        raw_vectors = model.encode(
            text_list,
            batch_size=batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        validated = _validate_vectors(raw_vectors, len(text_list))
        if validated is None:
            return EmbeddingBatchResult(
                vectors=None,
                used=False,
                status="inference_failed",
                model_name=active_model,
                error="Embedding model returned invalid vector shapes or non-finite values.",
            )
        return EmbeddingBatchResult(
            vectors=validated,
            used=True,
            status="active",
            model_name=active_model,
            error=None,
            dimension=len(validated[0]) if validated else None,
        )
    except Exception as exc:
        return EmbeddingBatchResult(
            vectors=None,
            used=False,
            status="inference_failed",
            model_name=active_model,
            error=f"Embedding inference failed: {type(exc).__name__}: {exc}",
        )


def get_embedding_provider_status() -> dict[str, Any]:
    """Return non-secret status metadata without forcing a model download."""
    return {
        "enabled": is_dense_embeddings_enabled(),
        "configured_model": get_configured_embedding_model(),
        "load_attempted": _LOAD_ATTEMPTED,
        "loaded": _CACHED_MODEL is not None,
        "status": "disabled" if not is_dense_embeddings_enabled() else _LOAD_STATUS,
        "error": _LOAD_ERROR,
    }


def reset_embedding_provider_cache() -> None:
    """Reset cached singleton state (intended for tests or controlled reloads)."""
    global _CACHED_MODEL, _CACHED_MODEL_NAME, _LOAD_ATTEMPTED, _LOAD_STATUS, _LOAD_ERROR
    with _LOCK:
        _CACHED_MODEL = None
        _CACHED_MODEL_NAME = None
        _LOAD_ATTEMPTED = False
        _LOAD_STATUS = "not_loaded"
        _LOAD_ERROR = None
