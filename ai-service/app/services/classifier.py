"""Rule-based baseline complaint classification module for JanMitra.

Why rule-based instead of a trained scikit-learn model?
-------------------------------------------------------
``ai-service/datasets/sample_complaints.csv`` is currently empty (0 labeled
examples), so there is insufficient data to train, validate, or calibrate a
machine-learning text classifier reliably. Rather than pretending a trained
model exists, this module implements a transparent, deterministic, weighted
keyword/phrase baseline with zero external runtime dependencies.

When a sufficiently large, labeled dataset is added, a scikit-learn pipeline
(for example, ``TfidfVectorizer`` + ``LogisticRegression`` or ``LinearSVC``
evaluated via stratified cross-validation) can replace or augment this
baseline while preserving the ``ClassificationResult`` output contract.

Supported categories (exact set):
    - Sanitation
    - Water Supply
    - Electricity
    - Roads and Infrastructure
    - Public Health
    - Public Safety

Confidence disclaimer:
    Every ``confidence`` score returned by this module is a **heuristic
    estimate** in ``[0.0, 0.95]`` derived from weighted rule-match strength,
    category dominance, and margin over the runner-up category. It is NOT a
    calibrated statistical probability from a trained model.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
import math
import re
from typing import Any

CLASSIFIER_METHOD = "rule_based_baseline"
CONFIDENCE_TYPE = "heuristic_estimate"

CATEGORIES: tuple[str, ...] = (
    "Sanitation",
    "Water Supply",
    "Electricity",
    "Roads and Infrastructure",
    "Public Health",
    "Public Safety",
)

# Decision thresholds for avoiding forced predictions on weak or tied evidence.
MIN_SCORE_THRESHOLD = 1.5
MIN_SCORE_MARGIN = 1.0
MIN_MARGIN_RATIO = 0.20

# Saturation scale and ceiling for the heuristic confidence estimate.
_STRENGTH_SCALE = 3.0
_MAX_HEURISTIC_CONFIDENCE = 0.95

_APOSTROPHES_RE = re.compile(r"[\u2018\u2019'`]")
_SEPARATORS_RE = re.compile(r"[-_/\\]+")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]")
_WHITESPACE_RE = re.compile(r"\s+")
_TOKEN_RE = re.compile(r"[a-z0-9]+")


@dataclass(frozen=True)
class CategoryRule:
    """Weighted phrase and keyword definitions for a single grievance category."""

    category: str
    description: str
    phrases: Mapping[str, float]
    keywords: Mapping[str, float]


@dataclass(frozen=True)
class MatchedEvidence:
    """Matched evidence and total heuristic score for one category."""

    category: str
    score: float
    matched_phrases: tuple[str, ...]
    matched_keywords: tuple[str, ...]

    @property
    def all_matched_terms(self) -> tuple[str, ...]:
        """Return matched phrases followed by matched single keywords."""
        return self.matched_phrases + self.matched_keywords

    @property
    def match_count(self) -> int:
        """Return total number of matched phrases and keywords."""
        return len(self.matched_phrases) + len(self.matched_keywords)


@dataclass(frozen=True)
class ClassificationResult:
    """Structured output returned by :func:`classify_complaint`.

    Attributes:
        predicted_category: One of :data:`CATEGORIES`, or ``None`` when the
            input is empty, lacks sufficient evidence, or is too ambiguous.
        confidence: Heuristic confidence estimate in ``[0.0, 0.95]``. Not a
            calibrated ML probability.
        confidence_type: Always ``"heuristic_estimate"`` for this baseline.
        explanation: Human-readable explanation of the classification outcome.
        status: One of ``"classified"``, ``"empty_input"``,
            ``"insufficient_evidence"``, or ``"ambiguous"``.
        method: Identifier for the active approach (``"rule_based_baseline"``).
        matched_terms: Mapping of categories with matches to their matched
            phrases/keywords.
        category_scores: Raw weighted evidence score for all six categories.
        candidate_categories: Selected category when classified, competing top
            categories when ambiguous, or an empty list otherwise.
    """

    predicted_category: str | None
    confidence: float
    confidence_type: str
    explanation: str
    status: str
    method: str
    matched_terms: dict[str, list[str]]
    category_scores: dict[str, float]
    candidate_categories: list[str]

    def to_dict(self) -> dict[str, Any]:
        """Serialize the result to a JSON-compatible dictionary."""
        return {
            "predicted_category": self.predicted_category,
            "confidence": self.confidence,
            "confidence_type": self.confidence_type,
            "explanation": self.explanation,
            "status": self.status,
            "method": self.method,
            "matched_terms": {k: list(v) for k, v in self.matched_terms.items()},
            "category_scores": dict(self.category_scores),
            "candidate_categories": list(self.candidate_categories),
        }


DEFAULT_CATEGORY_RULES: dict[str, CategoryRule] = {
    "Sanitation": CategoryRule(
        category="Sanitation",
        description="Solid waste collection, garbage dumping, drains, sewage, and public cleanliness.",
        phrases={
            "garbage collection": 3.5,
            "garbage accumulating": 3.5,
            "garbage accumulation": 3.5,
            "accumulated garbage": 3.5,
            "garbage has accumulated": 3.6,
            "garbage dump": 3.2,
            "garbage dumping": 3.2,
            "garbage pile": 3.2,
            "garbage bin": 3.0,
            "garbage bins": 3.0,
            "garbage truck": 3.0,
            "garbage not collected": 3.8,
            "uncollected garbage": 3.5,
            "uncollected waste": 3.5,
            "waste collection": 3.2,
            "waste accumulating": 3.4,
            "waste accumulation": 3.4,
            "waste disposal": 3.2,
            "waste management": 3.0,
            "solid waste": 3.0,
            "trash pile": 3.0,
            "trash bin": 2.8,
            "trash bins": 2.8,
            "trash can": 2.6,
            "trash cans": 2.6,
            "rubbish pile": 3.0,
            "not collected": 2.0,
            "overflowing drain": 3.5,
            "overflowing drains": 3.5,
            "overflowing bin": 3.2,
            "overflowing bins": 3.2,
            "overflowing dumpster": 3.5,
            "overflowing garbage": 3.5,
            "blocked drain": 3.4,
            "blocked drains": 3.4,
            "clogged drain": 3.4,
            "clogged drains": 3.4,
            "open drain": 3.0,
            "open drains": 3.0,
            "drainage blockage": 3.4,
            "drainage overflow": 3.4,
            "sewage overflow": 3.8,
            "sewage leak": 3.5,
            "sewage leaking": 3.5,
            "sewage water": 3.2,
            "sewer overflow": 3.8,
            "sewer blockage": 3.5,
            "blocked sewer": 3.5,
            "clogged sewer": 3.5,
            "foul smell": 2.2,
            "bad smell": 2.0,
            "dirty toilet": 3.0,
            "public toilet": 2.8,
            "public toilets": 2.8,
            "washroom cleaning": 2.8,
            "illegal dumping": 3.2,
            "sanitation issue": 3.0,
            "sanitation problem": 3.0,
            "dead animal": 3.0,
            "animal carcass": 3.0,
            "street sweeping": 3.0,
            "sweeping not done": 3.0,
            "septic tank": 3.0,
        },
        keywords={
            "sanitation": 2.8,
            "garbage": 2.5,
            "trash": 2.2,
            "rubbish": 2.2,
            "litter": 2.0,
            "littering": 2.2,
            "dumpster": 2.5,
            "dumping": 2.0,
            "waste": 1.8,
            "sewage": 2.6,
            "sewer": 2.5,
            "sewers": 2.5,
            "drain": 1.8,
            "drains": 1.8,
            "drainage": 2.0,
            "gutter": 2.2,
            "gutters": 2.2,
            "filth": 2.2,
            "filthy": 1.8,
            "unhygienic": 2.0,
            "stinking": 1.8,
            "stench": 2.0,
            "sweeping": 1.8,
            "compost": 1.8,
            "sludge": 2.0,
            "urinal": 2.2,
            "urinals": 2.2,
            "latrine": 2.4,
            "debris": 1.5,
            "manhole": 1.2,
        },
    ),
    "Water Supply": CategoryRule(
        category="Water Supply",
        description="Water availability, pipelines, leaks, pressure, tankers, and tap water delivery.",
        phrases={
            "water supply": 3.8,
            "no water": 3.2,
            "water outage": 3.5,
            "water shortage": 3.5,
            "water crisis": 3.4,
            "water cut": 3.2,
            "water leak": 3.4,
            "water leakage": 3.5,
            "water leaking": 3.4,
            "pipe burst": 3.6,
            "burst pipe": 3.6,
            "broken pipe": 3.4,
            "broken pipeline": 3.5,
            "leaking pipe": 3.4,
            "leaking pipeline": 3.5,
            "pipeline leak": 3.5,
            "pipeline burst": 3.6,
            "pipeline leakage": 3.5,
            "water pipeline": 3.5,
            "water main": 3.4,
            "main line leak": 3.2,
            "drinking water": 3.0,
            "tap water": 3.0,
            "clean water": 2.4,
            "potable water": 3.0,
            "water pressure": 3.2,
            "low water pressure": 3.6,
            "irregular water": 3.2,
            "dirty water": 2.8,
            "muddy water": 3.0,
            "discolored water": 3.0,
            "contaminated water": 2.5,
            "water tanker": 3.2,
            "overhead tank": 3.0,
            "water tank": 2.8,
            "water meter": 3.0,
            "water connection": 3.2,
            "hand pump": 3.0,
            "water valve": 3.0,
            "municipal tap": 3.0,
        },
        keywords={
            # Bare "water" is intentionally below MIN_SCORE_THRESHOLD so vague
            # mentions do not force a Water Supply classification.
            "water": 0.9,
            "pipeline": 2.2,
            "pipelines": 2.2,
            "pipe": 1.4,
            "pipes": 1.4,
            "tap": 1.2,
            "taps": 1.2,
            "borewell": 2.6,
            "tanker": 2.0,
            "tankers": 2.0,
            "hydrant": 2.0,
            "plumbing": 1.8,
            "seepage": 1.6,
            "leakage": 1.8,
            "leaking": 1.3,
        },
    ),
    "Electricity": CategoryRule(
        category="Electricity",
        description="Power outages, voltage issues, transformers, wires, meters, and streetlights.",
        phrases={
            "power outage": 3.8,
            "power outages": 3.8,
            "power cut": 3.6,
            "power cuts": 3.6,
            "power failure": 3.6,
            "power loss": 3.4,
            "power supply": 3.5,
            "no electricity": 3.8,
            "no power": 3.4,
            "electricity supply": 3.8,
            "electricity bill": 3.4,
            "power bill": 3.2,
            "electric pole": 3.4,
            "electricity pole": 3.4,
            "broken pole": 2.6,
            "leaning pole": 2.6,
            "transformer blast": 3.8,
            "transformer failure": 3.6,
            "transformer fault": 3.6,
            "transformer burnt": 3.8,
            "transformer exploded": 3.8,
            "short circuit": 3.5,
            "voltage fluctuation": 3.6,
            "voltage fluctuations": 3.6,
            "low voltage": 3.4,
            "high voltage": 3.4,
            "frequent outage": 3.4,
            "frequent outages": 3.4,
            "load shedding": 3.6,
            "street light": 3.2,
            "street lights": 3.2,
            "streetlight not working": 3.6,
            "streetlights not working": 3.6,
            "street light not working": 3.6,
            "street lights not working": 3.6,
            "broken streetlight": 3.4,
            "broken streetlights": 3.4,
            "electric wire": 3.4,
            "electrical wire": 3.4,
            "exposed wire": 3.2,
            "exposed wires": 3.2,
            "hanging wire": 3.2,
            "hanging wires": 3.2,
            "live wire": 3.4,
            "live wires": 3.4,
            "downed wire": 3.4,
            "power line": 3.4,
            "power lines": 3.4,
            "electric meter": 3.4,
            "electricity meter": 3.4,
            "faulty meter": 3.0,
            "sparking wire": 3.4,
            "sparking transformer": 3.6,
            "cable fault": 3.0,
            "feeder fault": 3.2,
            "billing error": 2.0,
        },
        keywords={
            "electricity": 2.8,
            "electrical": 2.4,
            "electric": 2.0,
            # Bare "power" is kept below MIN_SCORE_THRESHOLD to avoid noise.
            "power": 1.0,
            "outage": 2.4,
            "outages": 2.4,
            "blackout": 3.0,
            "blackouts": 3.0,
            "transformer": 2.8,
            "transformers": 2.8,
            "voltage": 2.6,
            "inverter": 1.8,
            "streetlight": 2.6,
            "streetlights": 2.6,
            "substation": 2.8,
            "breaker": 2.0,
            "fuse": 1.8,
            "sparking": 2.2,
            "electrocution": 2.4,
            "wire": 1.2,
            "wires": 1.2,
            "wiring": 1.8,
        },
    ),
    "Roads and Infrastructure": CategoryRule(
        category="Roads and Infrastructure",
        description="Roads, potholes, footpaths, bridges, traffic signals, and civic physical infrastructure.",
        phrases={
            "broken road": 3.6,
            "damaged road": 3.6,
            "road damage": 3.6,
            "bad road": 3.0,
            "road repair": 3.4,
            "road construction": 3.2,
            "road collapse": 3.6,
            "road blockage": 3.0,
            "road blocked": 3.0,
            "cracked road": 3.4,
            "uneven road": 3.2,
            "unpaved road": 3.2,
            "muddy road": 3.0,
            "waterlogged road": 3.2,
            "waterlogging on road": 3.4,
            "pothole repair": 3.6,
            "deep pothole": 3.6,
            "multiple potholes": 3.6,
            "broken footpath": 3.5,
            "damaged footpath": 3.5,
            "broken sidewalk": 3.5,
            "damaged sidewalk": 3.5,
            "broken pavement": 3.4,
            "cracked pavement": 3.4,
            "broken bridge": 3.6,
            "damaged bridge": 3.6,
            "bridge repair": 3.4,
            "bridge collapse": 3.8,
            "damaged culvert": 3.4,
            "broken culvert": 3.4,
            "broken divider": 3.2,
            "damaged divider": 3.2,
            "missing speed breaker": 3.4,
            "speed breaker": 3.0,
            "speed bump": 3.0,
            "traffic signal": 3.2,
            "traffic light": 3.2,
            "signal not working": 3.2,
            "manhole cover": 3.2,
            "broken manhole": 3.2,
            "missing manhole": 3.2,
            "foot overbridge": 3.4,
            "flyover repair": 3.4,
            "road sign": 2.8,
            "missing signage": 2.8,
            "guard rail": 2.8,
            "retaining wall": 3.0,
            "boundary wall": 2.6,
            "bus shelter": 3.0,
            "bus stop": 2.0,
            "public park": 2.2,
            "park bench": 2.6,
            "community hall": 2.4,
            "building collapse": 3.4,
            "cracked wall": 2.6,
            "open pit": 2.8,
            "uncovered pit": 2.8,
        },
        keywords={
            "pothole": 3.0,
            "potholes": 3.0,
            "asphalt": 2.5,
            "bitumen": 2.4,
            "tar": 1.4,
            "footpath": 2.6,
            "footpaths": 2.6,
            "sidewalk": 2.6,
            "sidewalks": 2.6,
            "pavement": 2.4,
            "pavements": 2.4,
            "bridge": 2.0,
            "bridges": 2.0,
            "flyover": 2.5,
            "culvert": 2.5,
            "highway": 2.0,
            "crosswalk": 2.2,
            "divider": 1.8,
            "curb": 1.8,
            "infrastructure": 2.8,
            # Bare "road"/"roads" are below MIN_SCORE_THRESHOLD because many
            # unrelated complaints mention a location "on the road".
            "road": 1.1,
            "roads": 1.1,
            "waterlogging": 2.0,
            "waterlogged": 2.0,
            "paving": 2.0,
            "construction": 1.2,
            "encroachment": 2.0,
            "excavation": 1.8,
            "digging": 1.4,
            "sinkhole": 3.0,
            "rubble": 1.6,
        },
    ),
    "Public Health": CategoryRule(
        category="Public Health",
        description="Hospitals, clinics, medicines, disease outbreaks, mosquitoes, food safety, and health hazards.",
        phrases={
            "public health": 3.8,
            "health hazard": 3.5,
            "health center": 3.2,
            "health centre": 3.2,
            "health clinic": 3.4,
            "primary health": 3.2,
            "government hospital": 3.5,
            "hospital staff": 3.2,
            "no doctor": 3.2,
            "doctor absent": 3.2,
            "doctors absent": 3.2,
            "missing medicines": 3.2,
            "medicine shortage": 3.4,
            "expired medicine": 3.5,
            "expired medicines": 3.5,
            "disease outbreak": 3.8,
            "dengue outbreak": 3.8,
            "malaria outbreak": 3.8,
            "cholera outbreak": 3.8,
            "mosquito breeding": 3.6,
            "mosquito menace": 3.4,
            "fogging needed": 3.5,
            "fogging not done": 3.5,
            "stagnant water": 2.8,
            "contaminated food": 3.4,
            "food poisoning": 3.6,
            "food safety": 3.4,
            "unhygienic food": 3.4,
            "waterborne disease": 3.6,
            "water borne disease": 3.6,
            "stray dog bite": 3.2,
            "dog bite": 3.0,
            "rabies vaccine": 3.6,
            "vaccination camp": 3.4,
            "vaccine shortage": 3.6,
            "ambulance delay": 3.5,
            "no ambulance": 3.5,
            "medical waste": 3.4,
            "biomedical waste": 3.6,
            "infectious disease": 3.6,
            "skin infection": 3.0,
            "breathing problem": 2.8,
            "respiratory issue": 3.0,
            "air pollution": 2.8,
            "toxic fumes": 3.0,
            "toxic smoke": 3.0,
            "chemical spill": 3.0,
            "open defecation": 2.6,
        },
        keywords={
            "dengue": 3.0,
            "malaria": 3.0,
            "cholera": 3.0,
            "typhoid": 2.8,
            "jaundice": 2.6,
            "chikungunya": 3.0,
            "diarrhea": 2.6,
            "diarrhoea": 2.6,
            "vomiting": 2.2,
            "fever": 2.0,
            "infection": 2.0,
            "infections": 2.0,
            "epidemic": 3.0,
            "outbreak": 2.8,
            "pandemic": 2.8,
            "mosquito": 2.4,
            "mosquitoes": 2.4,
            "fogging": 2.8,
            "larvae": 2.5,
            "vaccination": 2.6,
            "vaccine": 2.5,
            "vaccines": 2.5,
            "rabies": 2.8,
            "hospital": 2.4,
            "hospitals": 2.4,
            "clinic": 2.4,
            "clinics": 2.4,
            "dispensary": 2.6,
            "ambulance": 2.6,
            "doctor": 1.8,
            "doctors": 1.8,
            "nurse": 1.6,
            "medicine": 1.8,
            "medicines": 1.8,
            "pharmacy": 1.8,
            "disease": 2.4,
            "diseases": 2.4,
            "illness": 2.2,
            # Bare "health" is kept below MIN_SCORE_THRESHOLD to avoid vague matches.
            "health": 1.3,
            "hygiene": 1.6,
            "pollution": 1.8,
            "pest": 2.0,
            "pests": 2.0,
            "rodent": 2.2,
            "rodents": 2.2,
            "rats": 2.0,
            "rat": 1.6,
        },
    ),
    "Public Safety": CategoryRule(
        category="Public Safety",
        description="Crime, harassment, violence, policing, CCTV, fire/gas emergencies, and hazardous public conditions.",
        phrases={
            "public safety": 3.8,
            "safety hazard": 3.4,
            "safety concern": 3.2,
            "safety issue": 3.2,
            "unsafe area": 3.4,
            "feel unsafe": 3.2,
            "not safe": 2.6,
            "dangerous area": 3.0,
            "road accident": 3.4,
            "traffic accident": 3.4,
            "hit and run": 3.6,
            "rash driving": 3.4,
            "reckless driving": 3.4,
            "drunk driving": 3.5,
            "over speeding": 3.2,
            "chain snatching": 3.8,
            "mobile snatching": 3.8,
            "eve teasing": 3.6,
            "sexual harassment": 3.8,
            "domestic violence": 3.8,
            "street fight": 3.4,
            "gang fight": 3.6,
            "illegal weapon": 3.6,
            "gun shot": 3.8,
            "fire hazard": 3.5,
            "fire accident": 3.6,
            "gas leak": 3.6,
            "gas leakage": 3.6,
            "lpg leak": 3.6,
            "building fire": 3.6,
            "stray dog attack": 3.4,
            "dog attack": 3.2,
            "missing person": 3.4,
            "police patrol": 3.4,
            "no police": 3.2,
            "police response": 3.2,
            "emergency response": 3.0,
            "cctv camera": 3.2,
            "cctv not working": 3.5,
            "security camera": 3.2,
            "security guard": 2.6,
            "suspicious activity": 3.4,
            "suspicious person": 3.2,
            "illegal parking": 2.4,
            "wrong side driving": 3.4,
            "open manhole": 2.6,
            "uncovered manhole": 2.6,
            "night safety": 3.2,
            "women safety": 3.4,
            "child safety": 3.4,
            "drug peddling": 3.6,
            "alcohol nuisance": 3.2,
            "public nuisance": 2.8,
        },
        keywords={
            "safety": 2.0,
            "unsafe": 2.4,
            "danger": 1.6,
            "dangerous": 1.8,
            "crime": 3.0,
            "crimes": 3.0,
            "criminal": 2.6,
            "theft": 3.0,
            "thief": 2.8,
            "thieves": 2.8,
            "robbery": 3.2,
            "robbed": 2.8,
            "burglary": 3.2,
            "snatching": 3.0,
            "assault": 3.2,
            "assaulted": 3.2,
            "harassment": 3.2,
            "harassed": 3.0,
            "violence": 3.0,
            "violent": 2.6,
            "stalking": 3.2,
            "mugging": 3.2,
            "vandalism": 2.6,
            "extortion": 3.0,
            "trespassing": 2.6,
            "weapon": 2.8,
            "weapons": 2.8,
            "knife": 2.4,
            "gun": 2.6,
            "fight": 1.8,
            "fighting": 1.8,
            "threat": 2.2,
            "threatening": 2.2,
            "police": 2.2,
            "patrol": 2.2,
            "patrolling": 2.2,
            "cctv": 2.5,
            "security": 1.8,
            "accident": 2.4,
            "accidents": 2.4,
            "collision": 2.2,
            "overspeeding": 2.6,
            "speeding": 2.0,
            "fire": 2.4,
            "arson": 3.0,
            "hazard": 1.4,
            "emergency": 1.6,
            "rescue": 2.0,
        },
    ),
}


def get_supported_categories() -> tuple[str, ...]:
    """Return the exact tuple of supported grievance categories."""
    return CATEGORIES


def get_classifier_metadata() -> dict[str, Any]:
    """Return transparent metadata about the active classifier baseline."""
    return {
        "method": CLASSIFIER_METHOD,
        "is_trained_model": False,
        "reason": (
            "No sufficient labeled training dataset is currently available in "
            "ai-service/datasets/sample_complaints.csv; using an interpretable "
            "rule-based baseline instead of pretending a trained model exists."
        ),
        "confidence_type": CONFIDENCE_TYPE,
        "supported_categories": list(CATEGORIES),
        "thresholds": {
            "min_score": MIN_SCORE_THRESHOLD,
            "min_margin": MIN_SCORE_MARGIN,
            "min_margin_ratio": MIN_MARGIN_RATIO,
        },
    }


def validate_category_rules(rules: Mapping[str, CategoryRule]) -> None:
    """Validate that a rule mapping matches the exact six supported categories.

    Raises:
        TypeError: If ``rules`` is not a mapping or contains non-``CategoryRule`` values.
        ValueError: If category names differ from :data:`CATEGORIES`, or any term
            is blank or has a non-positive/non-finite weight.
    """
    if not isinstance(rules, Mapping):
        raise TypeError("rules must be a mapping of category name to CategoryRule.")

    expected = set(CATEGORIES)
    actual = set(rules.keys())
    if actual != expected:
        missing = sorted(expected - actual)
        extra = sorted(actual - expected)
        raise ValueError(
            f"rules must contain exactly the supported categories. "
            f"Missing: {missing}; Extra: {extra}."
        )

    for category_name, rule in rules.items():
        if not isinstance(rule, CategoryRule):
            raise TypeError(
                f"Rule for category '{category_name}' must be a CategoryRule instance."
            )
        if rule.category != category_name:
            raise ValueError(
                f"Rule key '{category_name}' does not match rule.category '{rule.category}'."
            )
        for group_name, entries in (("phrases", rule.phrases), ("keywords", rule.keywords)):
            for term, weight in entries.items():
                if not isinstance(term, str) or not term.strip():
                    raise ValueError(
                        f"Category '{category_name}' has an empty term in {group_name}."
                    )
                if (
                    isinstance(weight, bool)
                    or not isinstance(weight, (int, float))
                    or not math.isfinite(weight)
                    or weight <= 0
                ):
                    raise ValueError(
                        f"Term '{term}' in category '{category_name}' ({group_name}) "
                        f"must have a finite positive weight, got {weight!r}."
                    )


def normalize_text(text: str) -> str:
    """Lowercase and normalize punctuation/whitespace for rule matching.

    Raises:
        TypeError: If ``text`` is not a ``str``.
    """
    if not isinstance(text, str):
        raise TypeError(f"Complaint text must be a str, got {type(text).__name__}.")

    cleaned = _APOSTROPHES_RE.sub("", text.lower())
    cleaned = _SEPARATORS_RE.sub(" ", cleaned)
    cleaned = _NON_ALNUM_RE.sub(" ", cleaned)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def tokenize_text(normalized_text: str) -> list[str]:
    """Extract lowercase alphanumeric word tokens from normalized text.

    Raises:
        TypeError: If ``normalized_text`` is not a ``str``.
    """
    if not isinstance(normalized_text, str):
        raise TypeError(
            f"normalized_text must be a str, got {type(normalized_text).__name__}."
        )
    return _TOKEN_RE.findall(normalized_text)


def _spans_overlap(start: int, end: int, occupied: list[tuple[int, int]]) -> bool:
    """Return True if ``[start, end)`` overlaps any span in ``occupied``."""
    return any(start < used_end and end > used_start for used_start, used_end in occupied)


def _compile_phrase_pattern(phrase: str) -> re.Pattern[str]:
    """Compile a word-boundary regex for a normalized phrase."""
    escaped_parts = [re.escape(part) for part in phrase.split()]
    return re.compile(r"\b" + r"\s+".join(escaped_parts) + r"\b")


def match_category_evidence(
    normalized_text: str,
    tokens: list[str],
    rule: CategoryRule,
) -> MatchedEvidence:
    """Match a single category's phrases and keywords without double-counting spans.

    Longer phrases are checked first. Once a phrase matches a span of
    ``normalized_text``, single keywords occurring solely inside that span are
    not scored a second time for the same category.
    """
    occupied_spans: list[tuple[int, int]] = []
    matched_phrases: list[str] = []
    matched_keywords: list[str] = []
    score = 0.0

    # Match multi-word phrases longest-first for specificity and determinism.
    ordered_phrases = sorted(
        rule.phrases.items(),
        key=lambda item: (-len(item[0].split()), -len(item[0]), item[0]),
    )
    for phrase, weight in ordered_phrases:
        norm_phrase = normalize_text(phrase)
        if not norm_phrase:
            continue
        pattern = _compile_phrase_pattern(norm_phrase)
        match = pattern.search(normalized_text)
        if match and not _spans_overlap(match.start(), match.end(), occupied_spans):
            occupied_spans.append((match.start(), match.end()))
            matched_phrases.append(norm_phrase)
            score += float(weight)

    # Match single keywords only on spans not already consumed by a phrase match.
    token_set = set(tokens)
    for keyword in sorted(rule.keywords.keys()):
        norm_keyword = normalize_text(keyword)
        if not norm_keyword or norm_keyword not in token_set:
            continue
        pattern = re.compile(r"\b" + re.escape(norm_keyword) + r"\b")
        has_unconsumed_hit = any(
            not _spans_overlap(m.start(), m.end(), occupied_spans)
            for m in pattern.finditer(normalized_text)
        )
        if has_unconsumed_hit:
            matched_keywords.append(norm_keyword)
            score += float(rule.keywords[keyword])

    return MatchedEvidence(
        category=rule.category,
        score=round(score, 4),
        matched_phrases=tuple(matched_phrases),
        matched_keywords=tuple(matched_keywords),
    )


def score_all_categories(
    normalized_text: str,
    tokens: list[str],
    rules: Mapping[str, CategoryRule] = DEFAULT_CATEGORY_RULES,
) -> dict[str, MatchedEvidence]:
    """Score normalized complaint text against all six supported categories."""
    validate_category_rules(rules)
    return {
        category: match_category_evidence(normalized_text, tokens, rules[category])
        for category in CATEGORIES
    }


def estimate_confidence(
    top_score: float,
    total_score: float,
    second_score: float,
) -> float:
    """Compute a documented heuristic confidence estimate in ``[0.0, 0.95]``.

    Formula:
        - ``strength = 1 - exp(-top_score / 3.0)`` (grows with evidence weight)
        - ``dominance = top_score / total_score`` (share of total evidence)
        - ``margin = (top_score - second_score) / top_score`` (lead over runner-up)
        - ``estimate = strength * (0.65 * dominance + 0.35 * (0.5 + 0.5 * margin))``
        - Capped at ``0.95`` because a rule-based baseline is never 100% certain.

    This is NOT a calibrated probability from a trained ML model.
    """
    if top_score <= 0 or total_score <= 0:
        return 0.0

    dominance = max(0.0, min(1.0, top_score / total_score))
    margin = max(0.0, min(1.0, (top_score - max(0.0, second_score)) / top_score))
    strength = 1.0 - math.exp(-top_score / _STRENGTH_SCALE)
    raw = strength * (0.65 * dominance + 0.35 * (0.5 + 0.5 * margin))
    return round(min(_MAX_HEURISTIC_CONFIDENCE, max(0.0, raw)), 4)


def _format_terms(evidence: MatchedEvidence) -> str:
    """Format matched terms of a category into a readable string."""
    return ", ".join(f"'{term}'" for term in evidence.all_matched_terms)


def build_explanation(
    *,
    status: str,
    ranked_evidence: list[MatchedEvidence],
    confidence: float,
    min_score: float,
    min_margin: float,
    min_margin_ratio: float,
    candidate_categories: list[str],
) -> str:
    """Build a clear, transparent explanation for a classification result."""
    disclaimer = (
        f"Method: {CLASSIFIER_METHOD} (confidence {confidence:.2f} is a heuristic "
        "estimate, not a trained ML probability)."
    )

    if status == "empty_input":
        return (
            "No category assigned because the complaint text is empty or contains "
            f"no usable words after preprocessing. {disclaimer}"
        )

    top = ranked_evidence[0]
    if status == "insufficient_evidence":
        if top.score <= 0:
            return (
                "No category assigned because no civic grievance phrases or keywords "
                f"from the six supported categories were matched. {disclaimer}"
            )
        return (
            f"No category assigned because the strongest match was '{top.category}' "
            f"(score {top.score:.2f} from {_format_terms(top)}), which is below the "
            f"minimum evidence threshold ({min_score:.2f}). {disclaimer}"
        )

    if status == "ambiguous":
        second = ranked_evidence[1]
        competing = ", ".join(f"'{name}'" for name in candidate_categories)
        score_gap = top.score - second.score
        gap_ratio = score_gap / top.score if top.score > 0 else 0.0
        return (
            f"No single category forced because evidence is too close between "
            f"{competing}: '{top.category}' scored {top.score:.2f} "
            f"({_format_terms(top)}) vs. '{second.category}' at {second.score:.2f} "
            f"({_format_terms(second)}); gap {score_gap:.2f} ({gap_ratio:.0%}) is below "
            f"required margin ({min_margin:.2f} and {min_margin_ratio:.0%}). "
            f"{disclaimer}"
        )

    # status == "classified"
    details = (
        f"Classified as '{top.category}' based on matched terms "
        f"({_format_terms(top)}) with evidence score {top.score:.2f}."
    )
    other_matches = [ev for ev in ranked_evidence[1:] if ev.score > 0]
    if other_matches:
        runner_up = other_matches[0]
        details += (
            f" Runner-up '{runner_up.category}' scored {runner_up.score:.2f} "
            f"({_format_terms(runner_up)})."
        )
    return f"{details} {disclaimer}"


def _validate_thresholds(
    min_score: float,
    min_margin: float,
    min_margin_ratio: float,
) -> None:
    """Validate decision threshold arguments."""
    for name, value in (
        ("min_score", min_score),
        ("min_margin", min_margin),
        ("min_margin_ratio", min_margin_ratio),
    ):
        if (
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
        ):
            raise ValueError(f"{name} must be a finite number, got {value!r}.")

    if min_score <= 0:
        raise ValueError(f"min_score must be positive, got {min_score!r}.")
    if min_margin < 0:
        raise ValueError(f"min_margin must be non-negative, got {min_margin!r}.")
    if not (0.0 <= min_margin_ratio <= 1.0):
        raise ValueError(
            f"min_margin_ratio must be between 0.0 and 1.0, got {min_margin_ratio!r}."
        )


def classify_complaint(
    text: str,
    *,
    rules: Mapping[str, CategoryRule] = DEFAULT_CATEGORY_RULES,
    min_score: float = MIN_SCORE_THRESHOLD,
    min_margin: float = MIN_SCORE_MARGIN,
    min_margin_ratio: float = MIN_MARGIN_RATIO,
) -> ClassificationResult:
    """Classify a citizen complaint into one of the six JanMitra categories.

    Returns ``predicted_category=None`` rather than forcing a guess when text
    is empty, lacks sufficient evidence, or is too ambiguous between competing
    categories.

    Args:
        text: Raw citizen complaint text.
        rules: Category rule mapping covering exactly :data:`CATEGORIES`.
        min_score: Minimum evidence score required to assign a category.
        min_margin: Minimum absolute score lead over the second-best category.
        min_margin_ratio: Minimum relative score lead ``(top - second) / top``.

    Raises:
        TypeError: If ``text`` is not a ``str`` or ``rules`` has invalid types.
        ValueError: If thresholds or category rules are invalid.
    """
    _validate_thresholds(min_score, min_margin, min_margin_ratio)
    validate_category_rules(rules)
    normalized = normalize_text(text)
    tokens = tokenize_text(normalized)

    empty_scores = {category: 0.0 for category in CATEGORIES}
    if not normalized or not tokens:
        explanation = build_explanation(
            status="empty_input",
            ranked_evidence=[],
            confidence=0.0,
            min_score=min_score,
            min_margin=min_margin,
            min_margin_ratio=min_margin_ratio,
            candidate_categories=[],
        )
        return ClassificationResult(
            predicted_category=None,
            confidence=0.0,
            confidence_type=CONFIDENCE_TYPE,
            explanation=explanation,
            status="empty_input",
            method=CLASSIFIER_METHOD,
            matched_terms={},
            category_scores=empty_scores,
            candidate_categories=[],
        )

    evidence_by_category = score_all_categories(normalized, tokens, rules)
    ranked_evidence = sorted(
        evidence_by_category.values(),
        key=lambda ev: (-ev.score, ev.category),
    )

    category_scores = {
        category: evidence_by_category[category].score for category in CATEGORIES
    }
    matched_terms = {
        category: list(evidence_by_category[category].all_matched_terms)
        for category in CATEGORIES
        if evidence_by_category[category].all_matched_terms
    }

    top = ranked_evidence[0]
    second = ranked_evidence[1]
    total_score = sum(ev.score for ev in ranked_evidence)
    confidence = estimate_confidence(top.score, total_score, second.score)

    if top.score < min_score:
        explanation = build_explanation(
            status="insufficient_evidence",
            ranked_evidence=ranked_evidence,
            confidence=confidence,
            min_score=min_score,
            min_margin=min_margin,
            min_margin_ratio=min_margin_ratio,
            candidate_categories=[],
        )
        return ClassificationResult(
            predicted_category=None,
            confidence=confidence,
            confidence_type=CONFIDENCE_TYPE,
            explanation=explanation,
            status="insufficient_evidence",
            method=CLASSIFIER_METHOD,
            matched_terms=matched_terms,
            category_scores=category_scores,
            candidate_categories=[],
        )

    score_gap = top.score - second.score
    gap_ratio = score_gap / top.score
    if second.score > 0 and (score_gap < min_margin or gap_ratio < min_margin_ratio):
        competing = [
            ev.category
            for ev in ranked_evidence
            if ev.score > 0
            and (
                (top.score - ev.score) < min_margin
                or ((top.score - ev.score) / top.score) < min_margin_ratio
            )
        ]
        explanation = build_explanation(
            status="ambiguous",
            ranked_evidence=ranked_evidence,
            confidence=confidence,
            min_score=min_score,
            min_margin=min_margin,
            min_margin_ratio=min_margin_ratio,
            candidate_categories=competing,
        )
        return ClassificationResult(
            predicted_category=None,
            confidence=confidence,
            confidence_type=CONFIDENCE_TYPE,
            explanation=explanation,
            status="ambiguous",
            method=CLASSIFIER_METHOD,
            matched_terms=matched_terms,
            category_scores=category_scores,
            candidate_categories=competing,
        )

    explanation = build_explanation(
        status="classified",
        ranked_evidence=ranked_evidence,
        confidence=confidence,
        min_score=min_score,
        min_margin=min_margin,
        min_margin_ratio=min_margin_ratio,
        candidate_categories=[top.category],
    )
    return ClassificationResult(
        predicted_category=top.category,
        confidence=confidence,
        confidence_type=CONFIDENCE_TYPE,
        explanation=explanation,
        status="classified",
        method=CLASSIFIER_METHOD,
        matched_terms=matched_terms,
        category_scores=category_scores,
        candidate_categories=[top.category],
    )


def classify_complaints_batch(
    texts: Iterable[str],
    *,
    rules: Mapping[str, CategoryRule] = DEFAULT_CATEGORY_RULES,
    min_score: float = MIN_SCORE_THRESHOLD,
    min_margin: float = MIN_SCORE_MARGIN,
    min_margin_ratio: float = MIN_MARGIN_RATIO,
) -> list[ClassificationResult]:
    """Classify an iterable of complaint strings in order.

    Raises:
        TypeError: If ``texts`` is a bare string/bytes, is not iterable, or
            contains a non-string element.
        ValueError: If thresholds or rules are invalid.
    """
    if isinstance(texts, (str, bytes)):
        raise TypeError("texts must be an iterable of complaint strings, not a single str/bytes.")

    _validate_thresholds(min_score, min_margin, min_margin_ratio)
    validate_category_rules(rules)
    return [
        classify_complaint(
            item,
            rules=rules,
            min_score=min_score,
            min_margin=min_margin,
            min_margin_ratio=min_margin_ratio,
        )
        for item in texts
    ]
