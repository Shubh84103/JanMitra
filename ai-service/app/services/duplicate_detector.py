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
SEMANTIC_DETECTOR_METHOD = "multilingual_tfidf_charngram_concept_fusion_stdlib"
DEFAULT_SIMILARITY_THRESHOLD = 0.55
DUPLICATE_WARNING_MESSAGE = (
    "Possible duplicate complaint(s) detected. Review candidates before creating or merging records."
)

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
        "uses_dense_embeddings": False,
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


# ---------------------------------------------------------------------------
# Multilingual semantic & geo-aware duplicate detection (Verification Engine)
# ---------------------------------------------------------------------------

_CONCEPT_LEXICON: dict[str, tuple[str, ...]] = {
    "road_pothole": (
        "pothole", "potholes", "hole", "holes", "pit", "pits", "crater",
        "road", "roads", "asphalt", "street", "highway", "damaged road",
        "గుంత", "గుంతలు", "రోడ్డు", "రోడ్డులో", "गड्ढा", "गड्ढे", "सड़क",
    ),
    "government_hospital": (
        "hospital", "government hospital", "clinic", "medical", "dispensary",
        "ఆస్పత్రి", "ప్రభుత్వ ఆస్పత్రి", "అసుపత్రి", "अस्पताल", "सरकारी अस्पताल",
    ),
    "bus_stop": (
        "bus stop", "bus stand", "bus", "shelter", "station",
        "బస్సు స్టాప్", "బస్టాండ్", "बस स्टॉप", "बस स्टैंड",
    ),
    "garbage_waste": (
        "garbage", "trash", "waste", "rubbish", "dump", "litter", "bin", "bins",
        "accumulating", "accumulated", "overflowing", "foul smell", "sanitation",
        "చెత్త", "కचरा", "कूड़ा",
    ),
    "water_supply": (
        "water", "drinking water", "tap", "taps", "pipeline", "pipe", "leak", "leaking",
        "నీరు", "త్రాగునీరు", "पानी", "पेयजल", "नल",
    ),
    "electricity": (
        "electricity", "power", "outage", "blackout", "streetlight", "streetlights",
        "current", "transformer", "కరెంట్", "విద్యుత్", "बिजली", "लाइट",
    ),
    "drainage": (
        "drainage", "drain", "sewage", "sewer", "gutter", "overflow", "waterlogging",
        "డ్రైనేజీ", "మురుగు", "नाला", "सीवर", "जलभराव",
    ),
    "school_education": (
        "school", "teacher", "teachers", "classroom", "students",
        "పాఠశాల", "బబడి", "स्कूल", "शिक्षक",
    ),
}

_PRIMARY_ISSUE_CONCEPTS = frozenset({
    "road_pothole",
    "garbage_waste",
    "water_supply",
    "electricity",
    "drainage",
    "school_education",
})

_CONCEPT_BY_TOKEN: dict[str, set[str]] = {}
for _concept, _terms in _CONCEPT_LEXICON.items():
    for _term in _terms:
        _CONCEPT_BY_TOKEN.setdefault(_term.lower(), set()).add(_concept)


def normalize_multilingual_text(text: str) -> str:
    """Normalize English, Telugu, and Hindi text while preserving Unicode letters and combining marks."""
    if not isinstance(text, str):
        return ""
    cleaned = _APOSTROPHES_RE.sub("", text.lower())
    cleaned = re.sub(r"[^\w\s\u0900-\u097F\u0C00-\u0C7F]", " ", cleaned, flags=re.UNICODE)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def tokenize_multilingual(text: str) -> list[str]:
    """Tokenize multilingual text into normalized non-stopword tokens."""
    normalized = normalize_multilingual_text(text)
    if not normalized:
        return []
    raw_tokens = re.findall(r"[\w\u0900-\u097F\u0C00-\u0C7F]+", normalized, flags=re.UNICODE)
    tokens: list[str] = []
    for tok in raw_tokens:
        if tok in _STOP_WORDS:
            continue
        if tok.isascii():
            tokens.append(_light_normalize_token(tok))
        else:
            tokens.append(tok)
    return tokens


