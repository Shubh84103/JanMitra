"""Lightweight duplicate complaint detection module for JanMitra.

Approach:
    Uses text normalization, light stop-word filtering, simple suffix
    normalization, unigram + bigram **TF-IDF vectorization**, and **cosine
    similarity** implemented with Python's standard library (zero external
    dependencies and no pretrained model downloads; compatible with Python
    3.10–3.15, including Python 3.13).

    Wait — why not deep semantic embeddings?
    This baseline intentionally stays lightweight and transparent. It measures
    **lexical token overlap** weighted by TF-IDF, NOT deep semantic meaning
    (for example, synonyms that share no normalized words will score low).

Safety & Human-in-the-Loop Policy:
    This module **never** merges, modifies, or deletes complaints. Flagged
    entries are strictly duplicate *candidates* returned for human review.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
import math
import re
from typing import Any

DETECTOR_METHOD = "tfidf_cosine_similarity_stdlib"
DEFAULT_SIMILARITY_THRESHOLD = 0.55

_APOSTROPHES_RE = re.compile(r"[\u2018\u2019'`]")
_SEPARATORS_RE = re.compile(r"[-_/\\]+")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]")
_WHITESPACE_RE = re.compile(r"\s+")
_TOKEN_RE = re.compile(r"[a-z0-9]+")

# Common English function words removed to reduce noise in short civic texts.
# Negation words ("no", "not") and domain terms are intentionally preserved.
_STOP_WORDS: frozenset[str] = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "been", "being", "by",
    "for", "from", "had", "has", "have", "here", "in", "into", "is", "it",
    "its", "my", "near", "of", "on", "or", "our", "please", "since", "so",
    "some", "that", "the", "their", "there", "these", "this", "those", "to",
    "too", "very", "was", "we", "were", "will", "with", "would", "your",
})


@dataclass(frozen=True)
class DuplicateDetectionResult:
    """Structured output returned by :func:`detect_duplicate_complaints`.

    Attributes:
        is_duplicate: ``True`` if at least one existing complaint meets or
            exceeds ``threshold``. Candidates are for human review only.
        similar_complaints: Matching existing complaints ordered by descending
            similarity, each containing ``id``, ``similarity``, and
            ``shared_terms``.
        highest_similarity: Highest cosine similarity computed against any
            comparable existing complaint (``0.0`` when none were compared),
            even if it is below ``threshold``.
        explanation: Transparent explanation of the lexical similarity result.
        method: Always ``"tfidf_cosine_similarity_stdlib"``.
        status: One of ``"duplicate_found"``, ``"no_duplicate_found"``,
            ``"empty_input"``, ``"no_existing_complaints"``, or
            ``"no_comparable_complaints"``.
        threshold: Active similarity threshold used for flagging candidates.
        compared_count: Number of valid existing complaints compared.
        skipped_empty_count: Number of existing complaints skipped because
            their description was empty after normalization.
    """

    is_duplicate: bool
    similar_complaints: list[dict[str, Any]]
    highest_similarity: float
    explanation: str
    method: str
    status: str
    threshold: float
    compared_count: int
    skipped_empty_count: int

    def to_dict(self) -> dict[str, Any]:
        """Serialize the detection result to a JSON-compatible dictionary."""
        return {
            "is_duplicate": self.is_duplicate,
            "similar_complaints": [dict(item) for item in self.similar_complaints],
            "highest_similarity": self.highest_similarity,
            "explanation": self.explanation,
            "method": self.method,
            "status": self.status,
            "threshold": self.threshold,
            "compared_count": self.compared_count,
            "skipped_empty_count": self.skipped_empty_count,
        }


def get_detector_metadata() -> dict[str, Any]:
    """Return transparent metadata about the duplicate detector."""
    return {
        "method": DETECTOR_METHOD,
        "uses_pretrained_models": False,
        "default_threshold": DEFAULT_SIMILARITY_THRESHOLD,
        "features": "normalized unigrams and bigrams with light suffix normalization",
        "auto_merge_or_delete": False,
    }


def normalize_text(text: str) -> str:
    """Lowercase text and strip punctuation/separators for lexical comparison.

    Raises:
        TypeError: If ``text`` is not a ``str``.
    """
    if not isinstance(text, str):
        raise TypeError(f"Complaint text must be a str, got {type(text).__name__}.")

    cleaned = _APOSTROPHES_RE.sub("", text.lower())
    cleaned = _SEPARATORS_RE.sub(" ", cleaned)
    cleaned = _NON_ALNUM_RE.sub(" ", cleaned)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def _light_normalize_token(token: str) -> str:
    """Apply conservative lexical suffix stripping for common English forms.

    Keeps short words intact and avoids aggressive stemming so tokens remain
    readable in explanations.
    """
    if len(token) > 4 and token.endswith("ies"):
        return token[:-3] + "y"
    if len(token) > 5 and token.endswith("ing"):
        return token[:-3]
    if len(token) > 4 and token.endswith("ed"):
        return token[:-2]
    if len(token) > 4 and token.endswith("es") and not token.endswith(("ses", "xes", "zes")):
        return token[:-2]
    if len(token) > 3 and token.endswith("s") and not token.endswith("ss"):
        return token[:-1]
    return token


def tokenize_for_similarity(text: str) -> list[str]:
    """Normalize text into filtered, lightly stemmed word tokens."""
    normalized = normalize_text(text)
    raw_tokens = _TOKEN_RE.findall(normalized)
    return [
        _light_normalize_token(tok)
        for tok in raw_tokens
        if tok not in _STOP_WORDS
    ]


def extract_features(tokens: list[str]) -> list[str]:
    """Build unigram and adjacent bigram lexical features from tokens."""
    features = list(tokens)
    for idx in range(len(tokens) - 1):
        features.append(f"{tokens[idx]} {tokens[idx + 1]}")
    return features


def compute_tfidf_vectors(
    documents: list[list[str]],
) -> list[dict[str, float]]:
    """Compute L2-normalized TF-IDF vectors using smooth IDF and sublinear TF.

    Formula matches scikit-learn's smooth TF-IDF weighting:
        - ``tf(t, d) = 1 + log(count(t, d))``
        - ``idf(t) = log((1 + N) / (1 + df(t))) + 1``
        - Each document vector is L2-normalized so cosine similarity equals
          the dot product.
    """
    num_docs = len(documents)
    if num_docs == 0:
        return []

    doc_freq: Counter[str] = Counter()
    term_counts_list: list[Counter[str]] = []
    for doc in documents:
        counts = Counter(doc)
        term_counts_list.append(counts)
        for term in counts:
            doc_freq[term] += 1

    idf: dict[str, float] = {
        term: math.log((1.0 + num_docs) / (1.0 + df)) + 1.0
        for term, df in doc_freq.items()
    }

    vectors: list[dict[str, float]] = []
    for counts in term_counts_list:
        raw_weights = {
            term: (1.0 + math.log(count)) * idf[term]
            for term, count in counts.items()
        }
        norm = math.sqrt(sum(w * w for w in raw_weights.values()))
        if norm == 0.0:
            vectors.append({})
        else:
            vectors.append({term: w / norm for term, w in raw_weights.items()})
    return vectors


def cosine_similarity(vec_a: Mapping[str, float], vec_b: Mapping[str, float]) -> float:
    """Compute cosine similarity between two L2-normalized sparse vectors."""
    if not vec_a or not vec_b:
        return 0.0
    if len(vec_a) > len(vec_b):
        vec_a, vec_b = vec_b, vec_a
    score = sum(weight * vec_b.get(term, 0.0) for term, weight in vec_a.items())
    return max(0.0, min(1.0, score))


def _validate_threshold(threshold: float) -> float:
    """Validate that similarity threshold is a finite float in ``(0.0, 1.0]``."""
    if (
        isinstance(threshold, bool)
        or not isinstance(threshold, (int, float))
        or not math.isfinite(threshold)
    ):
        raise ValueError(f"threshold must be a finite number in (0.0, 1.0], got {threshold!r}.")
    value = float(threshold)
    if not (0.0 < value <= 1.0):
        raise ValueError(f"threshold must be in (0.0, 1.0], got {threshold!r}.")
    return value


def _extract_existing_record(entry: Any) -> tuple[str, str]:
    """Validate and extract ``(complaint_id, description)`` from a record mapping."""
    if not isinstance(entry, Mapping):
        raise TypeError(
            f"Each existing complaint must be a mapping with 'id' and 'description', "
            f"got {type(entry).__name__}."
        )

    raw_id = entry.get("id")
    if raw_id is None:
        raise ValueError("Existing complaint is missing a valid non-empty 'id'.")
    if isinstance(raw_id, bool) or not isinstance(raw_id, (str, int)):
        raise TypeError(
            f"Existing complaint 'id' must be a str or int, got {type(raw_id).__name__}."
        )
    complaint_id = str(raw_id).strip()
    if not complaint_id:
        raise ValueError("Existing complaint is missing a valid non-empty 'id'.")

    raw_description = entry.get("description")
    if raw_description is None:
        return complaint_id, ""
    if not isinstance(raw_description, str):
        raise TypeError(
            f"Existing complaint '{complaint_id}' description must be a str or None, "
            f"got {type(raw_description).__name__}."
        )
    return complaint_id, raw_description


def _build_explanation(
    *,
    status: str,
    threshold: float,
    highest_similarity: float,
    similar_complaints: list[dict[str, Any]],
    compared_count: int,
    skipped_empty_count: int,
) -> str:
    """Build a transparent explanation for the duplicate detection outcome."""
    note = (
        f"Method: {DETECTOR_METHOD} (lexical TF-IDF cosine similarity, not deep "
        "semantic understanding; threshold="
        f"{threshold:.2f}). Results are candidates for human review only and are "
        "never auto-merged or deleted."
    )
    skipped_note = (
        f" Skipped {skipped_empty_count} existing complaint(s) with empty descriptions."
        if skipped_empty_count > 0
        else ""
    )

    if status == "empty_input":
        return (
            "Duplicate check skipped because the new complaint description is empty "
            f"or contains no usable tokens after normalization. {note}"
        )
    if status == "no_existing_complaints":
        return (
            "No duplicate candidates found because no existing complaints were "
            f"provided for comparison. {note}"
        )
    if status == "no_comparable_complaints":
        return (
            "No duplicate candidates found because none of the existing complaints "
            f"had usable text after normalization.{skipped_note} {note}"
        )
    if status == "duplicate_found":
        top = similar_complaints[0]
        shared = ", ".join(repr(t) for t in top["shared_terms"][:6]) or "none"
        return (
            f"Found {len(similar_complaints)} potential duplicate candidate(s) "
            f"out of {compared_count} compared complaint(s). Closest match is "
            f"'{top['id']}' with lexical similarity {top['similarity']:.4f} "
            f"(>= {threshold:.2f}; shared terms: {shared}).{skipped_note} {note}"
        )
    return (
        f"No potential duplicates found among {compared_count} compared complaint(s). "
        f"Highest lexical similarity was {highest_similarity:.4f}, which is below "
        f"threshold {threshold:.2f}.{skipped_note} {note}"
    )


def detect_duplicate_complaints(
    complaint_text: str,
    existing_complaints: Iterable[Mapping[str, Any]],
    *,
    threshold: float = DEFAULT_SIMILARITY_THRESHOLD,
) -> DuplicateDetectionResult:
    """Detect potential duplicate complaints using TF-IDF and cosine similarity.

    Args:
        complaint_text: Description of the newly submitted complaint.
        existing_complaints: Iterable of mappings containing ``"id"`` (``str``
            or ``int``) and ``"description"`` (``str`` or ``None``).
        threshold: Minimum cosine similarity in ``(0.0, 1.0]`` required to flag
            an existing complaint as a duplicate candidate.

    Returns:
        :class:`DuplicateDetectionResult` with candidates for human review.

    Raises:
        TypeError: If ``complaint_text`` is not a ``str``, ``existing_complaints``
            is a bare ``str``/``bytes`` or non-iterable, or an entry/field has
            an invalid type.
        ValueError: If ``threshold`` is outside ``(0.0, 1.0]`` or an existing
            complaint has a missing or blank ``id``.
    """
    validated_threshold = _validate_threshold(threshold)
    new_tokens = tokenize_for_similarity(complaint_text)

    if isinstance(existing_complaints, (str, bytes)):
        raise TypeError(
            "existing_complaints must be an iterable of mappings, not a single str/bytes."
        )
    entries = list(existing_complaints)

    if not new_tokens:
        explanation = _build_explanation(
            status="empty_input",
            threshold=validated_threshold,
            highest_similarity=0.0,
            similar_complaints=[],
            compared_count=0,
            skipped_empty_count=0,
        )
        return DuplicateDetectionResult(
            is_duplicate=False,
            similar_complaints=[],
            highest_similarity=0.0,
            explanation=explanation,
            method=DETECTOR_METHOD,
            status="empty_input",
            threshold=validated_threshold,
            compared_count=0,
            skipped_empty_count=0,
        )

    if not entries:
        explanation = _build_explanation(
            status="no_existing_complaints",
            threshold=validated_threshold,
            highest_similarity=0.0,
            similar_complaints=[],
            compared_count=0,
            skipped_empty_count=0,
        )
        return DuplicateDetectionResult(
            is_duplicate=False,
            similar_complaints=[],
            highest_similarity=0.0,
            explanation=explanation,
            method=DETECTOR_METHOD,
            status="no_existing_complaints",
            threshold=validated_threshold,
            compared_count=0,
            skipped_empty_count=0,
        )

    comparable: list[tuple[str, list[str], list[str]]] = []
    skipped_empty_count = 0
    for entry in entries:
        complaint_id, description = _extract_existing_record(entry)
        tokens = tokenize_for_similarity(description)
        if not tokens:
            skipped_empty_count += 1
            continue
        comparable.append((complaint_id, tokens, extract_features(tokens)))

    if not comparable:
        explanation = _build_explanation(
            status="no_comparable_complaints",
            threshold=validated_threshold,
            highest_similarity=0.0,
            similar_complaints=[],
            compared_count=0,
            skipped_empty_count=skipped_empty_count,
        )
        return DuplicateDetectionResult(
            is_duplicate=False,
            similar_complaints=[],
            highest_similarity=0.0,
            explanation=explanation,
            method=DETECTOR_METHOD,
            status="no_comparable_complaints",
            threshold=validated_threshold,
            compared_count=0,
            skipped_empty_count=skipped_empty_count,
        )

    new_features = extract_features(new_tokens)
    all_docs = [new_features] + [item[2] for item in comparable]
    vectors = compute_tfidf_vectors(all_docs)
    new_vec = vectors[0]
    new_token_set = set(new_tokens)

    scored: list[dict[str, Any]] = []
    highest_similarity = 0.0
    for idx, (complaint_id, tokens, _features) in enumerate(comparable, start=1):
        sim = round(cosine_similarity(new_vec, vectors[idx]), 4)
        if sim > highest_similarity:
            highest_similarity = sim
        if sim >= validated_threshold:
            shared_terms = sorted(new_token_set.intersection(tokens))
            scored.append({
                "id": complaint_id,
                "similarity": sim,
                "shared_terms": shared_terms,
            })

    scored.sort(key=lambda item: (-item["similarity"], item["id"]))
    is_duplicate = bool(scored)
    status = "duplicate_found" if is_duplicate else "no_duplicate_found"
    compared_count = len(comparable)

    explanation = _build_explanation(
        status=status,
        threshold=validated_threshold,
        highest_similarity=highest_similarity,
        similar_complaints=scored,
        compared_count=compared_count,
        skipped_empty_count=skipped_empty_count,
    )
    return DuplicateDetectionResult(
        is_duplicate=is_duplicate,
        similar_complaints=scored,
        highest_similarity=highest_similarity,
        explanation=explanation,
        method=DETECTOR_METHOD,
        status=status,
        threshold=validated_threshold,
        compared_count=compared_count,
        skipped_empty_count=skipped_empty_count,
    )
