# JanMitra AI Service

FastAPI microservice for transparent, rule-based citizen grievance analysis in **JanMitra**.

## Overview

The AI service orchestrates six independent, explainable Python modules inside `app/services/`:

1. **`language_processor.py`** — Unicode script detection for English (`en`), Telugu (`te`), and Hindi/Devanagari (`hi`), plus safe English normalization. **Script detection is not translation**; Telugu, Hindi, and mixed-script texts are preserved verbatim and flagged with `requires_translation: true` until a translation provider is configured.
2. **`classifier.py`** — Weighted rule-based baseline classifying complaints into exactly six categories: `Sanitation`, `Water Supply`, `Electricity`, `Roads and Infrastructure`, `Public Health`, and `Public Safety`. Returns `None` rather than forcing weak or ambiguous matches. Confidence is an explicit **heuristic estimate**, not a calibrated ML probability.
3. **`priority_engine.py`** — Transparent rule-based priority engine (`Low`, `Medium`, `High`, `Critical`) with negation filtering, historical/resolved incident filtering, scoped critical-facility escalation, and strict life-danger precedence. Never invents statistical confidence scores.
4. **`department_router.py`** — Deterministic mapping from predicted categories to government departments and relevant alternatives. Does not reclassify text or invent departments for missing/unknown/ambiguous categories.
5. **`duplicate_detector.py`** — Lightweight pure-Python stdlib unigram + bigram **TF-IDF cosine similarity** detector (no pretrained models or downloads). Flags duplicate *candidates* for human review only; never merges or deletes records.
6. **`explanation_engine.py`** — Deterministic template-based aggregator combining actual outputs, scores, matched indicators, and metadata from the modules above. Does **not** use a generative AI/LLM model.

> **Current ML Status:** `datasets/sample_complaints.csv` is currently empty (0 labeled rows), so all modules use honest, transparent rule-based or lexical baselines. No trained ML model or LLM is claimed.

---

## Prerequisites

- **Python** 3.10+ (tested locally with Python 3.15; compatible with Python 3.13)
- **pip**
- Windows PowerShell (commands below target PowerShell)

---

## Setup & Installation (Windows PowerShell)

```powershell
cd ai-service
Copy-Item .env.example .env

# Create and activate virtual environment
python -m venv .venv
.venv\Scripts\Activate.ps1

# Install dependencies
pip install -r requirements.txt
```

### Environment Variables (`.env`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8000` | Local Uvicorn port |
| `ENVIRONMENT` | `development` | Enables local dev CORS defaults when `development`, `dev`, or `local` |
| `BACKEND_URL` | `http://localhost:5000` | Allowed origin in development mode |
| `FRONTEND_URL` | `http://localhost:5173` | Allowed origin in development mode |
| `ALLOWED_ORIGINS` | *(empty)* | Optional comma-separated origins (required outside development; `*` is ignored) |

> Never commit `.env` or `.venv/`. Both are excluded by the root `.gitignore`.

---

## Running the Service

```powershell
cd ai-service
uvicorn app.main:app --reload --port 8000
```

- **Base URL:** `http://127.0.0.1:8000`
- **Swagger UI:** `http://127.0.0.1:8000/docs`
- **ReDoc:** `http://127.0.0.1:8000/redoc`
- **OpenAPI Schema:** `http://127.0.0.1:8000/openapi.json`

---

## API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Basic service metadata |
| `GET` | `/health` | Health status, version, environment, UTC timestamp |
| `POST` | `/api/ai/analyze` | Full complaint analysis pipeline |

---

## Request & Response Examples

### 1. `GET /health`

**Response (`200 OK`):**
```json
{
  "status": "ok",
  "service": "janmitra-ai-service",
  "version": "0.1.0",
  "environment": "development",
  "timestamp": "2026-12-22T10:09:22.332697+00:00"
}
```

### 2. `POST /api/ai/analyze` — Classified Complaint with Duplicate Match

**Request Body:**
```json
{
  "description": "Garbage accumulating near the bus stop",
  "context": {
    "duration_days": 2
  },
  "existing_complaints": [
    {
      "id": "C-101",
      "description": "Garbage accumulated near the bus stop"
    },
    {
      "id": "C-102",
      "description": "Frequent power outages in Sector 4"
    }
  ],
  "duplicate_threshold": 0.55
}
```