def haversine_distance_km(
    lat1: float | None,
    lon1: float | None,
    lat2: float | None,
    lon2: float | None,
) -> float | None:
    """Compute great-circle distance in km, or ``None`` if any coordinate is missing."""
    if lat1 is None or lon1 is None or lat2 is None or lon2 is None:
        return None
    try:
        la1, lo1, la2, lo2 = float(lat1), float(lon1), float(lat2), float(lon2)
    except (TypeError, ValueError):
        return None
    if not all(math.isfinite(v) for v in (la1, lo1, la2, lo2)):
        return None
    r_km = 6371.0
    phi1, phi2 = math.radians(la1), math.radians(la2)
    dphi = math.radians(la2 - la1)
    dlambda = math.radians(lo2 - lo1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * (math.sin(dlambda / 2.0) ** 2)
    )
    return round(2.0 * r_km * math.asin(min(1.0, math.sqrt(a))), 4)


def _extract_concepts(text: str, tokens: list[str]) -> set[str]:
    lowered = normalize_multilingual_text(text)
    found: set[str] = set()
    for concept, terms in _CONCEPT_LEXICON.items():
        for term in terms:
            if " " in term:
                if term in lowered:
                    found.add(concept)
            elif term in tokens or term in lowered:
                found.add(concept)
    return found


def _char_ngram_vector(text: str, n: int = 3) -> dict[str, float]:
    norm = normalize_multilingual_text(text)
    if len(norm) < n:
        return {norm: 1.0} if norm else {}
    counts = Counter(norm[i : i + n] for i in range(len(norm) - n + 1))
    norm_val = math.sqrt(sum(c * c for c in counts.values()))
    if norm_val == 0.0:
        return {}
    return {k: v / norm_val for k, v in counts.items()}


def compute_text_similarity_channels(text_a: str, text_b: str) -> dict[str, Any]:
    """Compute TF-IDF, char n-gram, and multilingual concept similarity between two texts."""
    tokens_a = tokenize_multilingual(text_a)
    tokens_b = tokenize_multilingual(text_b)
    if not tokens_a or not tokens_b:
        return {
            "word_similarity": 0.0,
            "tfidf_similarity": 0.0,
            "char_ngram_similarity": 0.0,
            "concept_similarity": 0.0,
            "shared_concepts": [],
            "shared_terms": [],
            "combined_similarity": 0.0,
        }

    vecs = compute_tfidf_vectors([extract_features(tokens_a), extract_features(tokens_b)])
    tfidf_sim = cosine_similarity(vecs[0], vecs[1])

    ngram_a = _char_ngram_vector(text_a)
    ngram_b = _char_ngram_vector(text_b)
    char_sim = cosine_similarity(ngram_a, ngram_b)

    concepts_a = _extract_concepts(text_a, tokens_a)
    concepts_b = _extract_concepts(text_b, tokens_b)
    shared_concepts = sorted(concepts_a.intersection(concepts_b))
    union_concepts = concepts_a.union(concepts_b)
    concept_sim = (len(shared_concepts) / len(union_concepts)) if union_concepts else 0.0

    shared_terms = sorted(set(tokens_a).intersection(tokens_b))
    is_cross_script = _are_cross_script_texts(text_a, text_b)
    if is_cross_script:
        combined = 0.5495 * concept_sim
    else:
        combined = max(
            tfidf_sim,
            0.45 * tfidf_sim + 0.25 * char_sim + 0.30 * concept_sim,
            0.62 if len(shared_concepts) >= 2 else 0.0,
            0.60 if (len(shared_concepts) >= 1 and (tfidf_sim >= 0.12 or char_sim >= 0.25)) else 0.0,
        )

    return {
        "word_similarity": round(tfidf_sim, 4),
        "tfidf_similarity": round(tfidf_sim, 4),
        "char_ngram_similarity": round(char_sim, 4),
        "concept_similarity": round(concept_sim, 4),
        "shared_concepts": shared_concepts,
        "shared_terms": shared_terms,
        "combined_similarity": round(min(1.0, combined), 4),
    }


