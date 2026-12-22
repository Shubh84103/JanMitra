"""Unit tests for the JanMitra multilingual language processing module."""

from __future__ import annotations

import pytest

from app.services.language_processor import (
    CONFIDENCE_TYPE,
    PROCESSOR_METHOD,
    count_script_characters,
    get_language_processor_metadata,
    process_complaint_language,
)


class _DummyTranslator:
    name = "dummy_test_translator"

    def __init__(self, output: str = "Garbage is accumulating near the bus stop.") -> None:
        self._output = output
        self.calls: list[tuple[str, str]] = []

    def translate_to_english(self, text: str, source_language_code: str) -> str:
        self.calls.append((text, source_language_code))
        return self._output


def test_english_text_is_detected_and_normalized() -> None:
    raw = "  Garbage   accumulating\nnear the bus stop!  "
    result = process_complaint_language(raw)

    assert result.detected_language == "English"
    assert result.language_code == "en"
    assert result.status == "processed"
    assert result.requires_translation is False
    assert result.translation_applied is False
    assert result.original_text == raw
    assert result.processed_text == "Garbage accumulating near the bus stop!"
    assert result.confidence == pytest.approx(1.0)
    assert result.confidence_type == CONFIDENCE_TYPE
    assert result.method == PROCESSOR_METHOD

    payload = result.to_dict()
    for key in (
        "detected_language",
        "language_code",
        "confidence",
        "original_text",
        "processed_text",
        "status",
        "method",
    ):
        assert key in payload


def test_telugu_text_preserved_and_flagged_for_translation() -> None:
    raw = "బస్సు స్టాప్ దగ్గర చెత్త పేరుకుపోయింది"
    result = process_complaint_language(raw)

    assert result.detected_language == "Telugu"
    assert result.language_code == "te"
    assert result.status == "translation_required"
    assert result.requires_translation is True
    assert result.translation_applied is False
    assert result.original_text == raw
    assert result.processed_text == raw
    assert result.confidence == pytest.approx(1.0)
    assert result.script_breakdown["telugu"] > 0
    assert "translation is required" in result.explanation.lower()


def test_hindi_text_preserved_and_flagged_for_translation() -> None:
    raw = "बस स्टॉप के पास कचरा जमा हो गया है"
    result = process_complaint_language(raw)

    assert result.detected_language == "Hindi"
    assert result.language_code == "hi"
    assert result.status == "translation_required"
    assert result.requires_translation is True
    assert result.translation_applied is False
    assert result.original_text == raw
    assert result.processed_text == raw
    assert result.confidence == pytest.approx(1.0)
    assert result.script_breakdown["devanagari"] > 0
    assert "translation is required" in result.explanation.lower()


def test_mixed_language_text_handled_safely() -> None:
    telugu_english = "Main road లో పెద్ద pothole ఉంది"
    r_te_en = process_complaint_language(telugu_english)
    assert r_te_en.detected_language == "Mixed"
    assert r_te_en.language_code == "mixed"
    assert r_te_en.status == "mixed_language"
    assert r_te_en.requires_translation is True
    assert r_te_en.processed_text == telugu_english
    assert r_te_en.script_breakdown["latin"] > 0
    assert r_te_en.script_breakdown["telugu"] > 0

    hindi_english = "Main road पर पानी की pipeline टूटी है"
    r_hi_en = process_complaint_language(hindi_english)
    assert r_hi_en.detected_language == "Mixed"
    assert r_hi_en.language_code == "mixed"
    assert r_hi_en.status == "mixed_language"
    assert r_hi_en.requires_translation is True
    assert r_hi_en.processed_text == hindi_english


def test_unsupported_script_handled_safely() -> None:
    tamil = "சாலை மிகவும் சேதமடைந்துள்ளது"
    result = process_complaint_language(tamil)

    assert result.detected_language == "Unsupported"
    assert result.language_code is None
    assert result.status == "unsupported_script"
    assert result.requires_translation is True
    assert result.processed_text == tamil
    assert result.script_breakdown["other"] > 0


@pytest.mark.parametrize("text", ["", "   \n\t  ", "12345 !!! ---"])
def test_empty_or_non_alphabetic_input_handled_safely(text: str) -> None:
    result = process_complaint_language(text)

    assert result.detected_language is None
    assert result.language_code is None
    assert result.status == "empty_input"
    assert result.confidence == 0.0
    assert result.original_text == text
    assert result.processed_text == ""
    assert result.requires_translation is False


def test_pluggable_translator_hook_integrates_cleanly() -> None:
    translator = _DummyTranslator("Garbage is accumulating near the bus stop.")
    raw = "బస్సు స్టాప్ దగ్గర చెత్త పేరుకుపోయింది"
    result = process_complaint_language(raw, translator=translator)

    assert result.status == "translated"
    assert result.translation_applied is True
    assert result.requires_translation is False
    assert result.translator_name == "dummy_test_translator"
    assert result.original_text == raw
    assert result.processed_text == "Garbage is accumulating near the bus stop."
    assert translator.calls == [(raw, "te")]


def test_metadata_documents_limitations() -> None:
    meta = get_language_processor_metadata()
    assert meta["method"] == PROCESSOR_METHOD
    assert meta["uses_paid_apis"] is False
    assert meta["uses_pretrained_models"] is False
    assert meta["provides_builtin_translation"] is False
    assert set(meta["supported_languages"].keys()) == {"en", "te", "hi"}
    assert len(meta["limitations"]) >= 3


def test_invalid_inputs_raise_explicit_errors() -> None:
    with pytest.raises(TypeError):
        process_complaint_language(None)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        process_complaint_language(123)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        count_script_characters(["bad"])  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        process_complaint_language("Hello", mixed_threshold=0.0)
    with pytest.raises(ValueError):
        process_complaint_language("Hello", unsupported_threshold=1.5)
    with pytest.raises(TypeError):
        process_complaint_language("బస్సు స్టాప్", translator="not a translator")  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        process_complaint_language("బస్సు స్టాప్", translator=_DummyTranslator("   "))
