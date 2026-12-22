"""Lightweight multilingual complaint processing module for JanMitra.

Supported languages:
    - English (``en``)
    - Telugu (``te``)
    - Hindi (``hi``)

Approach:
    Uses Unicode script inspection (Telugu ``U+0C00-U+0C7F``, Devanagari
    ``U+0900-U+097F``, and basic Latin ``A-Z/a-z``) with zero external
    dependencies, no paid APIs, and no pretrained model downloads.

Important honesty & limitations:
    - **Script detection is NOT translation.** When no translation provider is
      configured, Telugu, Hindi, and mixed-language texts are preserved
      verbatim in ``processed_text`` and flagged as requiring translation
      before English-only downstream modules run.
    - Devanagari is shared across Hindi, Marathi, Sanskrit, Nepali, and other
      languages; this baseline maps Devanagari to Hindi (``hi``) as a heuristic.
    - Basic Latin is shared across English, other European languages, and
      romanized Telugu/Hindi (Tenglish/Hinglish); script counting alone cannot
      reliably separate those from English.
    - ``confidence`` is a heuristic script-ratio estimate in ``[0.0, 1.0]``,
      NOT a calibrated statistical probability from a trained model.
"""

from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Any, Protocol

PROCESSOR_METHOD = "unicode_script_heuristic"
CONFIDENCE_TYPE = "heuristic_script_ratio"

SUPPORTED_LANGUAGES: dict[str, str] = {
    "en": "English",
    "te": "Telugu",
    "hi": "Hindi",
}

# Minimum fraction of alphabetic characters required for a second supported
# script to classify a complaint as mixed-language.
MIXED_SCRIPT_THRESHOLD = 0.20
UNSUPPORTED_SCRIPT_THRESHOLD = 0.50

_SMART_APOSTROPHES_RE = re.compile(r"[\u2018\u2019`]")
_SMART_QUOTES_RE = re.compile(r"[\u201c\u201d]")
_WHITESPACE_RE = re.compile(r"\s+")


class TranslationProvider(Protocol):
    """Protocol for future pluggable translation engines."""

    name: str

    def translate_to_english(self, text: str, source_language_code: str) -> str:
        """Translate ``text`` from ``source_language_code`` into English."""


@dataclass(frozen=True)
class LanguageProcessingResult:
    """Structured output returned by :func:`process_complaint_language`.

    Attributes:
        detected_language: ``"English"``, ``"Telugu"``, ``"Hindi"``,
            ``"Mixed"``, ``"Unsupported"``, or ``None`` for empty input.
        language_code: ``"en"``, ``"te"``, ``"hi"``, ``"mixed"``, or ``None``
            for empty/unsupported input.
        confidence: Heuristic script-ratio estimate in ``[0.0, 1.0]``. Not a
            calibrated ML probability.
        original_text: Unmodified input text.
        processed_text: Normalized English text (for English or translated
            complaints), original text preserved (for Telugu/Hindi/mixed/
            unsupported without translation), or ``""`` for empty input.
        status: One of ``"processed"``, ``"translation_required"``,
            ``"translated"``, ``"mixed_language"``, ``"unsupported_script"``,
            or ``"empty_input"``.
        method: Always ``"unicode_script_heuristic"``.
        confidence_type: Always ``"heuristic_script_ratio"``.
        requires_translation: ``True`` when translation is needed before
            English-only downstream processing.
        script_breakdown: Alphabetic character counts per script bucket.
        explanation: Transparent description of the detection and handling.
        translation_applied: ``True`` only when a configured translator ran.
        translator_name: Name of the translator provider, if applied.
    """

    detected_language: str | None
    language_code: str | None
    confidence: float
    original_text: str
    processed_text: str
    status: str
    method: str
    confidence_type: str
    requires_translation: bool
    script_breakdown: dict[str, int]
    explanation: str
    translation_applied: bool = False
    translator_name: str | None = None

    def to_dict(self) -> dict[str, Any]:
        """Serialize the result to a JSON-compatible dictionary."""
        return {
            "detected_language": self.detected_language,
            "language_code": self.language_code,
            "confidence": self.confidence,
            "original_text": self.original_text,
            "processed_text": self.processed_text,
            "status": self.status,
            "method": self.method,
            "confidence_type": self.confidence_type,
            "requires_translation": self.requires_translation,
            "script_breakdown": dict(self.script_breakdown),
            "explanation": self.explanation,
            "translation_applied": self.translation_applied,
            "translator_name": self.translator_name,
        }


