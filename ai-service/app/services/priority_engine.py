"""Rule-based baseline priority prediction engine for JanMitra.

This module assigns citizen complaints to one of four priority levels:
    - Low
    - Medium
    - High
    - Critical

Why rule-based?
---------------
JanMitra does not yet have a labeled priority dataset suitable for training or
validating a supervised model. This module therefore uses an explicit,
deterministic rule-based baseline and **never invents statistical confidence
scores**.

Evaluated factor dimensions:
    1. ``immediate_life_danger``: Immediate threat to human life.
    2. ``public_safety_risk``: Public safety or accident hazards.
    3. ``infrastructure_damage``: Severity of physical/infrastructure damage.
    4. ``affected_population``: Estimated scale/scope of people affected.
    5. ``complaint_duration``: How long the issue has persisted.
    6. ``essential_service_disruption``: Disruption to essential civic services.

Precedence policy (highest wins):
    1. Empty/whitespace/punctuation-only input -> ``priority=None`` (``empty_input``).
    2. ``Critical`` indicators (immediate danger to life, catastrophic collapse,
       or ``context["life_danger"]``/``immediate_danger``) ALWAYS take
       precedence over lower-severity phrases and ordinary categories.
    3. ``High`` indicators (serious safety risk, major infrastructure damage,
       major essential-service disruption, or ``context["severity"] == "high"``).
    4. ``Medium`` indicators (moderate service disruption or damage, e.g.
       streetlight not working, garbage accumulating).
    5. ``Low`` indicators (minor/routine issues, e.g. minor road damage).
    6. Optional category baseline (only when text is non-empty, no direct
       indicator matched, and a recognized JanMitra category was supplied).
    7. Unclear input with no matched indicators and no recognized category ->
       ``priority=None`` (``insufficient_evidence``).

Bounded contextual escalation (applied after base priority):
    - Prolonged duration (``>= 3 days`` escalates ``Low -> Medium``;
      ``>= 7 days`` escalates ``Low -> Medium`` or ``Medium -> High``).
    - Large affected population/scope (e.g. ``>= 100`` people, ``entire colony``,
      ``market``) escalates ``Low -> Medium`` or ``Medium -> High``.
    - Critical facility (``hospital``, ``school``, ``clinic``) escalates a
      ``High`` essential-service disruption to ``Critical`` and a ``Medium``
      essential-service disruption to ``High``.
    - Routine duration/population signals alone never escalate a complaint to
      ``Critical``; ``Critical`` is reserved for immediate life danger,
      catastrophic collapse, or ``High`` essential-service disruption impacting
      a critical facility.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
import math
import re
from typing import Any

PRIORITY_ENGINE_METHOD = "rule_based_baseline"

PRIORITY_LEVELS: tuple[str, ...] = ("Low", "Medium", "High", "Critical")
_PRIORITY_RANK: dict[str, int] = {level: idx for idx, level in enumerate(PRIORITY_LEVELS)}

FACTOR_DIMENSIONS: tuple[str, ...] = (
    "immediate_life_danger",
    "public_safety_risk",
    "infrastructure_damage",
    "affected_population",
    "complaint_duration",
    "essential_service_disruption",
)

# Conservative fallback baselines used only when a valid category is supplied
# for a non-empty complaint that contains no explicit severity phrases.
CATEGORY_DEFAULT_PRIORITIES: dict[str, str] = {
    "Public Safety": "High",
    "Public Health": "Medium",
    "Electricity": "Medium",
    "Water Supply": "Medium",
    "Sanitation": "Medium",
    "Roads and Infrastructure": "Low",
}
_CATEGORY_LOOKUP: dict[str, str] = {
    name.lower(): name for name in CATEGORY_DEFAULT_PRIORITIES
}

_VALID_AREA_SCOPES: dict[str, str] = {
    "individual": "low",
    "household": "low",
    "single": "low",
    "localized": "medium",
    "street": "medium",
    "block": "medium",
    "building": "medium",
    "neighborhood": "high",
    "neighbourhood": "high",
    "colony": "high",
    "ward": "high",
    "city": "high",
    "widespread": "high",
    "critical_facility": "critical_facility",
}

_VALID_SEVERITIES: dict[str, str] = {level.lower(): level for level in PRIORITY_LEVELS}

_APOSTROPHES_RE = re.compile(r"[\u2018\u2019'`]")
_SEPARATORS_RE = re.compile(r"[-_/\\]+")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]")
_WHITESPACE_RE = re.compile(r"\s+")
_TOKEN_RE = re.compile(r"[a-z0-9]+")

# Meaningful essential-service disruptions that justify escalating complaints
# when they directly affect a critical facility (school, hospital, clinic).
# Routine sanitation backlog (e.g. "garbage accumulating" or "minor garbage")
# is intentionally excluded so mentioning a facility does not auto-escalate it.
_CRITICAL_FACILITY_ESCALATION_PHRASES: frozenset[str] = frozenset({
    "major water pipeline burst",
    "water pipeline burst",
    "main pipeline burst",
    "pipeline burst",
    "burst pipe",
    "broken water main",
    "water main break",
    "no drinking water",
    "no water supply",
    "no water",
    "water outage",
    "contaminated water",
    "complete blackout",
    "total power outage",
    "power outage",
    "power cut",
    "no electricity",
    "no ambulance",
    "ambulance delay",
    "no doctor",
    "sewage overflow",
    "sewer overflow",
    "drainage overflow",
})

# Clause/sentence helpers for negation and historical/resolved filtering.
_CLAUSE_SPLIT_RE = re.compile(
    r"[.,;!?\n]+|\b(?:but|however|although|though|whereas|yet|instead|currently|now|today)\b"
)
_INCIDENT_SEGMENT_SPLIT_RE = re.compile(
    r"[.;!?\n]+|,\s*(?:and\s+)?(?:now|today|currently|however|but\s+now|at\s+present)\b"
    r"|\b(?:however|whereas|meanwhile)\b"
)
_NEGATION_PREFIX_RE = re.compile(
    r"\b(?:no|not|never|none|neither|nor|without|absent|denied|"
    r"no\s+longer|no\s+sign\s+of|no\s+signs\s+of|no\s+evidence\s+of|"
    r"no\s+risk\s+of|free\s+of|false\s+alarm|ruled\s+out)\b"
)
_NEGATION_SUFFIX_RE = re.compile(
    r"\b(?:ruled\s+out|not\s+present|did\s+not\s+happen|never\s+happened|"
    r"was\s+false|false\s+alarm|not\s+found|not\s+detected)\b"
)
_RESOLUTION_TERM_RE = re.compile(
    r"\b(?:repaired|fixed|resolved|closed|cleared|extinguished|controlled|"
    r"rectified|restored|addressed|handled|contained|put\s+out|subsided|completed)\b"
)
_NEGATED_RESOLUTION_PREFIX_RE = re.compile(
    r"\b(?:not|never|still\s+not|yet\s+to\s+be|hasnt|havent|wasnt|werent|isnt|arent|cannot|cant|un)\s*$"
    r"|\b(?:not|never|hasnt|havent|wasnt|werent|isnt|arent)\s+(?:been|yet|fully|completely)\s*$"
)
_PAST_EVENT_RE = re.compile(
    r"\b(?:happened|occurred|took\s+place|reported|experienced)\b.{0,40}"
    r"\b(?:last\s+(?:week|month|year)|yesterday|earlier|\d+\s+(?:day|days|week|weeks|month|months|year|years)\s+ago)\b"
    r"|\b(?:previous|past|earlier|old)\s+(?:incident|issue|case|leak|fire|collapse|outage)\b"
    r"|\b(?:last\s+(?:week|month|year)|\d+\s+(?:day|days|week|weeks|month|months|year|years)\s+ago)\b.{0,30}"
    r"\b(?:repaired|fixed|resolved|closed|cleared|extinguished|contained|restored|rectified)\b"
)
_UNRESOLVED_CUE_RE = re.compile(
    r"\b(?:still|unresolved|unrepaired|unfixed|ongoing|persists|persisting|"
    r"continues|continuing|remains|remaining|again|not\s+yet|not\s+(?:been\s+)?(?:repaired|fixed|resolved|cleared|restored))\b"
)

_DURATION_NUMERIC_PATTERNS: tuple[tuple[re.Pattern[str], float, str], ...] = (
    (re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:month|months)\b"), 30.0, "month(s)"),
    (re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:week|weeks)\b"), 7.0, "week(s)"),
    (re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:day|days)\b"), 1.0, "day(s)"),
    (re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:hour|hours|hr|hrs)\b"), 1.0 / 24.0, "hour(s)"),
)

_DURATION_PHRASE_RULES: tuple[tuple[str, float], ...] = (
    ("over a month", 31.0),
    ("for a month", 30.0),
    ("since last month", 30.0),
    ("past month", 30.0),
    ("several weeks", 14.0),
    ("multiple weeks", 14.0),
    ("for weeks", 14.0),
    ("over a week", 8.0),
    ("for a week", 7.0),
    ("since last week", 7.0),
    ("past week", 7.0),
    ("several days", 4.0),
    ("multiple days", 4.0),
    ("few days", 3.0),
    ("since yesterday", 1.0),
    ("since last night", 0.5),
    ("since morning", 0.5),
)

_POPULATION_COUNT_RE = re.compile(
    r"\b(\d+)\s*(?:people|residents|families|households|houses|homes|citizens|students|patients|commuters)\b"
)

_CRITICAL_FACILITY_PHRASES: tuple[str, ...] = (
    "primary health center",
    "primary health centre",
    "government hospital",
    "nursing home",
    "old age home",
    "health center",
    "health centre",
    "children hospital",
    "maternity ward",
    "hospital",
    "hospitals",
    "clinic",
    "clinics",
    "school",
    "schools",
)

_HIGH_SCOPE_PHRASES: tuple[str, ...] = (
    "entire neighborhood",
    "entire neighbourhood",
    "whole neighborhood",
    "whole neighbourhood",
    "entire locality",
    "whole locality",
    "entire colony",
    "whole colony",
    "entire area",
    "whole area",
    "entire ward",
    "whole ward",
    "hundreds of",
    "thousands of",
    "all residents",
    "many residents",
    "large crowd",
    "railway station",
    "bus station",
    "market area",
    "highway",
)

_MEDIUM_SCOPE_PHRASES: tuple[str, ...] = (
    "multiple buildings",
    "apartment block",
    "several families",
    "multiple houses",
    "entire building",
    "entire street",
    "whole street",
)

_LOW_SCOPE_PHRASES: tuple[str, ...] = (
    "single house",
    "one house",
    "one apartment",
    "my balcony",
    "single flat",
)


@dataclass(frozen=True)
class PriorityRule:
    """Single phrase rule mapped to a priority level and factor dimension."""

    phrase: str
    priority: str
    dimension: str
    reason: str


@dataclass(frozen=True)
class PriorityResult:
    """Structured output returned by :func:`predict_priority`.

    Attributes:
        priority: ``"Low"``, ``"Medium"``, ``"High"``, ``"Critical"``, or
            ``None`` when the input is empty or lacks sufficient indicators.
        explanation: Human-readable explanation of the rule decision and any
            precedence override or contextual escalation.
        matched_indicators: Mapping of factor dimension names to the matched
            phrases/context signals.
        method: Always ``"rule_based_baseline"`` for this implementation.
        status: ``"assessed"``, ``"empty_input"``, or
            ``"insufficient_evidence"``.
        base_priority: Initial priority before contextual escalation.
        escalations: Human-readable notes for each applied escalation.
        applied_rule: Identifier of the highest-precedence rule applied.
        category_used: Recognized optional category, if supplied.
    """

    priority: str | None
    explanation: str
    matched_indicators: dict[str, list[str]]
    method: str
    status: str
    base_priority: str | None
    escalations: list[str]
    applied_rule: str
    category_used: str | None

    def to_dict(self) -> dict[str, Any]:
        """Serialize the priority assessment to a JSON-compatible dictionary."""
        return {
            "priority": self.priority,
            "explanation": self.explanation,
            "matched_indicators": {
                k: list(v) for k, v in self.matched_indicators.items()
            },
            "method": self.method,
            "status": self.status,
            "base_priority": self.base_priority,
            "escalations": list(self.escalations),
            "applied_rule": self.applied_rule,
            "category_used": self.category_used,
        }


DEFAULT_PRIORITY_RULES: tuple[PriorityRule, ...] = (
    # --- CRITICAL: immediate life danger & catastrophic infrastructure failure ---
    PriorityRule("exposed live electrical wire", "Critical", "immediate_life_danger", "Immediate electrocution hazard."),
    PriorityRule("exposed live wire", "Critical", "immediate_life_danger", "Immediate electrocution hazard."),
    PriorityRule("live electrical wire", "Critical", "immediate_life_danger", "Immediate electrocution hazard."),
    PriorityRule("live wire", "Critical", "immediate_life_danger", "Immediate electrocution hazard."),
    PriorityRule("downed power line", "Critical", "immediate_life_danger", "Immediate electrocution hazard."),
    PriorityRule("electrocution", "Critical", "immediate_life_danger", "Immediate danger to human life."),
    PriorityRule("electrocuted", "Critical", "immediate_life_danger", "Immediate danger to human life."),
    PriorityRule("electric shock", "Critical", "immediate_life_danger", "Immediate danger to human life."),
    PriorityRule("transformer blast", "Critical", "immediate_life_danger", "Immediate explosion/fire danger."),
    PriorityRule("transformer exploded", "Critical", "immediate_life_danger", "Immediate explosion/fire danger."),
    PriorityRule("transformer explosion", "Critical", "immediate_life_danger", "Immediate explosion/fire danger."),
    PriorityRule("major road collapse", "Critical", "infrastructure_damage", "Catastrophic road collapse endangering life."),
    PriorityRule("road collapse", "Critical", "infrastructure_damage", "Catastrophic road collapse endangering life."),
    PriorityRule("road collapsed", "Critical", "infrastructure_damage", "Catastrophic road collapse endangering life."),
    PriorityRule("bridge collapse", "Critical", "infrastructure_damage", "Catastrophic bridge failure endangering life."),
    PriorityRule("bridge collapsed", "Critical", "infrastructure_damage", "Catastrophic bridge failure endangering life."),
    PriorityRule("flyover collapse", "Critical", "infrastructure_damage", "Catastrophic structural collapse."),
    PriorityRule("building collapse", "Critical", "immediate_life_danger", "Catastrophic building collapse endangering life."),
    PriorityRule("building collapsed", "Critical", "immediate_life_danger", "Catastrophic building collapse endangering life."),
    PriorityRule("wall collapse", "Critical", "immediate_life_danger", "Immediate danger of crushing injury."),
    PriorityRule("wall collapsed", "Critical", "immediate_life_danger", "Immediate danger of crushing injury."),
    PriorityRule("gas leak", "Critical", "immediate_life_danger", "Immediate fire/explosion/asphyxiation hazard."),
    PriorityRule("gas leakage", "Critical", "immediate_life_danger", "Immediate fire/explosion/asphyxiation hazard."),
    PriorityRule("lpg leak", "Critical", "immediate_life_danger", "Immediate fire/explosion hazard."),
    PriorityRule("building fire", "Critical", "immediate_life_danger", "Immediate fire danger to human life."),
    PriorityRule("fire accident", "Critical", "immediate_life_danger", "Immediate fire danger to human life."),
    PriorityRule("electrical fire", "Critical", "immediate_life_danger", "Immediate fire and electrocution danger."),
    PriorityRule("chemical spill", "Critical", "immediate_life_danger", "Immediate toxic exposure hazard."),
    PriorityRule("toxic fumes", "Critical", "immediate_life_danger", "Immediate toxic inhalation hazard."),
    PriorityRule("toxic gas", "Critical", "immediate_life_danger", "Immediate toxic inhalation hazard."),
    PriorityRule("armed attack", "Critical", "immediate_life_danger", "Immediate threat of severe violence."),
    PriorityRule("violent assault", "Critical", "immediate_life_danger", "Immediate threat of severe injury."),
    PriorityRule("gun shot", "Critical", "immediate_life_danger", "Immediate threat to human life."),
    PriorityRule("gunshot", "Critical", "immediate_life_danger", "Immediate threat to human life."),
    PriorityRule("person trapped", "Critical", "immediate_life_danger", "Immediate rescue emergency."),
    PriorityRule("people trapped", "Critical", "immediate_life_danger", "Immediate rescue emergency."),
    PriorityRule("drowning", "Critical", "immediate_life_danger", "Immediate threat to human life."),
    PriorityRule("massive sinkhole", "Critical", "infrastructure_damage", "Catastrophic ground failure."),
    # --- HIGH: serious safety risk, major damage, major essential disruption ---
    PriorityRule("major water pipeline burst", "High", "essential_service_disruption", "Major disruption to essential water supply."),
    PriorityRule("water pipeline burst", "High", "essential_service_disruption", "Major disruption to essential water supply."),
    PriorityRule("main pipeline burst", "High", "essential_service_disruption", "Major disruption to essential water supply."),
    PriorityRule("pipeline burst", "High", "essential_service_disruption", "Significant water infrastructure failure."),
    PriorityRule("burst pipe", "High", "essential_service_disruption", "Significant water pipe failure."),
    PriorityRule("broken water main", "High", "essential_service_disruption", "Major disruption to essential water supply."),
    PriorityRule("water main break", "High", "essential_service_disruption", "Major disruption to essential water supply."),
    PriorityRule("major road damage", "High", "infrastructure_damage", "Severe damage impairing safe transit."),
    PriorityRule("severe road damage", "High", "infrastructure_damage", "Severe damage impairing safe transit."),
    PriorityRule("road caved in", "High", "infrastructure_damage", "Serious structural road failure."),
    PriorityRule("major pothole", "High", "infrastructure_damage", "Large pothole posing serious accident risk."),
    PriorityRule("deep pothole", "High", "infrastructure_damage", "Deep pothole posing serious accident risk."),
    PriorityRule("dangerous pothole", "High", "infrastructure_damage", "Hazardous pothole posing accident risk."),
    PriorityRule("sinkhole", "High", "infrastructure_damage", "Serious road/ground subsidence risk."),
    PriorityRule("damaged bridge", "High", "infrastructure_damage", "Structural damage to bridge."),
    PriorityRule("broken bridge", "High", "infrastructure_damage", "Severe bridge damage."),
    PriorityRule("major waterlogging", "High", "infrastructure_damage", "Severe flooding disrupting movement and safety."),
    PriorityRule("severe waterlogging", "High", "infrastructure_damage", "Severe flooding disrupting movement and safety."),
    PriorityRule("flash flood", "High", "public_safety_risk", "Rapid flooding threatening safety."),
    PriorityRule("open manhole", "High", "public_safety_risk", "Serious fall hazard to pedestrians and motorists."),
    PriorityRule("uncovered manhole", "High", "public_safety_risk", "Serious fall hazard to pedestrians and motorists."),
    PriorityRule("missing manhole cover", "High", "public_safety_risk", "Serious fall hazard to pedestrians and motorists."),
    PriorityRule("exposed wire", "High", "public_safety_risk", "Electrical shock hazard."),
    PriorityRule("exposed wires", "High", "public_safety_risk", "Electrical shock hazard."),
    PriorityRule("hanging wire", "High", "public_safety_risk", "Electrical/entanglement hazard."),
    PriorityRule("hanging wires", "High", "public_safety_risk", "Electrical/entanglement hazard."),
    PriorityRule("sparking wire", "High", "public_safety_risk", "Electrical fire/shock hazard."),
    PriorityRule("sparking transformer", "High", "public_safety_risk", "Electrical fire/failure hazard."),
    PriorityRule("short circuit", "High", "public_safety_risk", "Electrical fire hazard."),
    PriorityRule("fallen electric pole", "High", "public_safety_risk", "Obstructing pole with electrical hazard."),
    PriorityRule("leaning electric pole", "High", "public_safety_risk", "Risk of pole collapse."),
    PriorityRule("traffic signal not working", "High", "public_safety_risk", "Heightened road collision risk."),
    PriorityRule("signal not working", "High", "public_safety_risk", "Heightened road collision risk."),
    PriorityRule("road accident", "High", "public_safety_risk", "Traffic safety incident."),
    PriorityRule("hit and run", "High", "public_safety_risk", "Serious public safety incident."),
    PriorityRule("chain snatching", "High", "public_safety_risk", "Active street crime risk."),
    PriorityRule("robbery", "High", "public_safety_risk", "Active crime threat."),
    PriorityRule("sexual harassment", "High", "public_safety_risk", "Serious personal safety threat."),
    PriorityRule("harassment", "High", "public_safety_risk", "Personal safety threat."),
    PriorityRule("assault", "High", "public_safety_risk", "Personal safety threat."),
    PriorityRule("dog attack", "High", "public_safety_risk", "Active physical injury hazard."),
    PriorityRule("stray dog attack", "High", "public_safety_risk", "Active physical injury hazard."),
    PriorityRule("dog bite", "High", "public_safety_risk", "Active injury and rabies risk."),
    PriorityRule("rash driving", "High", "public_safety_risk", "High accident risk."),
    PriorityRule("drunk driving", "High", "public_safety_risk", "High accident risk."),
    PriorityRule("unsafe area", "High", "public_safety_risk", "Reported safety risk."),
    PriorityRule("dengue outbreak", "High", "public_safety_risk", "Active disease outbreak."),
    PriorityRule("malaria outbreak", "High", "public_safety_risk", "Active disease outbreak."),
    PriorityRule("cholera outbreak", "High", "public_safety_risk", "Active disease outbreak."),
    PriorityRule("disease outbreak", "High", "public_safety_risk", "Active disease outbreak."),
    PriorityRule("food poisoning", "High", "public_safety_risk", "Acute public health hazard."),
    PriorityRule("contaminated water", "High", "essential_service_disruption", "Unsafe drinking water risk."),
    PriorityRule("biomedical waste", "High", "public_safety_risk", "Hazardous medical waste exposure."),
    PriorityRule("medical waste", "High", "public_safety_risk", "Hazardous medical waste exposure."),
    PriorityRule("no drinking water", "High", "essential_service_disruption", "Loss of essential drinking water."),
    PriorityRule("complete blackout", "High", "essential_service_disruption", "Widespread loss of essential electricity."),
    PriorityRule("total power outage", "High", "essential_service_disruption", "Widespread loss of essential electricity."),
    PriorityRule("no ambulance", "High", "essential_service_disruption", "Emergency medical service disruption."),
    PriorityRule("ambulance delay", "High", "essential_service_disruption", "Emergency medical service disruption."),
    PriorityRule("no doctor", "High", "essential_service_disruption", "Healthcare service disruption."),
    PriorityRule("sewage overflow", "High", "essential_service_disruption", "Major sanitation and health disruption."),
    PriorityRule("sewer overflow", "High", "essential_service_disruption", "Major sanitation and health disruption."),
    PriorityRule("drainage overflow", "High", "essential_service_disruption", "Major drainage disruption."),
    # --- MEDIUM: moderate service disruption, sanitation backlog, moderate damage ---
    PriorityRule("streetlight not working", "Medium", "essential_service_disruption", "Impaired street lighting affects visibility."),
    PriorityRule("street light not working", "Medium", "essential_service_disruption", "Impaired street lighting affects visibility."),
    PriorityRule("streetlights not working", "Medium", "essential_service_disruption", "Impaired street lighting affects visibility."),
    PriorityRule("street lights not working", "Medium", "essential_service_disruption", "Impaired street lighting affects visibility."),
    PriorityRule("broken streetlight", "Medium", "essential_service_disruption", "Impaired street lighting affects visibility."),
    PriorityRule("broken streetlights", "Medium", "essential_service_disruption", "Impaired street lighting affects visibility."),
    PriorityRule("garbage has accumulated", "Medium", "essential_service_disruption", "Sanitation service backlog."),
    PriorityRule("garbage accumulating", "Medium", "essential_service_disruption", "Sanitation service backlog."),
    PriorityRule("garbage accumulation", "Medium", "essential_service_disruption", "Sanitation service backlog."),
    PriorityRule("accumulated garbage", "Medium", "essential_service_disruption", "Sanitation service backlog."),
    PriorityRule("waste accumulating", "Medium", "essential_service_disruption", "Sanitation service backlog."),
    PriorityRule("waste accumulation", "Medium", "essential_service_disruption", "Sanitation service backlog."),
    PriorityRule("garbage not collected", "Medium", "essential_service_disruption", "Missed waste collection."),
    PriorityRule("uncollected garbage", "Medium", "essential_service_disruption", "Missed waste collection."),
    PriorityRule("uncollected waste", "Medium", "essential_service_disruption", "Missed waste collection."),
    PriorityRule("garbage pile", "Medium", "essential_service_disruption", "Sanitation backlog."),
    PriorityRule("garbage dump", "Medium", "essential_service_disruption", "Improper waste dumping."),
    PriorityRule("overflowing drain", "Medium", "essential_service_disruption", "Drainage service disruption."),
    PriorityRule("blocked drain", "Medium", "essential_service_disruption", "Blocked drainage requiring clearing."),
    PriorityRule("clogged drain", "Medium", "essential_service_disruption", "Blocked drainage requiring clearing."),
    PriorityRule("overflowing bin", "Medium", "essential_service_disruption", "Missed bin emptying."),
    PriorityRule("overflowing garbage", "Medium", "essential_service_disruption", "Sanitation service backlog."),
    PriorityRule("foul smell", "Medium", "essential_service_disruption", "Sanitation nuisance."),
    PriorityRule("no water supply", "Medium", "essential_service_disruption", "Interruption in water supply."),
    PriorityRule("no water", "Medium", "essential_service_disruption", "Interruption in water supply."),
    PriorityRule("water outage", "Medium", "essential_service_disruption", "Interruption in water supply."),
    PriorityRule("water shortage", "Medium", "essential_service_disruption", "Reduced water availability."),
    PriorityRule("water leak", "Medium", "essential_service_disruption", "Water loss requiring repair."),
    PriorityRule("water leakage", "Medium", "essential_service_disruption", "Water loss requiring repair."),
    PriorityRule("low water pressure", "Medium", "essential_service_disruption", "Degraded water service."),
    PriorityRule("dirty water", "Medium", "essential_service_disruption", "Degraded water quality."),
    PriorityRule("power outage", "Medium", "essential_service_disruption", "Interruption in electricity supply."),
    PriorityRule("power cut", "Medium", "essential_service_disruption", "Interruption in electricity supply."),
    PriorityRule("no electricity", "Medium", "essential_service_disruption", "Interruption in electricity supply."),
    PriorityRule("voltage fluctuation", "Medium", "essential_service_disruption", "Unstable electricity supply."),
    PriorityRule("voltage fluctuations", "Medium", "essential_service_disruption", "Unstable electricity supply."),
    PriorityRule("low voltage", "Medium", "essential_service_disruption", "Degraded electricity supply."),
    PriorityRule("transformer fault", "Medium", "essential_service_disruption", "Electrical equipment fault."),
    PriorityRule("mosquito breeding", "Medium", "public_safety_risk", "Vector breeding risk needing mitigation."),
    PriorityRule("stagnant water", "Medium", "public_safety_risk", "Standing water promoting mosquitoes."),
    PriorityRule("fogging not done", "Medium", "essential_service_disruption", "Missed vector control."),
    PriorityRule("broken footpath", "Medium", "infrastructure_damage", "Moderate pedestrian infrastructure damage."),
    PriorityRule("damaged footpath", "Medium", "infrastructure_damage", "Moderate pedestrian infrastructure damage."),
    PriorityRule("broken sidewalk", "Medium", "infrastructure_damage", "Moderate pedestrian infrastructure damage."),
    PriorityRule("damaged divider", "Medium", "infrastructure_damage", "Moderate road infrastructure damage."),
    PriorityRule("broken bus stop", "Medium", "infrastructure_damage", "Moderate public infrastructure damage."),
    PriorityRule("damaged bus stop", "Medium", "infrastructure_damage", "Moderate public infrastructure damage."),
    PriorityRule("damaged culvert", "Medium", "infrastructure_damage", "Moderate drainage infrastructure damage."),
    PriorityRule("damaged road", "Medium", "infrastructure_damage", "Moderate road surface damage."),
    PriorityRule("broken road", "Medium", "infrastructure_damage", "Moderate road surface damage."),
    PriorityRule("road damage", "Medium", "infrastructure_damage", "Moderate road surface damage."),
    PriorityRule("potholes", "Medium", "infrastructure_damage", "Road surface potholes needing repair."),
    PriorityRule("pothole", "Medium", "infrastructure_damage", "Road surface pothole needing repair."),
    PriorityRule("waterlogging", "Medium", "infrastructure_damage", "Moderate water accumulation on road."),
    PriorityRule("cctv not working", "Medium", "public_safety_risk", "Reduced surveillance coverage."),
    # --- LOW: minor damage, cosmetic defects, routine maintenance ---
    PriorityRule("minor road damage", "Low", "infrastructure_damage", "Minor road wear with low safety impact."),
    PriorityRule("minor damage", "Low", "infrastructure_damage", "Minor physical defect."),
    PriorityRule("minor pothole", "Low", "infrastructure_damage", "Small pothole with low risk."),
    PriorityRule("small pothole", "Low", "infrastructure_damage", "Small pothole with low risk."),
    PriorityRule("minor crack", "Low", "infrastructure_damage", "Minor surface crack."),
    PriorityRule("small crack", "Low", "infrastructure_damage", "Minor surface crack."),
    PriorityRule("slight damage", "Low", "infrastructure_damage", "Minor physical defect."),
    PriorityRule("minor leak", "Low", "essential_service_disruption", "Small leak with limited impact."),
    PriorityRule("minor garbage", "Low", "essential_service_disruption", "Small localized litter issue."),
    PriorityRule("surface wear", "Low", "infrastructure_damage", "Routine surface wear."),
    PriorityRule("faded road markings", "Low", "infrastructure_damage", "Cosmetic/routine road marking maintenance."),
    PriorityRule("faded paint", "Low", "infrastructure_damage", "Cosmetic maintenance issue."),
    PriorityRule("faded signage", "Low", "infrastructure_damage", "Routine signage maintenance."),
    PriorityRule("peeling paint", "Low", "infrastructure_damage", "Cosmetic maintenance issue."),
    PriorityRule("loose tile", "Low", "infrastructure_damage", "Minor footpath repair."),
    PriorityRule("park bench", "Low", "infrastructure_damage", "Non-essential park fixture issue."),
    PriorityRule("routine cleaning", "Low", "essential_service_disruption", "Routine maintenance request."),
    PriorityRule("regular sweeping", "Low", "essential_service_disruption", "Routine sanitation request."),
    PriorityRule("slow drainage", "Low", "essential_service_disruption", "Minor drainage slowdown."),
    PriorityRule("littering", "Low", "essential_service_disruption", "Localized litter nuisance."),
    PriorityRule("tree trimming", "Low", "infrastructure_damage", "Routine maintenance request."),
)


def normalize_text(text: str) -> str:
    """Normalize text for deterministic rule matching.

    Raises:
        TypeError: If ``text`` is not a ``str``.
    """
    if not isinstance(text, str):
        raise TypeError(f"Complaint description must be a str, got {type(text).__name__}.")

    cleaned = _APOSTROPHES_RE.sub("", text.lower())
    cleaned = _SEPARATORS_RE.sub(" ", cleaned)
    cleaned = _NON_ALNUM_RE.sub(" ", cleaned)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def _spans_overlap(start: int, end: int, occupied: list[tuple[int, int]]) -> bool:
    """Return True if ``[start, end)`` overlaps any span in ``occupied``."""
    return any(start < used_end and end > used_start for used_start, used_end in occupied)


def _compile_phrase_pattern(phrase: str) -> re.Pattern[str]:
    """Compile a word-boundary regex for a normalized phrase."""
    parts = [re.escape(part) for part in phrase.split()]
    return re.compile(r"\b" + r"\s+".join(parts) + r"\b")


def _validate_non_negative_number(name: str, value: Any) -> float:
    """Validate a finite non-negative numeric context field."""
    if (
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not math.isfinite(value)
        or value < 0
    ):
        raise ValueError(f"context['{name}'] must be a non-negative finite number, got {value!r}.")
    return float(value)


def _validate_context(context: Mapping[str, Any] | None) -> dict[str, Any]:
    """Validate optional structured context fields."""
    if context is None:
        return {}
    if not isinstance(context, Mapping):
        raise TypeError(f"context must be a mapping or None, got {type(context).__name__}.")

    validated: dict[str, Any] = {}
    if "duration_days" in context and context["duration_days"] is not None:
        validated["duration_days"] = _validate_non_negative_number(
            "duration_days", context["duration_days"]
        )
    if "duration_hours" in context and context["duration_hours"] is not None:
        validated["duration_hours"] = _validate_non_negative_number(
            "duration_hours", context["duration_hours"]
        )
    if "affected_people" in context and context["affected_people"] is not None:
        validated["affected_people"] = _validate_non_negative_number(
            "affected_people", context["affected_people"]
        )
    if "area_scope" in context and context["area_scope"] is not None:
        scope = context["area_scope"]
        if not isinstance(scope, str):
            raise TypeError(
                f"context['area_scope'] must be a str, got {type(scope).__name__}."
            )
        norm_scope = scope.strip().lower()
        if norm_scope not in _VALID_AREA_SCOPES:
            raise ValueError(
                f"Unsupported area_scope {scope!r}. Expected one of {sorted(_VALID_AREA_SCOPES)}."
            )
        validated["area_scope"] = norm_scope

    for bool_key in ("life_danger", "immediate_danger", "essential_service_disrupted"):
        if bool_key in context and context[bool_key] is not None:
            val = context[bool_key]
            if not isinstance(val, bool):
                raise TypeError(
                    f"context['{bool_key}'] must be a bool, got {type(val).__name__}."
                )
            validated[bool_key] = val

    if "severity" in context and context["severity"] is not None:
        sev = context["severity"]
        if not isinstance(sev, str):
            raise TypeError(f"context['severity'] must be a str, got {type(sev).__name__}.")
        norm_sev = sev.strip().lower()
        if norm_sev not in _VALID_SEVERITIES:
            raise ValueError(
                f"Unsupported severity {sev!r}. Expected one of {list(PRIORITY_LEVELS)}."
            )
        validated["severity"] = _VALID_SEVERITIES[norm_sev]

    return validated


def _normalize_category(category: str | None) -> str | None:
    """Validate and canonicalize an optional category string."""
    if category is None:
        return None
    if not isinstance(category, str):
        raise TypeError(f"category must be a str or None, got {type(category).__name__}.")
    return _CATEGORY_LOOKUP.get(category.strip().lower())


def _prepare_boundary_text(text: str) -> str:
    """Lowercase text while preserving clause punctuation for negation/history checks."""
    cleaned = _APOSTROPHES_RE.sub("", text.lower())
    cleaned = _SEPARATORS_RE.sub(" ", cleaned)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def _is_absence_based_phrase(phrase: str) -> bool:
    """Return True for phrases that inherently report a missing service (e.g. 'no water')."""
    norm = normalize_text(phrase)
    return norm.startswith("no ") or " not " in f" {norm} "


def _enclosing_span_text(text: str, start: int, end: int, split_re: re.Pattern[str]) -> tuple[str, int]:
    """Return the substring enclosing ``[start, end)`` bounded by ``split_re`` and its start offset."""
    left = 0
    right = len(text)
    for sep in split_re.finditer(text):
        if sep.end() <= start:
            left = sep.end()
        elif sep.start() >= end:
            right = sep.start()
            break
    return text[left:right], left


def _is_negated_match(clause_text: str, match_start: int, match_end: int) -> bool:
    """Check whether a matched phrase is negated within its local clause."""
    prefix_words = _TOKEN_RE.findall(clause_text[:match_start])
    prefix_window = " ".join(prefix_words[-5:])
    if prefix_window and _NEGATION_PREFIX_RE.search(prefix_window):
        return True

    suffix_words = _TOKEN_RE.findall(clause_text[match_end:])
    suffix_window = " ".join(suffix_words[:4])
    if suffix_window and _NEGATION_SUFFIX_RE.search(suffix_window):
        return True

    return False


def _has_positive_resolution(segment_text: str) -> bool:
    """Return True if the segment reports a completed fix/resolution (not negated)."""
    for match in _RESOLUTION_TERM_RE.finditer(segment_text):
        before = segment_text[max(0, match.start() - 32):match.start()]
        if _NEGATED_RESOLUTION_PREFIX_RE.search(before):
            continue
        return True
    return False


def _is_historical_or_resolved_match(segment_text: str) -> bool:
    """Return True if the enclosing incident segment describes a resolved or past incident."""
    if _UNRESOLVED_CUE_RE.search(segment_text):
        return False
    if _has_positive_resolution(segment_text):
        return True
    if _PAST_EVENT_RE.search(segment_text):
        return True
    return False


def _mask_absence_phrases(boundary_text: str, rules: tuple[PriorityRule, ...]) -> str:
    """Replace absence-based complaint phrases with spaces for negation checks.

    Prevents words like ``"not"`` in ``"streetlight not working"`` or ``"no"``
    in ``"no water supply"`` from falsely negating a subsequent real hazard in
    the same clause (e.g. ``"streetlight not working near a major water
    pipeline burst"`` or ``"no water supply and gas leak"``).
    """
    chars = list(boundary_text)
    absence_rules = sorted(
        (r for r in rules if _is_absence_based_phrase(r.phrase)),
        key=lambda r: (-len(r.phrase.split()), -len(r.phrase), r.phrase),
    )
    for rule in absence_rules:
        norm_phrase = normalize_text(rule.phrase)
        if not norm_phrase:
            continue
        for hit in _compile_phrase_pattern(norm_phrase).finditer(boundary_text):
            for idx in range(hit.start(), hit.end()):
                chars[idx] = " "
    return "".join(chars)


def filter_active_priority_rules(
    description: str,
    rules: tuple[PriorityRule, ...] = DEFAULT_PRIORITY_RULES,
) -> tuple[list[PriorityRule], list[tuple[PriorityRule, str]]]:
    """Match rules and separate active indicators from negated or historical ones.

    Returns:
        ``(active_rules, suppressed_rules)`` where each suppressed entry is
        ``(rule, reason)`` with ``reason`` equal to ``"negated"`` or
        ``"historical/resolved"``.
    """
    boundary_text = _prepare_boundary_text(description)
    negation_text = _mask_absence_phrases(boundary_text, rules)
    ordered_rules = sorted(
        rules,
        key=lambda r: (
            -len(r.phrase.split()),
            -len(r.phrase),
            -_PRIORITY_RANK[r.priority],
            r.phrase,
        ),
    )
    occupied_spans: list[tuple[int, int]] = []
    active: list[PriorityRule] = []
    suppressed: list[tuple[PriorityRule, str]] = []

    for rule in ordered_rules:
        norm_phrase = normalize_text(rule.phrase)
        if not norm_phrase:
            continue
        pattern = _compile_phrase_pattern(norm_phrase)
        for hit in pattern.finditer(boundary_text):
            if _spans_overlap(hit.start(), hit.end(), occupied_spans):
                continue
            occupied_spans.append((hit.start(), hit.end()))

            if not _is_absence_based_phrase(rule.phrase):
                clause_text, clause_offset = _enclosing_span_text(
                    negation_text, hit.start(), hit.end(), _CLAUSE_SPLIT_RE
                )
                rel_start = hit.start() - clause_offset
                rel_end = hit.end() - clause_offset
                if _is_negated_match(clause_text, rel_start, rel_end):
                    suppressed.append((rule, "negated"))
                    break

                segment_text, _ = _enclosing_span_text(
                    boundary_text, hit.start(), hit.end(), _INCIDENT_SEGMENT_SPLIT_RE
                )
                if _is_historical_or_resolved_match(segment_text):
                    suppressed.append((rule, "historical/resolved"))
                    break

            active.append(rule)
            break

    return active, suppressed


def match_priority_rules(
    normalized_text: str,
    rules: tuple[PriorityRule, ...] = DEFAULT_PRIORITY_RULES,
) -> list[PriorityRule]:
    """Match priority rules longest-first without overlapping double-counts.

    Because longer, more specific phrases (such as ``"minor road damage"`` or
    ``"major road collapse"``) consume their text spans first, generic
    sub-phrases (such as ``"road damage"``) do not falsely override them.
    Separate non-overlapping clauses (such as ``"minor road damage and exposed
    live electrical wire"``) are both matched so precedence resolves safely to
    ``Critical``.
    """
    active, _ = filter_active_priority_rules(normalized_text, rules)
    return active


def extract_duration_days(
    normalized_text: str,
    context: Mapping[str, Any] | None = None,
) -> tuple[float | None, list[str]]:
    """Extract complaint duration in days from text and optional context."""
    ctx = context or {}
    candidates: list[float] = []
    signals: list[str] = []

    for pattern, multiplier, label in _DURATION_NUMERIC_PATTERNS:
        for match in pattern.finditer(normalized_text):
            value = float(match.group(1))
            candidates.append(value * multiplier)
            signals.append(f"{match.group(0)} ({value:g} {label})")

    for phrase, days in _DURATION_PHRASE_RULES:
        if _compile_phrase_pattern(phrase).search(normalized_text):
            candidates.append(days)
            signals.append(phrase)

    if "duration_days" in ctx:
        days = float(ctx["duration_days"])
        candidates.append(days)
        signals.append(f"context:duration_days={days:g}")
    if "duration_hours" in ctx:
        hours = float(ctx["duration_hours"])
        candidates.append(hours / 24.0)
        signals.append(f"context:duration_hours={hours:g}")

    if not candidates:
        return None, []
    return max(candidates), signals


def extract_affected_signals(
    normalized_text: str,
    context: Mapping[str, Any] | None = None,
) -> tuple[str | None, bool, list[str]]:
    """Extract affected-population scope and critical-facility presence."""
    ctx = context or {}
    scope_rank = {"low": 0, "medium": 1, "high": 2}
    best_scope: str | None = None
    has_critical_facility = False
    signals: list[str] = []

    def _upgrade_scope(candidate: str) -> None:
        nonlocal best_scope
        if best_scope is None or scope_rank[candidate] > scope_rank[best_scope]:
            best_scope = candidate

    for match in _POPULATION_COUNT_RE.finditer(normalized_text):
        count = int(match.group(1))
        signals.append(match.group(0))
        if count >= 100:
            _upgrade_scope("high")
        elif count >= 20:
            _upgrade_scope("medium")
        else:
            _upgrade_scope("low")

    for phrase in _CRITICAL_FACILITY_PHRASES:
        if _compile_phrase_pattern(phrase).search(normalized_text):
            has_critical_facility = True
            signals.append(f"critical_facility:{phrase}")
            # Do not unconditionally upgrade affected_scope to "high":
            # facility mentions alone should not escalate minor/routine issues.
            break

    for phrase in _HIGH_SCOPE_PHRASES:
        if _compile_phrase_pattern(phrase).search(normalized_text):
            _upgrade_scope("high")
            signals.append(phrase)

    for phrase in _MEDIUM_SCOPE_PHRASES:
        if _compile_phrase_pattern(phrase).search(normalized_text):
            _upgrade_scope("medium")
            signals.append(phrase)

    for phrase in _LOW_SCOPE_PHRASES:
        if _compile_phrase_pattern(phrase).search(normalized_text):
            _upgrade_scope("low")
            signals.append(phrase)

    if "affected_people" in ctx:
        count = float(ctx["affected_people"])
        signals.append(f"context:affected_people={count:g}")
        if count >= 100:
            _upgrade_scope("high")
        elif count >= 20:
            _upgrade_scope("medium")
        else:
            _upgrade_scope("low")

    if "area_scope" in ctx:
        mapped = _VALID_AREA_SCOPES[ctx["area_scope"]]
        signals.append(f"context:area_scope={ctx['area_scope']}")
        if mapped == "critical_facility":
            has_critical_facility = True
            _upgrade_scope("high")
        else:
            _upgrade_scope(mapped)

    return best_scope, has_critical_facility, signals


def _add_indicator(indicators: dict[str, list[str]], dimension: str, value: str) -> None:
    """Append a unique indicator value under the given factor dimension."""
    bucket = indicators.setdefault(dimension, [])
    if value not in bucket:
        bucket.append(value)


def _escalate_one_level(priority: str, *, allow_critical: bool = False) -> str:
    """Escalate a priority level by at most one step under explicit guardrails."""
    cap_rank = _PRIORITY_RANK["Critical"] if allow_critical else _PRIORITY_RANK["High"]
    current = _PRIORITY_RANK[priority]
    if current >= cap_rank:
        return priority
    return PRIORITY_LEVELS[current + 1]


def _build_explanation(
    *,
    status: str,
    priority: str | None,
    base_priority: str | None,
    matched_rules: list[PriorityRule],
    matched_indicators: dict[str, list[str]],
    escalations: list[str],
    applied_rule: str,
    category_used: str | None,
    suppressed_rules: list[tuple[PriorityRule, str]] | None = None,
) -> str:
    """Generate a transparent explanation without inventing confidence scores."""
    suffix = f"Method: {PRIORITY_ENGINE_METHOD} (no statistical confidence score)."
    suppressed_note = ""
    if suppressed_rules:
        formatted = ", ".join(
            f"{rule.phrase!r} ({reason})" for rule, reason in suppressed_rules
        )
        suppressed_note = f" Ignored non-active indicator(s): {formatted}."

    if status == "empty_input":
        return (
            "No priority assigned because the complaint description is empty or "
            f"contains no usable text. {suffix}"
        )

    if status == "insufficient_evidence" or priority is None:
        return (
            "No priority assigned because no active priority indicators were matched "
            f"and no recognized category baseline was provided.{suppressed_note} {suffix}"
        )

    parts: list[str] = [f"Assigned priority '{priority}'."]

    if applied_rule == "critical_life_danger_override":
        critical_terms = [r.phrase for r in matched_rules if r.priority == "Critical"]
        lower_terms = [r.phrase for r in matched_rules if r.priority != "Critical"]
        if critical_terms:
            parts.append(
                f"Critical safety/life-danger override triggered by "
                f"{', '.join(repr(t) for t in critical_terms)}."
            )
        else:
            parts.append("Critical safety/life-danger override triggered by structured context.")
        if lower_terms:
            parts.append(
                f"Higher-precedence critical indicator overrode lower-severity indicator(s): "
                f"{', '.join(repr(t) for t in lower_terms)}."
            )
    elif applied_rule == "category_baseline" and category_used:
        parts.append(
            f"No specific severity phrases were matched; applied conservative "
            f"default priority '{base_priority}' for category '{category_used}'."
        )
    else:
        primary_terms = [r.phrase for r in matched_rules if r.priority == base_priority]
        if primary_terms:
            parts.append(
                f"Base priority '{base_priority}' determined by "
                f"{', '.join(repr(t) for t in primary_terms)}."
            )
        elif base_priority is not None:
            parts.append(f"Base priority '{base_priority}' determined from structured context.")

        overridden = [
            r.phrase
            for r in matched_rules
            if base_priority is not None and _PRIORITY_RANK[r.priority] < _PRIORITY_RANK[base_priority]
        ]
        if overridden:
            parts.append(
                f"Lower-severity indicator(s) {', '.join(repr(t) for t in overridden)} "
                f"were superseded by precedence rules."
            )

    if escalations:
        parts.append("Escalation applied: " + "; ".join(escalations) + ".")

    if suppressed_note:
        parts.append(suppressed_note.strip())

    if matched_indicators:
        dims = ", ".join(matched_indicators.keys())
        parts.append(f"Factors considered: {dims}.")

    parts.append(suffix)
    return " ".join(parts)


def get_priority_levels() -> tuple[str, ...]:
    """Return the ordered tuple of supported priority levels."""
    return PRIORITY_LEVELS


def get_priority_engine_metadata() -> dict[str, Any]:
    """Return transparent metadata describing the priority engine baseline."""
    return {
        "method": PRIORITY_ENGINE_METHOD,
        "is_trained_model": False,
        "has_confidence_scores": False,
        "priority_levels": list(PRIORITY_LEVELS),
        "factors": list(FACTOR_DIMENSIONS),
        "category_defaults": dict(CATEGORY_DEFAULT_PRIORITIES),
    }


def predict_priority(
    description: str,
    category: str | None = None,
    context: Mapping[str, Any] | None = None,
) -> PriorityResult:
    """Predict grievance priority using explicit, transparent baseline rules.

    Args:
        description: Raw citizen complaint text.
        category: Optional JanMitra category name (matched case-insensitively).
        context: Optional structured metadata supporting:
            - ``duration_days`` (non-negative float)
            - ``duration_hours`` (non-negative float)
            - ``affected_people`` (non-negative float)
            - ``area_scope`` (e.g. ``"individual"``, ``"neighborhood"``,
              ``"colony"``, ``"ward"``, ``"critical_facility"``)
            - ``life_danger`` / ``immediate_danger`` (bool)
            - ``essential_service_disrupted`` (bool)
            - ``severity`` (``"Low"``, ``"Medium"``, ``"High"``, ``"Critical"``)

    Returns:
        :class:`PriorityResult` containing ``priority``, ``explanation``,
        ``matched_indicators``, ``method``, and structured audit fields.

    Raises:
        TypeError: If ``description``, ``category``, or ``context`` fields have
            invalid types.
        ValueError: If numeric or enumerated ``context`` fields are invalid.
    """
    normalized = normalize_text(description)
    canonical_category = _normalize_category(category)
    validated_ctx = _validate_context(context)

    if not normalized or not _TOKEN_RE.findall(normalized):
        explanation = _build_explanation(
            status="empty_input",
            priority=None,
            base_priority=None,
            matched_rules=[],
            matched_indicators={},
            escalations=[],
            applied_rule="empty_input",
            category_used=canonical_category,
        )
        return PriorityResult(
            priority=None,
            explanation=explanation,
            matched_indicators={},
            method=PRIORITY_ENGINE_METHOD,
            status="empty_input",
            base_priority=None,
            escalations=[],
            applied_rule="empty_input",
            category_used=canonical_category,
        )

    matched_rules, suppressed_rules = filter_active_priority_rules(description)
    matched_indicators: dict[str, list[str]] = {}
    for rule in matched_rules:
        _add_indicator(matched_indicators, rule.dimension, rule.phrase)

    duration_days, duration_signals = extract_duration_days(normalized, validated_ctx)
    for sig in duration_signals:
        _add_indicator(matched_indicators, "complaint_duration", sig)

    affected_scope, has_critical_facility, affected_signals = extract_affected_signals(
        normalized, validated_ctx
    )
    for sig in affected_signals:
        _add_indicator(matched_indicators, "affected_population", sig)

    if validated_ctx.get("essential_service_disrupted"):
        _add_indicator(
            matched_indicators,
            "essential_service_disruption",
            "context:essential_service_disrupted=True",
        )

    # Precedence 1: immediate life danger or Critical context flag always wins.
    context_life_danger = bool(
        validated_ctx.get("life_danger") or validated_ctx.get("immediate_danger")
    )
    if context_life_danger:
        _add_indicator(matched_indicators, "immediate_life_danger", "context:life_danger=True")

    context_severity: str | None = validated_ctx.get("severity")
    if context_severity is not None:
        _add_indicator(
            matched_indicators,
            "infrastructure_damage",
            f"context:severity={context_severity}",
        )

    highest_rule_priority: str | None = None
    if matched_rules:
        highest_rule_priority = max(
            (rule.priority for rule in matched_rules),
            key=lambda level: _PRIORITY_RANK[level],
        )

    base_priority: str | None = highest_rule_priority
    if context_severity is not None and (
        base_priority is None or _PRIORITY_RANK[context_severity] > _PRIORITY_RANK[base_priority]
    ):
        base_priority = context_severity

    if context_life_danger or base_priority == "Critical":
        explanation = _build_explanation(
            status="assessed",
            priority="Critical",
            base_priority="Critical",
            matched_rules=matched_rules,
            matched_indicators=matched_indicators,
            escalations=[],
            applied_rule="critical_life_danger_override",
            category_used=canonical_category,
            suppressed_rules=suppressed_rules,
        )
        return PriorityResult(
            priority="Critical",
            explanation=explanation,
            matched_indicators=matched_indicators,
            method=PRIORITY_ENGINE_METHOD,
            status="assessed",
            base_priority="Critical",
            escalations=[],
            applied_rule="critical_life_danger_override",
            category_used=canonical_category,
        )

    # If no explicit severity phrase matched, fall back safely.
    applied_rule: str
    if base_priority is None:
        if validated_ctx.get("essential_service_disrupted"):
            base_priority = "Medium"
            applied_rule = "direct_medium_indicator"
        elif canonical_category is not None:
            base_priority = CATEGORY_DEFAULT_PRIORITIES[canonical_category]
            applied_rule = "category_baseline"
        else:
            explanation = _build_explanation(
                status="insufficient_evidence",
                priority=None,
                base_priority=None,
                matched_rules=[],
                matched_indicators=matched_indicators,
                escalations=[],
                applied_rule="insufficient_evidence",
                category_used=canonical_category,
                suppressed_rules=suppressed_rules,
            )
            return PriorityResult(
                priority=None,
                explanation=explanation,
                matched_indicators=matched_indicators,
                method=PRIORITY_ENGINE_METHOD,
                status="insufficient_evidence",
                base_priority=None,
                escalations=[],
                applied_rule="insufficient_evidence",
                category_used=canonical_category,
            )
    else:
        applied_rule = f"direct_{base_priority.lower()}_indicator"

    # Bounded contextual escalation (non-Critical base priority).
    priority = base_priority
    escalations: list[str] = []
    meaningful_facility_terms = [
        rule.phrase
        for rule in matched_rules
        if rule.phrase in _CRITICAL_FACILITY_ESCALATION_PHRASES
    ]
    has_meaningful_facility_disruption = bool(
        meaningful_facility_terms or validated_ctx.get("essential_service_disrupted")
    )

    if duration_days is not None:
        if duration_days >= 7.0 and priority in ("Low", "Medium"):
            new_priority = _escalate_one_level(priority, allow_critical=False)
            if new_priority != priority:
                escalations.append(
                    f"duration >= 7 days ({duration_days:g}d) escalated {priority} -> {new_priority}"
                )
                priority = new_priority
        elif duration_days >= 3.0 and priority == "Low":
            escalations.append(
                f"duration >= 3 days ({duration_days:g}d) escalated Low -> Medium"
            )
            priority = "Medium"

    # At most one routine escalation from population/scope to avoid runaway jumps.
    if (
        affected_scope == "high"
        and priority in ("Low", "Medium")
        and _PRIORITY_RANK[priority] == _PRIORITY_RANK[base_priority]
    ):
        new_priority = _escalate_one_level(priority, allow_critical=False)
        if new_priority != priority:
            escalations.append(
                f"high affected population/scope escalated {priority} -> {new_priority}"
            )
            priority = new_priority

    # Critical-facility escalation only when there is a meaningful disruption to
    # an essential service at that facility (not for routine/minor complaints).
    if has_critical_facility and has_meaningful_facility_disruption:
        trigger_desc = (
            ", ".join(repr(t) for t in meaningful_facility_terms)
            if meaningful_facility_terms
            else "context:essential_service_disrupted=True"
        )
        if base_priority == "High" and priority != "Critical":
            escalations.append(
                f"major essential-service disruption ({trigger_desc}) at a critical "
                f"facility escalated {priority} -> Critical"
            )
            priority = "Critical"
        elif priority == "Medium":
            escalations.append(
                f"meaningful essential-service disruption ({trigger_desc}) at a critical "
                f"facility escalated Medium -> High"
            )
            priority = "High"

    explanation = _build_explanation(
        status="assessed",
        priority=priority,
        base_priority=base_priority,
        matched_rules=matched_rules,
        matched_indicators=matched_indicators,
        escalations=escalations,
        applied_rule=applied_rule,
        category_used=canonical_category,
        suppressed_rules=suppressed_rules,
    )
    return PriorityResult(
        priority=priority,
        explanation=explanation,
        matched_indicators=matched_indicators,
        method=PRIORITY_ENGINE_METHOD,
        status="assessed",
        base_priority=base_priority,
        escalations=escalations,
        applied_rule=applied_rule,
        category_used=canonical_category,
    )