def _dominant_script(text: str) -> str:
    latin = telugu = devanagari = 0
    for ch in text or "":
        code = ord(ch)
        if 0x0C00 <= code <= 0x0C7F:
            telugu += 1
        elif 0x0900 <= code <= 0x097F:
            devanagari += 1
        elif ("a" <= ch <= "z") or ("A" <= ch <= "Z"):
            latin += 1
    counts = {"latin": latin, "telugu": telugu, "devanagari": devanagari}
    best = max(counts, key=counts.get)
    return best if counts[best] > 0 else "unknown"


def _are_cross_script_texts(text_a: str, text_b: str) -> bool:
    sa = _dominant_script(text_a)
    sb = _dominant_script(text_b)
    return sa != "unknown" and sb != "unknown" and sa != sb


def _fuse_text_similarity(
    *,
    dense_sim: float | None,
    word_sim: float,
    char_sim: float,
    concept_sim: float,
    has_concepts: bool,
    has_issue_conflict: bool,
    is_cross_script: bool,
) -> float:
    if has_issue_conflict:
        return 0.0
    if dense_sim is None:
        if is_cross_script:
            return 0.5495 * concept_sim
        return max(
            word_sim,
            0.45 * word_sim + 0.25 * char_sim + 0.30 * concept_sim,
        )
    if is_cross_script:
        if has_concepts:
            return max(dense_sim, 0.40 * dense_sim + 0.60 * concept_sim)
        return dense_sim
    return 0.50 * dense_sim + 0.20 * word_sim + 0.12 * char_sim + 0.18 * concept_sim