def get_language_processor_metadata() -> dict[str, Any]:
    """Return transparent metadata and known limitations of this module."""
    return {
        "method": PROCESSOR_METHOD,
        "confidence_type": CONFIDENCE_TYPE,
        "supported_languages": dict(SUPPORTED_LANGUAGES),
        "uses_paid_apis": False,
        "uses_pretrained_models": False,
        "provides_builtin_translation": False,
        "mixed_script_threshold": MIXED_SCRIPT_THRESHOLD,
        "unsupported_script_threshold": UNSUPPORTED_SCRIPT_THRESHOLD,
        "limitations": [
            "Script detection is not translation; Telugu and Hindi texts require an external translation provider before English-only downstream analysis.",
            "Devanagari script is shared by Hindi, Marathi, Sanskrit, Nepali, and other languages; Devanagari detection is mapped to Hindi by heuristic.",
            "Basic Latin script cannot reliably distinguish English from other Latin-script languages or romanized Telugu/Hindi (Tenglish/Hinglish).",
            "Confidence is a heuristic Unicode script-ratio estimate, not a calibrated ML probability.",
        ],
    }


def _classify_char_script(char: str) -> str | None:
    """Classify an alphabetic character into a script bucket, or ``None``."""
    if not char.isalpha():
        return None
    code = ord(char)
    if 0x0C00 <= code <= 0x0C7F:
        return "telugu"
    if 0x0900 <= code <= 0x097F:
        return "devanagari"
    if (0x0041 <= code <= 0x005A) or (0x0061 <= code <= 0x007A):
        return "latin"
    return "other"


def count_script_characters(text: str) -> dict[str, int]:
    """Count alphabetic characters belonging to Telugu, Devanagari, Latin, and other scripts.

    Raises:
        TypeError: If ``text`` is not a ``str``.
    """
    if not isinstance(text, str):
        raise TypeError(f"Complaint text must be a str, got {type(text).__name__}.")

    counts = {"telugu": 0, "devanagari": 0, "latin": 0, "other": 0}
    for char in text:
        bucket = _classify_char_script(char)
        if bucket is not None:
            counts[bucket] += 1
    return counts


def normalize_english_text(text: str) -> str:
    """Normalize English text while preserving punctuation for downstream rules.

    Sentence boundaries and punctuation are retained so downstream modules
    (such as negation and historical-incident checks) continue working.
    """
    if not isinstance(text, str):
        raise TypeError(f"Complaint text must be a str, got {type(text).__name__}.")

    cleaned = _SMART_APOSTROPHES_RE.sub("'", text)
    cleaned = _SMART_QUOTES_RE.sub('"', cleaned)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def detect_language(
    text: str,
    *,
    mixed_threshold: float = MIXED_SCRIPT_THRESHOLD,
    unsupported_threshold: float = UNSUPPORTED_SCRIPT_THRESHOLD,
) -> tuple[str | None, str | None, float, dict[str, int], str]:
    """Detect likely language from Unicode script composition.

    Returns:
        ``(detected_language, language_code, confidence, script_breakdown, status)``
    """
    if not (0.0 < mixed_threshold < 0.5):
        raise ValueError(
            f"mixed_threshold must be between 0.0 and 0.5 (exclusive), got {mixed_threshold!r}."
        )
    if not (0.0 < unsupported_threshold <= 1.0):
        raise ValueError(
            f"unsupported_threshold must be in (0.0, 1.0], got {unsupported_threshold!r}."
        )

    counts = count_script_characters(text)
    total = sum(counts.values())
    if total == 0:
        return None, None, 0.0, counts, "empty_input"

    other_ratio = counts["other"] / total
    supported_pairs = [
        ("telugu", "Telugu", "te", counts["telugu"]),
        ("devanagari", "Hindi", "hi", counts["devanagari"]),
        ("latin", "English", "en", counts["latin"]),
    ]
    supported_pairs.sort(key=lambda item: (-item[3], item[0]))
    top_bucket, top_lang, top_code, top_count = supported_pairs[0]
    _sec_bucket, _sec_lang, _sec_code, second_count = supported_pairs[1]
    top_ratio = top_count / total
    second_ratio = second_count / total

    if other_ratio >= unsupported_threshold or top_count == 0:
        return "Unsupported", None, round(other_ratio, 4), counts, "unsupported_script"

    if second_ratio >= mixed_threshold:
        return "Mixed", "mixed", round(top_ratio, 4), counts, "mixed_language"

    if top_bucket == "latin":
        return top_lang, top_code, round(top_ratio, 4), counts, "processed"

    return top_lang, top_code, round(top_ratio, 4), counts, "translation_required"


def _apply_translator(
    text: str,
    source_language_code: str,
    translator: TranslationProvider,
) -> tuple[str, str]:
    """Run a configured pluggable translator and validate its output."""
    if not hasattr(translator, "translate_to_english"):
        raise TypeError("translator must implement translate_to_english(text, source_language_code).")
    translator_name = getattr(translator, "name", translator.__class__.__name__)
    translated = translator.translate_to_english(text, source_language_code)
    if not isinstance(translated, str) or not translated.strip():
        raise ValueError(
            f"Translator '{translator_name}' returned an empty or non-string translation."
        )
    return normalize_english_text(translated), str(translator_name)


