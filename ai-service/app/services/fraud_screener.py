"""Suspicious / fake grievance screening module for JanMitra.

Approach:
    Transparent, script-aware statistical and information-theoretic screening
    using:
    1. **Information content & spam scoring**: Shannon character entropy,
       token-repetition ratio, Latin-only keyboard-mash/consonant-cluster checks
       (never penalizes Telugu or Hindi scripts!), and spam/URL/placeholder
       detection.
    2. **Title–description consistency**: Reuses
       :func:`duplicate_detector.compute_text_similarity_channels` to detect
       substantive titles paired with unrelated or spammy descriptions.
    3. **Category–content alignment**: Cross-checks claimed category against
       classifier evidence when confidence is high.
    4. **Image relevance & reuse hook**: Verifies image hash reuse and compares
       optional image caption/OCR/labels (or a pluggable ``image_relevance_fn``)
       against grievance text. Missing photos contribute **0.0** risk.
    5. **Location consistency**: Validates GPS coordinate bounds, rejects
       null-island placeholders, and checks coarse city/state-vs-GPS distance.
    6. **Fair burst / repetition pattern analysis**: Reporting 2–3 distinct
       issues adds **0.0** risk. Flags only rapid-fire bursts or repeated
       near-identical payloads/image hashes from the same reporter.
    7. **Contradiction detection**: Surfaces clearly contradictory claims or
       impossible structured values (e.g., negative affected counts).

Honesty & Fairness Guarantees:
    - Risk index is an **uncalibrated heuristic index**, NOT a calibrated ML
      probability; ``risk_score`` is intentionally returned as ``None`` and
      ``is_calibrated`` is ``False`` until fitted on labelled audit data.
    - Missing photos, short meaningful complaints, Telugu/Hindi text, or
      multiple distinct complaints alone NEVER trigger suspicious flags.
    - Never labels a citizen or grievance as "fake" automatically; always
      recommends proportional human-in-the-loop action.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timezone
import math
import re
from typing import Any

from app.services.duplicate_detector import (
    compute_text_similarity_channels,
    haversine_distance_km,
    normalize_multilingual_text,
    tokenize_multilingual,
)

SCREENER_METHOD = "multimodal_entropy_consistency_risk_screener_stdlib"

_URL_RE = re.compile(r"(https?://\S+|www\.\S+)", re.IGNORECASE)
_PHONE_SPAM_RE = re.compile(r"\b(?:\+?\d[\d\s\-]{8,}\d)\b")
_REPEATED_CHAR_RE = re.compile(r"(.)\1{4,}")
_VOWELS = frozenset("aeiou")
_CONSONANT_CLUSTER_RE = re.compile(r"[bcdfghjklmnpqrstvwxyz]{5,}", re.IGNORECASE)
_KEYBOARD_MASH_SUBSTRINGS = (
    "asdf", "sdfg", "dfgh", "fghj", "ghjk", "hjkl",
    "qwer", "wert", "erty", "rtyu", "tyui", "yuio", "uiop",
    "zxcv", "xcvb", "cvbn", "vbnm",
)
_EXPLICIT_PLACEHOLDERS = frozenset({
    "test", "testing", "asdf", "asdfgh", "qwerty", "dummy", "sample",
    "lorem", "ipsum", "abc", "xyz", "blah", "hello", "hii", "hi", "na", "none",
})
_PROMO_SPAM_PATTERNS = re.compile(
    r"\b(win\s+free|free\s+recharge|claim\s+prize|click\s+here|lottery|"
    r"earn\s+money|casino|loan\s+instant|buy\s+now|discount\s+offer|"
    r"whatsapp\s+me|subscribe\s+now|telegram\s+link)\b",
    re.IGNORECASE,
)

# Lightweight reference centroids for coarse city-vs-GPS mismatch checks only.
# Flagged only if reported city matches AND GPS is > 250 km away.
_CITY_CENTROIDS: dict[str, tuple[float, float]] = {
    "hyderabad": (17.3850, 78.4867),
    "secunderabad": (17.4399, 78.4983),
    "visakhapatnam": (17.6868, 83.2185),
    "vijayawada": (16.5062, 80.6480),
    "warangal": (17.9689, 79.5941),
    "bengaluru": (12.9716, 77.5946),
    "bangalore": (12.9716, 77.5946),
    "chennai": (13.0827, 80.2707),
    "mumbai": (19.0760, 72.8777),
    "pune": (18.5204, 73.8567),
    "delhi": (28.7041, 77.1025),
    "new delhi": (28.6139, 77.2090),
    "kolkata": (22.5726, 88.3639),
    "lucknow": (26.8467, 80.9462),
    "jaipur": (26.9124, 75.7873),
    "ahmedabad": (23.0225, 72.5714),
    "bhopal": (23.2599, 77.4126),
    "patna": (25.5941, 85.1376),
    "kochi": (9.9312, 76.2673),
    "thiruvananthapuram": (8.5241, 76.9366),
}

_CATEGORY_GROUPS: tuple[frozenset[str], ...] = (
    frozenset({"sanitation", "sanitation and waste management", "public health", "healthcare"}),
    frozenset({"water supply", "sanitation", "sanitation and waste management"}),
    frozenset({"roads and infrastructure", "roads", "public safety", "public transport"}),
    frozenset({"electricity", "public safety"}),
)

RECOMMENDED_ACTIONS: dict[str, str] = {
    "Low": "Continue normal processing.",
    "Medium": "Request clarification or additional evidence.",
    "High": "Flag for government official verification.",
}

_HISTORICAL_RE = re.compile(
    r"\b(last\s+year|years?\s+ago|already\s+resolved|already\s+repaired|"
    r"was\s+fixed\s+last\s+month|completely\s+fixed)\b",
    re.IGNORECASE,
)
_URGENT_NOW_RE = re.compile(
    r"\b(happening\s+right\s+now|emergency\s+now|active\s+right\s+now|urgent\s+life\s+danger)\b",
    re.IGNORECASE,
)
_NO_WATER_RE = re.compile(r"\b(no\s+water\s+supply|zero\s+water|completely\s+dry\s+tap)\b", re.IGNORECASE)
_FLOOD_TAP_RE = re.compile(r"\b(water\s+overflowing\s+from\s+every\s+tap|excess\s+tap\s+flooding)\b", re.IGNORECASE)


@dataclass(frozen=True)
class FraudScreeningResult:
    """Structured output returned by :func:`screen_grievance_risk`."""

    risk_category: str  # "Low" | "Medium" | "High"
    risk_score: float | None  # None unless a calibrated model is installed
    is_calibrated: bool
    heuristic_risk_index: float  # Transparent bounded [0.0, 1.0] uncalibrated index
    risk_score_type: str
    warning_signals: list[dict[str, Any]]
    explanation: str
    recommended_action: str
    image_relevance_status: str
    method: str
    signal_breakdown: dict[str, float]

    def to_dict(self) -> dict[str, Any]:
        return {
            "risk_category": self.risk_category,
            "risk_score": self.risk_score,
            "is_calibrated": self.is_calibrated,
            "heuristic_risk_index": self.heuristic_risk_index,
            "risk_score_type": self.risk_score_type,
            "warning_signals": [dict(s) for s in self.warning_signals],
            "explanation": self.explanation,
            "recommended_action": self.recommended_action,
            "image_relevance_status": self.image_relevance_status,
            "method": self.method,
            "signal_breakdown": dict(self.signal_breakdown),
        }


def get_screener_metadata() -> dict[str, Any]:
    """Return transparent metadata about the suspicious grievance screener."""
    return {
        "method": SCREENER_METHOD,
        "uses_pretrained_models": False,
        "is_calibrated": False,
        "risk_score_type": "uncalibrated_heuristic_risk_index",
        "auto_rejects_or_labels_fake": False,
        "missing_photo_is_risk_signal": False,
        "short_text_is_risk_signal": False,
        "language_difference_is_risk_signal": False,
    }


def compute_shannon_entropy(text: str) -> float:
    """Compute character-level Shannon entropy in bits."""
    compact = re.sub(r"\s+", "", text.lower())
    if not compact:
        return 0.0
    counts = Counter(compact)
    total = len(compact)
    entropy = 0.0
    for count in counts.values():
        p = count / total
        entropy -= p * math.log2(p)
    return entropy


def _is_primarily_latin(text: str) -> bool:
    letters = [ch for ch in text if ch.isalpha()]
    if not letters:
        return True
    ascii_letters = sum(1 for ch in letters if ch.isascii())
    return (ascii_letters / len(letters)) >= 0.70


def _parse_ts(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _valid_coord(val: Any, low: float, high: float) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num) or not (low <= num <= high):
        return None
    return num


def _categories_compatible(cat_a: str, cat_b: str) -> bool:
    a = cat_a.strip().lower()
    b = cat_b.strip().lower()
    if a == b:
        return True
    for grp in _CATEGORY_GROUPS:
        if a in grp and b in grp:
            return True
    return False


def _score_text_quality(
    title: str,
    description: str,
) -> tuple[float, list[dict[str, Any]]]:
    """Evaluate information content, spam patterns, and gibberish (script-aware)."""
    combined = f"{title} {description}".strip()
    signals: list[dict[str, Any]] = []
    score = 0.0

    if not combined:
        return 0.0, signals

    compact = re.sub(r"\s+", "", combined)
    alpha_count = sum(1 for ch in combined if ch.isalpha())
    symbol_count = sum(1 for ch in combined if not ch.isalnum() and not ch.isspace())
    entropy = compute_shannon_entropy(combined)
    tokens = normalize_multilingual_text(combined).split()
    content_tokens = tokenize_multilingual(combined)
    is_latin = _is_primarily_latin(combined)

    # 1. Promotional / link spam check (script-independent).
    urls = _URL_RE.findall(combined)
    if _PROMO_SPAM_PATTERNS.search(combined) or (urls and len(content_tokens) < 12):
        score += 0.62
        signals.append({
            "code": "spam_or_promotional_content",
            "severity": "high",
            "message": "Text contains promotional phrasing or unexpected links typical of spam.",
            "evidence": {"url_count": len(urls)},
        })
    elif len(urls) >= 2:
        score += 0.30
        signals.append({
            "code": "multiple_external_links",
            "severity": "medium",
            "message": "Complaint contains multiple external links; please verify relevance.",
            "evidence": {"url_count": len(urls)},
        })

    # 2. Only punctuation/symbols or digits with virtually no words.
    if len(compact) >= 4 and alpha_count == 0:
        score += 0.68
        signals.append({
            "code": "no_meaningful_text",
            "severity": "high",
            "message": "Submission contains only numbers or symbols with no readable description.",
            "evidence": {"symbol_count": symbol_count, "alpha_count": alpha_count},
        })
        return min(1.0, score), signals

    if len(compact) >= 10 and (symbol_count / len(compact)) > 0.48:
        score += 0.45
        signals.append({
            "code": "excessive_symbols",
            "severity": "medium",
            "message": "An unusually high proportion of punctuation/symbols was detected.",
            "evidence": {"symbol_ratio": round(symbol_count / len(compact), 3)},
        })

    # 3. Very low character entropy or long repeated character runs (e.g., "aaaaaaaaaa").
    if _REPEATED_CHAR_RE.search(combined.lower()):
        score += 0.45
        signals.append({
            "code": "repeated_characters",
            "severity": "medium",
            "message": "Long repeated character sequences were detected in the text.",
            "evidence": {"entropy_bits": round(entropy, 2)},
        })
    elif len(compact) >= 12 and entropy < 1.85:
        score += 0.58
        signals.append({
            "code": "low_information_entropy",
            "severity": "high",
            "message": "Text shows very low character variety consistent with repeated or placeholder input.",
            "evidence": {"entropy_bits": round(entropy, 2)},
        })

    # 4. Token repetition ratio (e.g., "test test test test test").
    if len(tokens) >= 4:
        diversity = len(set(tokens)) / len(tokens)
        if diversity <= 0.35:
            score += 0.52
            signals.append({
                "code": "repetitive_token_spam",
                "severity": "high",
                "message": "The same word or phrase is repeated excessively throughout the complaint.",
                "evidence": {"unique_token_ratio": round(diversity, 3), "token_count": len(tokens)},
            })

    # 5. Explicit placeholder / test-only submissions (must be predominantly placeholder tokens).
    if tokens:
        placeholder_hits = sum(1 for tok in tokens if tok in _EXPLICIT_PLACEHOLDERS)
        placeholder_ratio = placeholder_hits / len(tokens)
        if placeholder_ratio >= 0.70 and len(content_tokens) <= 4:
            score += 0.65
            signals.append({
                "code": "placeholder_or_test_text",
                "severity": "high",
                "message": "Text appears to be a test or placeholder message rather than a civic grievance.",
                "evidence": {"placeholder_ratio": round(placeholder_ratio, 3)},
            })

    # 6. Latin-script-only keyboard-mash / gibberish detection.
    # NEVER runs on Telugu or Hindi scripts to guarantee multilingual fairness.
    if is_latin and tokens:
        latin_words = [t for t in tokens if t.isalpha() and t.isascii() and len(t) >= 4]
        if latin_words:
            mash_words = 0
            for word in latin_words:
                low = word.lower()
                no_vowels = not any(ch in _VOWELS for ch in low)
                has_cluster = bool(_CONSONANT_CLUSTER_RE.search(low))
                has_kb_seq = any(seq in low for seq in _KEYBOARD_MASH_SUBSTRINGS)
                if has_kb_seq or (no_vowels and len(low) >= 5) or has_cluster:
                    mash_words += 1
            mash_ratio = mash_words / len(latin_words)
            if mash_ratio >= 0.50 and (mash_words >= 2 or len(latin_words) == 1):
                score += 0.60
                signals.append({
                    "code": "gibberish_or_keyboard_mash",
                    "severity": "high",
                    "message": "Text contains random character sequences or keyboard mashing.",
                    "evidence": {"suspicious_word_ratio": round(mash_ratio, 3)},
                })

    # 7. Unexpected phone-spam bursts inside complaint text.
    if len(_PHONE_SPAM_RE.findall(combined)) >= 3:
        score += 0.25
        signals.append({
            "code": "excessive_phone_numbers",
            "severity": "low",
            "message": "Multiple phone numbers appear inside the grievance text.",
            "evidence": {"phone_count": len(_PHONE_SPAM_RE.findall(combined))},
        })

    return min(1.0, score), signals


def _score_title_description_consistency(
    title: str,
    description: str,
) -> tuple[float, list[dict[str, Any]]]:
    """Flag mismatch only when both title and description are substantive yet unrelated."""
    if not title.strip() or not description.strip():
        return 0.0, []

    title_tokens = tokenize_multilingual(title)
    desc_tokens = tokenize_multilingual(description)
    # Do not penalize short complementary titles/descriptions (e.g., "Water leak" + "Since morning").
    if len(title_tokens) < 3 or len(desc_tokens) < 4:
        return 0.0, []

    channels = compute_text_similarity_channels(title, description)
    combined = channels["combined_similarity"]
    word_sim = channels["word_similarity"]
    concept_sim = channels["concept_similarity"]

    # Check if both sides have *conflicting* civic concepts or near-zero overlap.
    if combined < 0.08 and word_sim < 0.08 and concept_sim < 0.10:
        return 0.42, [{
            "code": "title_description_mismatch",
            "severity": "medium",
            "message": (
                "The grievance title and detailed description appear unrelated. "
                "Please review or clarify the issue details."
            ),
            "evidence": {
                "combined_similarity": combined,
                "word_similarity": word_sim,
                "concept_similarity": concept_sim,
            },
        }]

    return 0.0, []


def _score_category_alignment(
    claimed_category: str | None,
    predicted_category: str | None,
    classifier_confidence: float | None,
) -> tuple[float, list[dict[str, Any]]]:
    if not claimed_category or not predicted_category:
        return 0.0, []
    if classifier_confidence is None or classifier_confidence < 0.65:
        return 0.0, []
    if _categories_compatible(claimed_category, predicted_category):
        return 0.0, []
    return 0.30, [{
        "code": "category_content_mismatch",
        "severity": "medium",
        "message": (
            f"Selected category ('{claimed_category}') differs from the content "
            f"signals pointing to '{predicted_category}'."
        ),
        "evidence": {
            "claimed_category": claimed_category,
            "predicted_category": predicted_category,
            "classifier_confidence": round(classifier_confidence, 4),
        },
    }]


def _score_image_relevance(
    title: str,
    description: str,
    image_metadata: Mapping[str, Any] | None,
    reporter_history: list[Mapping[str, Any]],
    image_relevance_fn: Callable[[Mapping[str, Any], str], float] | None,
) -> tuple[float, str, list[dict[str, Any]]]:
    """Check image integrity, reuse, and optional caption/vision relevance.

    Missing photos NEVER add risk.
    """
    if not image_metadata:
        return 0.0, "no_image_provided", []

    signals: list[dict[str, Any]] = []
    score = 0.0
    status = "vision_model_unavailable"
    combined_text = f"{title}. {description}".strip(". ").strip()

    mime_type = str(image_metadata.get("mime_type") or "").strip().lower()
    size_bytes = image_metadata.get("size_bytes")
    if mime_type and not mime_type.startswith("image/"):
        score += 0.32
        signals.append({
            "code": "invalid_image_type",
            "severity": "medium",
            "message": "Attached file does not appear to be a valid image format.",
            "evidence": {"mime_type": mime_type},
        })
    if isinstance(size_bytes, (int, float)) and size_bytes <= 0:
        score += 0.25
        signals.append({
            "code": "empty_image_file",
            "severity": "low",
            "message": "Attached image file appears empty.",
            "evidence": {"size_bytes": size_bytes},
        })

    # Reused image hash check against unrelated prior submissions.
    img_hash = str(image_metadata.get("sha256_hash") or "").strip().lower()
    if img_hash and reporter_history:
        for prior in reporter_history:
            prior_hash = str(prior.get("image_hash") or "").strip().lower()
            if prior_hash and prior_hash == img_hash:
                prior_desc = str(prior.get("description") or "")
                sim = (
                    compute_text_similarity_channels(combined_text, prior_desc)[
                        "combined_similarity"
                    ]
                    if prior_desc.strip()
                    else 0.0
                )
                if sim < 0.45:
                    score += 0.50
                    status = "reused_image_mismatch"
                    signals.append({
                        "code": "reused_image_across_unrelated_complaints",
                        "severity": "high",
                        "message": "The exact same photo hash was used in a different prior submission.",
                        "evidence": {"prior_similarity": sim},
                    })
                    break

    # Optional vision/OCR/caption relevance check.
    if image_relevance_fn is not None:
        try:
            rel_score = float(image_relevance_fn(image_metadata, combined_text))
            rel_score = max(0.0, min(1.0, rel_score))
            status = "vision_evaluated"
            if rel_score < 0.25:
                score += 0.45
                signals.append({
                    "code": "image_text_low_relevance",
                    "severity": "medium",
                    "message": "Automated vision check found low alignment between the attached photo and description.",
                    "evidence": {"relevance_score": round(rel_score, 4)},
                })
        except Exception:
            status = "vision_evaluation_failed"
    else:
        desc_parts = [
            str(image_metadata.get("caption") or "").strip(),
            str(image_metadata.get("ocr_text") or "").strip(),
            " ".join(str(lbl) for lbl in (image_metadata.get("labels") or []) if lbl),
        ]
        image_desc = " ".join(part for part in desc_parts if part).strip()
        if image_desc:
            status = "caption_evaluated"
            rel = compute_text_similarity_channels(combined_text, image_desc)
            if rel["combined_similarity"] < 0.12 and rel["concept_similarity"] < 0.15:
                score += 0.40
                signals.append({
                    "code": "image_caption_mismatch",
                    "severity": "medium",
                    "message": "Provided image description/labels do not appear aligned with the reported issue.",
                    "evidence": {"image_text_similarity": rel["combined_similarity"]},
                })

    return min(1.0, score), status, signals


def _score_location_consistency(
    latitude: float | None,
    longitude: float | None,
    city: str | None,
) -> tuple[float, list[dict[str, Any]]]:
    """Validate GPS bounds and detect major city-vs-GPS mismatches."""
    signals: list[dict[str, Any]] = []
    if latitude is None and longitude is None:
        # Missing GPS is never penalized.
        return 0.0, signals

    valid_lat = _valid_coord(latitude, -90.0, 90.0)
    valid_lon = _valid_coord(longitude, -180.0, 180.0)
    if valid_lat is None or valid_lon is None:
        return 0.38, [{
            "code": "invalid_gps_coordinates",
            "severity": "medium",
            "message": "Provided GPS coordinates are out of valid latitude/longitude bounds.",
            "evidence": {"latitude": latitude, "longitude": longitude},
        }]

    if abs(valid_lat) < 0.001 and abs(valid_lon) < 0.001:
        return 0.35, [{
            "code": "placeholder_gps_coordinates",
            "severity": "medium",
            "message": "Provided GPS coordinates appear to be default placeholder values (0, 0).",
            "evidence": {"latitude": valid_lat, "longitude": valid_lon},
        }]

    if city and isinstance(city, str):
        city_key = city.strip().lower()
        if city_key in _CITY_CENTROIDS:
            c_lat, c_lon = _CITY_CENTROIDS[city_key]
            dist_km = haversine_distance_km(valid_lat, valid_lon, c_lat, c_lon)
            if dist_km > 250.0:
                return 0.48, [{
                    "code": "location_text_gps_mismatch",
                    "severity": "medium",
                    "message": (
                        f"Entered city ('{city.strip()}') is approx. {int(round(dist_km))} km "
                        "away from the submitted GPS coordinates."
                    ),
                    "evidence": {"city": city.strip(), "distance_km": round(dist_km, 1)},
                }]

    return 0.0, signals


def _score_repetition_patterns(
    title: str,
    description: str,
    submitted_at: datetime | None,
    reporter_history: list[Mapping[str, Any]],
) -> tuple[float, list[dict[str, Any]]]:
    """Detect suspicious bursts or repeated identical payloads.

    2–3 distinct genuine complaints from the same citizen add 0.0 risk.
    """
    if not reporter_history:
        return 0.0, []

    combined = f"{title}. {description}".strip(". ").strip()
    now = submitted_at or datetime.now(timezone.utc)
    recent_24h = 0
    recent_1h = 0
    near_identical_count = 0

    for item in reporter_history:
        ts = _parse_ts(item.get("submitted_at"))
        within_24h = True
        if ts is not None:
            age_hours = abs((now - ts).total_seconds()) / 3600.0
            within_24h = age_hours <= 24.0
            if age_hours <= 1.0:
                recent_1h += 1
        if within_24h:
            recent_24h += 1
            prior_text = f"{item.get('title') or ''}. {item.get('description') or ''}".strip(". ").strip()
            if prior_text:
                sim = compute_text_similarity_channels(combined, prior_text)["combined_similarity"]
                if sim >= 0.78:
                    near_identical_count += 1

    signals: list[dict[str, Any]] = []
    score = 0.0

    if near_identical_count >= 2:
        score += 0.65
        signals.append({
            "code": "repeated_identical_submissions",
            "severity": "high",
            "message": (
                f"Detected {near_identical_count} recent near-identical submission(s) "
                "from the same account within 24 hours."
            ),
            "evidence": {"near_identical_24h": near_identical_count},
        })
    elif recent_1h >= 5:
        score += 0.58
        signals.append({
            "code": "rapid_submission_burst",
            "severity": "high",
            "message": (
                f"Detected {recent_1h} submissions from the same account within 1 hour. "
                "Flagged for verification against accidental or automated flooding."
            ),
            "evidence": {"submissions_last_hour": recent_1h},
        })
    elif recent_24h >= 8:
        score += 0.36
        signals.append({
            "code": "high_submission_volume",
            "severity": "medium",
            "message": "Unusually high submission volume from the same account in 24 hours.",
            "evidence": {"submissions_24h": recent_24h},
        })

    return min(1.0, score), signals


def _score_contradictions(
    description: str,
    context: Mapping[str, Any] | None,
) -> tuple[float, list[dict[str, Any]]]:
    signals: list[dict[str, Any]] = []
    score = 0.0

    if _HISTORICAL_RE.search(description) and _URGENT_NOW_RE.search(description):
        score += 0.35
        signals.append({
            "code": "temporal_contradiction",
            "severity": "medium",
            "message": "Description mentions both a previously resolved past incident and an active emergency.",
            "evidence": {},
        })

    if _NO_WATER_RE.search(description) and _FLOOD_TAP_RE.search(description):
        score += 0.35
        signals.append({
            "code": "conflicting_issue_claims",
            "severity": "medium",
            "message": "Description contains conflicting statements about water availability.",
            "evidence": {},
        })

    if context:
        affected = context.get("affected_people")
        if isinstance(affected, (int, float)) and not isinstance(affected, bool) and affected < 0:
            score += 0.35
            signals.append({
                "code": "invalid_context_values",
                "severity": "medium",
                "message": "Structured context contains impossible negative values.",
                "evidence": {"affected_people": affected},
            })

    return min(1.0, score), signals


def screen_grievance_risk(
    *,
    description: str,
    title: str | None = None,
    claimed_category: str | None = None,
    predicted_category: str | None = None,
    classifier_confidence: float | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    city: str | None = None,
    submitted_at: str | datetime | None = None,
    image_metadata: Mapping[str, Any] | None = None,
    reporter_history: Iterable[Mapping[str, Any]] | None = None,
    context: Mapping[str, Any] | None = None,
    image_relevance_fn: Callable[[Mapping[str, Any], str], float] | None = None,
) -> FraudScreeningResult:
    """Assess grievance verification risk using transparent, fair heuristics.

    Never labels a grievance or citizen as "fake" automatically.
    """
    if not isinstance(description, str):
        raise TypeError(f"description must be a str, got {type(description).__name__}.")

    title_str = title.strip() if isinstance(title, str) else ""
    desc_str = description.strip()
    history_list = list(reporter_history) if reporter_history is not None else []
    ts = _parse_ts(submitted_at)

    text_score, text_signals = _score_text_quality(title_str, desc_str)
    consistency_score, consistency_signals = _score_title_description_consistency(
        title_str, desc_str
    )
    category_score, category_signals = _score_category_alignment(
        claimed_category, predicted_category, classifier_confidence
    )
    image_score, image_status, image_signals = _score_image_relevance(
        title_str, desc_str, image_metadata, history_list, image_relevance_fn
    )
    location_score, location_signals = _score_location_consistency(
        latitude, longitude, city
    )
    repetition_score, repetition_signals = _score_repetition_patterns(
        title_str, desc_str, ts, history_list
    )
    contradiction_score, contradiction_signals = _score_contradictions(
        desc_str, context
    )

    all_signals = (
        text_signals
        + consistency_signals
        + category_signals
        + image_signals
        + location_signals
        + repetition_signals
        + contradiction_signals
    )

    breakdown = {
        "text_quality_spam": round(text_score, 4),
        "title_description_consistency": round(consistency_score, 4),
        "category_alignment": round(category_score, 4),
        "image_relevance": round(image_score, 4),
        "location_consistency": round(location_score, 4),
        "repetition_pattern": round(repetition_score, 4),
        "contradictions": round(contradiction_score, 4),
    }

    # Noisy-OR probability-style fusion of independent warning signals.
    # Always reported honestly as an uncalibrated heuristic risk index.
    # Each strong single signal raises risk appropriately without letting
    # benign missing optional fields push the index above Low.
    one_minus_prod = 1.0
    for sig_val in breakdown.values():
        one_minus_prod *= 1.0 - max(0.0, min(0.95, sig_val))
    heuristic_index = round(1.0 - one_minus_prod, 4)

    high_signal_count = sum(1 for s in all_signals if s["severity"] == "high")
    if heuristic_index >= 0.58 or (high_signal_count >= 1 and heuristic_index >= 0.50):
        risk_category = "High"
    elif heuristic_index >= 0.28 or len(all_signals) >= 1 and heuristic_index >= 0.25:
        risk_category = "Medium"
    else:
        risk_category = "Low"

    recommended_action = RECOMMENDED_ACTIONS[risk_category]

    if not all_signals:
        explanation = (
            "No suspicious indicators were detected. Missing photos, concise descriptions, "
            "and regional language text are not treated as risk signals. "
            "This screening uses an uncalibrated heuristic risk index (not a calibrated ML probability)."
        )
    else:
        reasons = "; ".join(s["message"] for s in all_signals[:3])
        explanation = (
            f"Risk category '{risk_category}' based on {len(all_signals)} warning signal(s): "
            f"{reasons} This screening does not declare a grievance fake and uses an "
            "uncalibrated heuristic risk index pending human review."
        )

    return FraudScreeningResult(
        risk_category=risk_category,
        risk_score=None,
        is_calibrated=False,
        heuristic_risk_index=heuristic_index,
        risk_score_type="uncalibrated_heuristic_risk_index",
        warning_signals=all_signals,
        explanation=explanation,
        recommended_action=recommended_action,
        image_relevance_status=image_status,
        method=SCREENER_METHOD,
        signal_breakdown=breakdown,
    )