**Response (`200 OK`):**
```json
{
  "category": "Sanitation",
  "category_status": "classified",
  "candidate_categories": [
    "Sanitation"
  ],
  "priority": "Medium",
  "priority_status": "assessed",
  "base_priority": "Medium",
  "priority_escalations": [],
  "recommended_department": "Sanitation and Solid Waste Management Department",
  "department_status": "routed",
  "alternative_departments": [
    "Public Health Department"
  ],
  "confidence": 0.457,
  "confidence_type": "heuristic_estimate",
  "duplicate": {
    "evaluated": true,
    "status": "duplicate_found",
    "is_duplicate": true,
    "highest_similarity": 1.0,
    "threshold": 0.55,
    "compared_count": 2,
    "skipped_empty_count": 0,
    "similar_complaints": [
      {
        "id": "C-101",
        "similarity": 1.0,
        "shared_terms": [
          "accumulat",
          "bus",
          "garbage",
          "stop"
        ]
      }
    ],
    "method": "tfidf_cosine_similarity_stdlib",
    "explanation": "Found 1 potential duplicate candidate(s) out of 2 compared complaint(s). Closest match is 'C-101' with lexical similarity 1.0000 (>= 0.55; shared terms: 'accumulat', 'bus', 'garbage', 'stop'). Method: tfidf_cosine_similarity_stdlib (lexical TF-IDF cosine similarity, not deep semantic understanding; threshold=0.55). Results are candidates for human review only and are never auto-merged or deleted."
  },
  "language": {
    "detected_language": "English",
    "language_code": "en",
    "confidence": 1.0,
    "confidence_type": "heuristic_script_ratio",
    "original_text": "Garbage accumulating near the bus stop",
    "processed_text": "Garbage accumulating near the bus stop",
    "status": "processed",
    "method": "unicode_script_heuristic",
    "requires_translation": false,
    "translation_applied": false,
    "translator_name": null,
    "script_breakdown": {
      "telugu": 0,
      "devanagari": 0,
      "latin": 33,
      "other": 0
    },
    "explanation": "Detected Latin script (heuristic for English; romanized text cannot be separated by script alone). Returned normalized text for downstream modules. Method: unicode_script_heuristic (confidence 1.00 is a heuristic script ratio, not an ML probability; script detection is not translation)."
  },
  "explanation": {
    "category_explanation": "The complaint was classified as 'Sanitation' (score 3.50) based on actual matched terms: 'garbage accumulating'. Confidence score is 0.46 (heuristic estimate based on rule matches, NOT a calibrated ML probability). Source method: 'rule_based_baseline'.",
    "priority_explanation": "Priority was assessed as 'Medium' (base priority 'Medium'). Applied rule: 'direct_medium_indicator'. Matched indicators — essential_service_disruption: 'garbage accumulating'; complaint_duration: 'context:duration_days=2'. Priority assignment does not use a calibrated ML probability or confidence score. Source method: 'rule_based_baseline'.",
    "department_explanation": "Recommended department for category 'Sanitation': 'Sanitation and Solid Waste Management Department'. Reason: Routed category 'Sanitation' to 'Sanitation and Solid Waste Management Department'. Category 'Sanitation' covers solid waste collection, garbage dumping, drains, sewage, and public cleanliness. Method: rule_based_mapping. Related alternative department(s): 'Public Health Department'.",
    "duplicate_explanation": "Potential duplicate candidate(s) flagged at threshold 0.55: 'C-101' (similarity 1.0000). These are lexical similarity matches for human review only and are not automatically merged or deleted. Source method: 'tfidf_cosine_similarity_stdlib'.",
    "evidence": {
      "classification": {
        "status": "classified",
        "predicted_category": "Sanitation",
        "confidence": 0.457,
        "confidence_type": "heuristic_estimate",
        "method": "rule_based_baseline",
        "matched_terms": {
          "Sanitation": ["garbage accumulating"],
          "Roads and Infrastructure": ["bus stop"]
        },
        "category_scores": {
          "Sanitation": 3.5,
          "Water Supply": 0.0,
          "Electricity": 0.0,
          "Roads and Infrastructure": 2.0,
          "Public Health": 0.0,
          "Public Safety": 0.0
        },
        "candidate_categories": ["Sanitation"]
      },
      "priority": {
        "status": "assessed",
        "priority": "Medium",
        "base_priority": "Medium",
        "applied_rule": "direct_medium_indicator",
        "escalations": [],
        "matched_indicators": {
          "essential_service_disruption": ["garbage accumulating"],
          "complaint_duration": ["context:duration_days=2"]
        },
        "category_used": "Sanitation",
        "method": "rule_based_baseline"
      },
      "department": {
        "status": "routed",
        "recommended_department": "Sanitation and Solid Waste Management Department",
        "category": "Sanitation",
        "alternative_departments": ["Public Health Department"],
        "method": "rule_based_mapping"
      },
      "duplicate_check": {
        "status": "duplicate_found",
        "is_duplicate": true,
        "similar_complaints": [
          {
            "id": "C-101",
            "similarity": 1.0,
            "shared_terms": ["accumulat", "bus", "garbage", "stop"]
          }
        ],
        "highest_similarity": 1.0,
        "threshold": 0.55,
        "compared_count": 2,
        "skipped_empty_count": 0,
        "method": "tfidf_cosine_similarity_stdlib"
      }
    },
    "overall_summary": "Category: Sanitation (heuristic confidence 0.46, not a calibrated probability). Priority: Medium (rule-based, no probability score). Department: Sanitation and Solid Waste Management Department. Duplicates: 1 candidate(s) flagged for human review. Generated using deterministic templates from actual module outputs (no generative AI/LLM).",
    "method": "template_based_explanation_aggregator"
  },
  "methods": {
    "language_processor": "unicode_script_heuristic",
    "classifier": "rule_based_baseline",
    "priority_engine": "rule_based_baseline",
    "department_router": "rule_based_mapping",
    "duplicate_detector": "tfidf_cosine_similarity_stdlib",
    "explanation_engine": "template_based_explanation_aggregator"
  }
}
```