def process_complaint_language(
    text: str,
    *,
    translator: TranslationProvider | None = None,
    mixed_threshold: float = MIXED_SCRIPT_THRESHOLD,
    unsupported_threshold: float = UNSUPPORTED_SCRIPT_THRESHOLD,
) -> LanguageProcessingResult:
    """Detect complaint language and prepare text safely for downstream services.

    - **English:** Returns normalized English text in ``processed_text`` with
      ``status="processed"``.
    - **Telugu / Hindi:** Without a ``translator``, preserves ``original_text``
      and returns ``status="translation_required"`` with
      ``requires_translation=True`` (never pretending detection is translation).
    - **Mixed:** Preserves ``original_text`` with ``status="mixed_language"``
      and ``requires_translation=True`` unless a ``translator`` is provided.
    - **Unsupported / empty:** Fails safely without inventing a language or
      corrupting the original text.

    Raises:
        TypeError: If ``text`` is not a ``str`` or ``translator`` does not
            implement ``translate_to_english``.
        ValueError: If thresholds are invalid or a translator returns empty/non-str output.
    """
    detected_language, language_code, confidence, counts, status = detect_language(
        text,
        mixed_threshold=mixed_threshold,
        unsupported_threshold=unsupported_threshold,
    )
    disclaimer = (
        f"Method: {PROCESSOR_METHOD} (confidence {confidence:.2f} is a heuristic "
        "script ratio, not an ML probability; script detection is not translation)."
    )

    if status == "empty_input":
        return LanguageProcessingResult(
            detected_language=None,
            language_code=None,
            confidence=0.0,
            original_text=text,
            processed_text="",
            status="empty_input",
            method=PROCESSOR_METHOD,
            confidence_type=CONFIDENCE_TYPE,
            requires_translation=False,
            script_breakdown=counts,
            explanation=(
                "No language detected because the input is empty or contains no "
                f"alphabetic characters. {disclaimer}"
            ),
        )

    if status == "unsupported_script":
        return LanguageProcessingResult(
            detected_language=detected_language,
            language_code=None,
            confidence=confidence,
            original_text=text,
            processed_text=text,
            status="unsupported_script",
            method=PROCESSOR_METHOD,
            confidence_type=CONFIDENCE_TYPE,
            requires_translation=True,
            script_breakdown=counts,
            explanation=(
                "Predominant script is outside the supported set (English/Latin, "
                "Telugu, Hindi/Devanagari). Original text preserved without forced "
                f"classification or translation. {disclaimer}"
            ),
        )

    if status == "processed":
        normalized = normalize_english_text(text)
        return LanguageProcessingResult(
            detected_language="English",
            language_code="en",
            confidence=confidence,
            original_text=text,
            processed_text=normalized,
            status="processed",
            method=PROCESSOR_METHOD,
            confidence_type=CONFIDENCE_TYPE,
            requires_translation=False,
            script_breakdown=counts,
            explanation=(
                "Detected Latin script (heuristic for English; romanized text cannot "
                "be separated by script alone). Returned normalized text for "
                f"downstream modules. {disclaimer}"
            ),
        )

    # Telugu, Hindi, or mixed-language input.
    if translator is not None and language_code is not None:
        translated_text, translator_name = _apply_translator(text, language_code, translator)
        return LanguageProcessingResult(
            detected_language=detected_language,
            language_code=language_code,
            confidence=confidence,
            original_text=text,
            processed_text=translated_text,
            status="translated",
            method=PROCESSOR_METHOD,
            confidence_type=CONFIDENCE_TYPE,
            requires_translation=False,
            script_breakdown=counts,
            explanation=(
                f"Detected '{detected_language}' ({language_code}) and translated to "
                f"English using configured provider '{translator_name}'. {disclaimer}"
            ),
            translation_applied=True,
            translator_name=translator_name,
        )

    if status == "mixed_language":
        return LanguageProcessingResult(
            detected_language="Mixed",
            language_code="mixed",
            confidence=confidence,
            original_text=text,
            processed_text=text,
            status="mixed_language",
            method=PROCESSOR_METHOD,
            confidence_type=CONFIDENCE_TYPE,
            requires_translation=True,
            script_breakdown=counts,
            explanation=(
                "Detected multiple supported scripts above the mixed-language "
                f"threshold ({mixed_threshold:.0%}). Original text preserved; "
                f"translation is required because no translation engine is configured. {disclaimer}"
            ),
        )

    # status == "translation_required" (Telugu or Hindi without translator)
    return LanguageProcessingResult(
        detected_language=detected_language,
        language_code=language_code,
        confidence=confidence,
        original_text=text,
        processed_text=text,
        status="translation_required",
        method=PROCESSOR_METHOD,
        confidence_type=CONFIDENCE_TYPE,
        requires_translation=True,
        script_breakdown=counts,
        explanation=(
            f"Detected '{detected_language}' ({language_code}) via Unicode script "
            "analysis. Original text preserved; translation is required before "
            "English-only downstream modules can process it because no translation "
            f"engine is configured. {disclaimer}"
        ),
    )