def _dense_cosine(vec_a: list[float], vec_b: list[float]) -> float:
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    na = math.sqrt(sum(a * a for a in vec_a))
    nb = math.sqrt(sum(b * b for b in vec_b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return max(0.0, min(1.0, dot / (na * nb)))


def _categories_conflict(cat_a: str | None, cat_b: str | None, concepts_a: set[str], concepts_b: set[str]) -> bool:
    if cat_a and cat_b:
        na = cat_a.strip().lower()
        nb = cat_b.strip().lower()
        if na and nb and na != nb and na.split()[0] != nb.split()[0]:
            return True
    prim_a = concepts_a.intersection(_PRIMARY_ISSUE_CONCEPTS)
    prim_b = concepts_b.intersection(_PRIMARY_ISSUE_CONCEPTS)
    if prim_a and prim_b and not prim_a.intersection(prim_b):
        return True
    return False


@dataclass(frozen=True)
class SemanticDuplicateDetectionResult:
    """Result from :func:`detect_semantic_duplicate_complaints`."""

    possible_duplicate: bool
    is_duplicate: bool
    similar_complaints: list[dict[str, Any]]
    highest_similarity: float
    warning_message: str | None
    explanation: str
    method: str
    status: str
    threshold: float
    compared_count: int
    skipped_empty_count: int
    uses_dense_embeddings: bool
    fallback_used: bool
    dense_embedding_status: str
    dense_embedding_model: str | None
    dense_embedding_error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "possible_duplicate": self.possible_duplicate,
            "is_duplicate": self.is_duplicate,
            "similar_complaints": [dict(item) for item in self.similar_complaints],
            "highest_similarity": self.highest_similarity,
            "warning_message": self.warning_message,
            "explanation": self.explanation,
            "method": self.method,
            "status": self.status,
            "threshold": self.threshold,
            "compared_count": self.compared_count,
            "skipped_empty_count": self.skipped_empty_count,
            "uses_dense_embeddings": self.uses_dense_embeddings,
            "fallback_used": self.fallback_used,
            "dense_embedding_status": self.dense_embedding_status,
            "dense_embedding_model": self.dense_embedding_model,
            "dense_embedding_error": self.dense_embedding_error,
        }


def detect_semantic_duplicate_complaints(
    *,
    title: str | None = None,
    description: str = "",
    category: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    submitted_at: str | None = None,
    existing_complaints: Iterable[Mapping[str, Any]] | None = None,
    threshold: float = DEFAULT_SIMILARITY_THRESHOLD,
    max_distance_km: float = 3.0,
    embedding_fn: Any = None,
) -> SemanticDuplicateDetectionResult:
    """Detect semantic & geo-aware duplicate candidates without merging/deleting records."""
    from app.services.embedding_provider import (
        encode_texts,
        get_configured_embedding_model,
    )

    validated_threshold = float(threshold)
    combined_new = f"{title or ''} {description or ''}".strip()
    new_tokens = tokenize_multilingual(combined_new)
    new_concepts = _extract_concepts(combined_new, new_tokens)

    configured_model = get_configured_embedding_model()
    existing_list = list(existing_complaints or [])

    if not new_tokens:
        return SemanticDuplicateDetectionResult(
            possible_duplicate=False,
            is_duplicate=False,
            similar_complaints=[],
            highest_similarity=0.0,
            warning_message=None,
            explanation="Empty complaint text; duplicate detection skipped.",
            method=SEMANTIC_DETECTOR_METHOD,
            status="empty_input",
            threshold=validated_threshold,
            compared_count=0,
            skipped_empty_count=0,
            uses_dense_embeddings=False,
            fallback_used=True,
            dense_embedding_status="empty_input",
            dense_embedding_model=configured_model,
            dense_embedding_error=None,
        )

    comparable_items: list[dict[str, Any]] = []
    skipped_empty = 0
    for item in existing_list:
        cid = str(item.get("id", "")).strip()
        ctitle = str(item.get("title") or "").strip()
        cdesc = str(item.get("description") or "").strip()
        ctext = f"{ctitle} {cdesc}".strip()
        if not cid or not tokenize_multilingual(ctext):
            skipped_empty += 1
            continue
        comparable_items.append({
            "id": cid,
            "title": ctitle or None,
            "description": cdesc,
            "text": ctext,
            "category": item.get("category"),
            "status": item.get("status"),
            "latitude": item.get("latitude"),
            "longitude": item.get("longitude"),
        })

    # Run dense embedding encoding (or custom embedding_fn for tests) with honest fallback
    dense_vectors: list[list[float]] | None = None
    uses_dense = False
    dense_status = "disabled"
    dense_error: str | None = None

    texts_to_encode = [combined_new] + [it["text"] for it in comparable_items]
    if embedding_fn is not None:
        try:
            raw_vecs = embedding_fn(texts_to_encode)
            if (
                isinstance(raw_vecs, list)
                and len(raw_vecs) == len(texts_to_encode)
                and all(isinstance(v, list) and len(v) > 0 for v in raw_vecs)
            ):
                dense_vectors = [[float(x) for x in v] for v in raw_vecs]
                uses_dense = True
                dense_status = "custom_provider"
            else:
                dense_status = "inference_failed"
                dense_error = "Custom embedding function returned invalid vector count or shape."
        except Exception as exc:
            dense_status = "inference_failed"
            dense_error = str(exc)
    else:
        batch_res = encode_texts(texts_to_encode)
        dense_vectors = batch_res.vectors
        uses_dense = bool(batch_res.used and dense_vectors is not None)
        dense_status = batch_res.status
        dense_error = batch_res.error

    method_name = (
        f"{SEMANTIC_DETECTOR_METHOD}+dense_embeddings"
        if uses_dense
        else SEMANTIC_DETECTOR_METHOD
    )

    if not comparable_items:
        empty_status = "no_existing_complaints" if not existing_list else "no_comparable_complaints"
        return SemanticDuplicateDetectionResult(
            possible_duplicate=False,
            is_duplicate=False,
            similar_complaints=[],
            highest_similarity=0.0,
            warning_message=None,
            explanation=(
                "No comparable existing complaints found. "
                + ("Dense multilingual embeddings active." if uses_dense else f"Dense embeddings not active ({dense_status}).")
            ),
            method=method_name,
            status=empty_status,
            threshold=validated_threshold,
            compared_count=0,
            skipped_empty_count=skipped_empty,
            uses_dense_embeddings=uses_dense,
            fallback_used=not uses_dense,
            dense_embedding_status=dense_status,
            dense_embedding_model=configured_model,
            dense_embedding_error=dense_error,
        )

    candidates: list[dict[str, Any]] = []
    highest_sim = 0.0

    for idx, it in enumerate(comparable_items, start=1):
        channels = compute_text_similarity_channels(combined_new, it["text"])
        cand_tokens = tokenize_multilingual(it["text"])
        cand_concepts = _extract_concepts(it["text"], cand_tokens)

        dense_sim: float | None = None
        if uses_dense and dense_vectors is not None:
            dense_sim = round(_dense_cosine(dense_vectors[0], dense_vectors[idx]), 4)

        base_sim = channels["combined_similarity"]
        if dense_sim is not None:
            fused_sim = round(
                max(
                    base_sim,
                    0.55 * dense_sim + 0.45 * base_sim,
                    0.40 * dense_sim + 0.60 * channels["concept_similarity"],
                ),
                4,
            )
        else:
            fused_sim = base_sim

        distance_km = haversine_distance_km(
            latitude, longitude, it["latitude"], it["longitude"]
        )

        # Safety guard 1: Distant GPS (> max_distance_km) is never flagged as duplicate
        too_far = distance_km is not None and distance_km > max_distance_km
        # Safety guard 2: Conflicting categories/primary issues are never flagged as duplicate
        conflicting = _categories_conflict(category, it["category"], new_concepts, cand_concepts)

        effective_sim = 0.0 if (too_far or conflicting) else fused_sim
        if effective_sim > highest_sim:
            highest_sim = effective_sim

        if not too_far and not conflicting and effective_sim >= validated_threshold:
            shared_concepts = channels["shared_concepts"]
            reason_parts = [f"Similarity {effective_sim:.2f}"]
            if shared_concepts:
                reason_parts.append("shared concepts: " + ", ".join(shared_concepts))
            if distance_km is not None:
                reason_parts.append(f"distance {distance_km:.2f} km")
            candidates.append({
                "id": it["id"],
                "title": it["title"],
                "status": it["status"],
                "similarity": effective_sim,
                "dense_similarity": dense_sim,
                "distance_km": distance_km,
                "shared_terms": channels["shared_terms"],
                "shared_concepts": shared_concepts,
                "explanation": "; ".join(reason_parts),
            })

    candidates.sort(key=lambda c: (-c["similarity"], c["id"]))
    possible_duplicate = len(candidates) > 0
    status = "duplicate_found" if possible_duplicate else "no_duplicate_found"
    explanation_prefix = (
        "Dense multilingual embeddings active."
        if uses_dense
        else f"Dense multilingual embeddings not active ({dense_status}); deterministic lexical/concept fallback used."
    )
    explanation = (
        f"{explanation_prefix} Compared {len(comparable_items)} record(s); "
        f"highest similarity={highest_sim:.4f}."
    )

    return SemanticDuplicateDetectionResult(
        possible_duplicate=possible_duplicate,
        is_duplicate=possible_duplicate,
        similar_complaints=candidates,
        highest_similarity=round(highest_sim, 4),
        warning_message=DUPLICATE_WARNING_MESSAGE if possible_duplicate else None,
        explanation=explanation,
        method=method_name,
        status=status,
        threshold=validated_threshold,
        compared_count=len(comparable_items),
        skipped_empty_count=skipped_empty,
        uses_dense_embeddings=uses_dense,
        fallback_used=not uses_dense,
        dense_embedding_status=dense_status,
        dense_embedding_model=configured_model,
        dense_embedding_error=dense_error,
    )