### 3. `POST /api/ai/analyze` — Ambiguous Complaint (Optional Fields Omitted)

**Request Body:**
```json
{
  "description": "No water supply and power outage since last night."
}
```

**Key Response Fields (`200 OK`):**
- `category`: `null` (`category_status`: `"ambiguous"`)
- `candidate_categories`: `["Electricity", "Water Supply"]`
- `recommended_department`: `null` (`department_status`: `"ambiguous_category"`)
- `alternative_departments`: `["Electricity and Power Supply Department", "Water Supply and Sewerage Board"]`
- `duplicate`: `{ "evaluated": false, "status": "not_requested", "is_duplicate": false, "similar_complaints": [], ... }`

---

## Error Handling

| HTTP Status | Trigger | Example |
|---|---|---|
| `422 Unprocessable Entity` | Pydantic validation failure | Empty/whitespace `description` (`"Complaint description cannot be empty or contain only whitespace."`), missing `description`, malformed JSON, negative `duration_days`, invalid `area_scope`, `duplicate_threshold` outside `(0.0, 1.0]`, blank or boolean `existing_complaints[].id` |
| `400 Bad Request` | Downstream `TypeError` / `ValueError` | Propagated cleanly via FastAPI `HTTPException` without exposing tracebacks |

> **Safe non-error outcomes (`200 OK`):** Ambiguous complaints (`category: null`), unclear complaints (`insufficient_evidence`), Telugu/Hindi/mixed-script complaints (`requires_translation: true`), and omitted/empty `existing_complaints` all return structured `200 OK` payloads rather than crashing or forcing labels.

---

## Optional Request Field Reference

- `description` *(required `string`)* — Trimmed automatically; cannot be empty or whitespace-only.
- `context` *(optional object)* — Supports:
  - `duration_days` (`number >= 0`)
  - `duration_hours` (`number >= 0`)
  - `affected_people` (`number >= 0`)
  - `area_scope` (`individual`, `household`, `single`, `localized`, `street`, `block`, `building`, `neighborhood`, `neighbourhood`, `colony`, `ward`, `city`, `widespread`, `critical_facility`)
  - `life_danger` / `immediate_danger` (`boolean`)
  - `essential_service_disrupted` (`boolean`)
  - `severity` (`"Low" | "Medium" | "High" | "Critical"`)
- `existing_complaints` *(optional array)* — Each item: `{ "id": string | number, "description": string | null }`. Returned duplicate IDs are always serialized as strings (`str(id)`).
- `duplicate_threshold` *(optional `number` in `(0.0, 1.0]`)* — Defaults to `0.55`.

---

## Running Tests

```powershell
cd ai-service
python -m pytest tests/ -v
```

Includes unit and integration tests for all six service modules and FastAPI endpoints (`test_analyze.py`, `test_classifier.py`, `test_priority_engine.py`, `test_department_router.py`, `test_duplicate_detector.py`, `test_language_processor.py`, `test_explanation_engine.py`).

---

## Integration Guide for Node.js Backend (`backend/`)

The Express backend (`backend/src/index.js`, ES modules) can call the AI service server-to-server using Node 18+ built-in `fetch`.

1. Add `AI_SERVICE_URL=http://127.0.0.1:8000` to `backend/.env`.
2. Call `POST ${AI_SERVICE_URL}/api/ai/analyze` with JSON:

```javascript
export async function analyzeComplaint({
  description,
  context = undefined,
  existingComplaints = undefined,
  duplicateThreshold = undefined,
}) {
  const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
  const body = { description };
  if (context) body.context = context;
  if (Array.isArray(existingComplaints)) body.existing_complaints = existingComplaints;
  if (typeof duplicateThreshold === 'number') body.duplicate_threshold = duplicateThreshold;

  const response = await fetch(`${aiServiceUrl}/api/ai/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => ({}));
    const err = new Error(`AI service error (${response.status})`);
    err.status = response.status;
    err.details = errorPayload;
    throw err;
  }

  return response.json();
}
```

### Integration Checklist for Backend Handling
- Check `category === null` (`category_status === "ambiguous"` or `"insufficient_evidence"`) and route to a **manual triage queue** instead of rejecting the complaint.
- Check `language.requires_translation === true` for Telugu/Hindi/mixed-script complaints and store `language.original_text` unchanged.
- Treat `duplicate.is_duplicate === true` as **human-review candidates** (`duplicate.similar_complaints[].id`, string IDs) — do **not** auto-merge or drop citizen complaints.
- Treat `confidence` as a **heuristic estimate** (`confidence_type: "heuristic_estimate"`), never as a calibrated probability.
- Do not call `POST /api/ai/analyze` without server-side timeout/error handling so backend complaint submission stays resilient if the AI service is down.
