# JanMitra — AI Service Integration Contract (Phase 6A)

> **Status:** Implemented in Node.js Backend (Phase 6B) — Pending Live Verification with Python `feature/ai-engine`  
> **Scope:** Node.js + Express Backend (`feature/backend`) ↔ Python FastAPI AI Service (`feature/ai-engine`)  
> **Note:** Items marked **[PROPOSED — Confirm with AI Teammate]** are configurable via `backend/.env` (`AI_SERVICE_URL`, `AI_SERVICE_CLASSIFY_PATH`, `AI_SERVICE_TIMEOUT_MS`, `AI_SERVICE_API_KEY`).

---

## 1. Existing Backend Context (Verified)

- **Environment Variable:** `AI_SERVICE_URL=http://localhost:8000` is already defined in `backend/.env.example`.
- **Database Schema (`public.complaints` in `backend/database/schema.sql`):**
  - Input fields available on submission: `id` (UUID), `title` (`TEXT`), `description` (`TEXT`), `language` (`TEXT`, default `'en'`).
  - AI output columns already present on `complaints`:
    - `category` (`TEXT`)
    - `priority` (`TEXT`, `CHECK (priority IN ('low', 'medium', 'high', 'critical'))`, default `'medium'`)
    - `department_id` (`UUID REFERENCES departments(id)`)
    - `ai_confidence` (`NUMERIC(5,4)` — supports `0.0000` to `1.0000`)
    - `ai_explanation` (`TEXT`)
- **Seeded Departments (`public.departments`):**
  - `Sanitation`
  - `Water Supply`
  - `Electricity`
  - `Roads and Infrastructure`
  - `Public Health`
  - `Public Safety`
- **Status & Assignment Business Rules:**
  - `submitted` → `classified` is a permitted transition in `ALLOWED_STATUS_TRANSITIONS` (`backend/src/utils/complaint.validators.js`), and status transitions are recorded in `status_history`.
  - Officer assignment is strictly admin-controlled (`POST /api/complaints/:id/assign`); AI routing **never** auto-assigns an officer.

---

## 2. Communication Details **[PROPOSED — Confirm with AI Teammate]**

| Property | Proposed Value | Notes |
|---|---|---|
| **Base URL** | `process.env.AI_SERVICE_URL` (`http://localhost:8000`) | Already in `backend/.env.example` |
| **Endpoint Path** | `POST /api/v1/classify` *(or `POST /classify`)* | **[Confirm exact path]** |
| **HTTP Method** | `POST` | Synchronous JSON request/response |
| **Required Headers** | `Content-Type: application/json`<br>`Accept: application/json`<br>`X-Internal-API-Key: <shared-secret>` *(optional)* | **[Confirm if auth header is used]** |
| **Request Timeout** | `5000 ms` (5 seconds) via `AbortController` | Prevents blocking `POST /api/complaints` |
| **Success Status** | `200 OK` | Returns classification JSON |
| **Error Statuses** | `400` / `422` (validation), `500` / `503` (model/service error) | Handled gracefully without losing complaint |

---

## 3. AI Request Contract

Node.js sends **only** the complaint content needed for classification. **No PII** (`citizen_id`, `full_name`, `phone`, `email`, `latitude`, `longitude`) is sent to the AI service.

### Request Schema
| Field | Type | Required | Source in Backend |
|---|---|---|---|
| `complaint_id` | `string` (UUID) | Yes | `complaint.id` |
| `title` | `string` (5–200 chars) | Yes | `complaint.title` |
| `description` | `string` (10–5000 chars) | Yes | `complaint.description` |
| `language` | `string` (e.g., `"en"`, `"hi"`) | No (default `"en"`) | `complaint.language` |

### Example Request JSON
```json
{
  "complaint_id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
  "title": "Broken streetlight near Ward 4",
  "description": "Three streetlights along Main Market Road have been out for 4 days.",
  "language": "en"
}
```

---

## 4. AI Response Contract **[PROPOSED — Confirm with AI Teammate]**

### Response Schema
| Field | Type | Allowed Values / Constraints | Target Column in `complaints` |
|---|---|---|---|
| `category` | `string` | e.g., `"Sanitation"`, `"Water Supply"`, `"Electricity"`, `"Roads and Infrastructure"`, `"Public Health"`, `"Public Safety"`, or `"Other"` | `complaints.category` |
| `priority` | `string` | Must match DB `CHECK`: `"low"`, `"medium"`, `"high"`, `"critical"` (lowercase) | `complaints.priority` |
| `recommended_department` | `string` (nullable) | Exact department name matching `public.departments.name` (or `null` if uncertain) | Mapped to `complaints.department_id` |
| `confidence` | `number` | Float in `[0, 1]` (rounded to 4 decimals for `NUMERIC(5,4)`) | `complaints.ai_confidence` |
| `explanation` | `string` | Human-readable reasoning (non-empty, max ~2000 chars) | `complaints.ai_explanation` |

### Example Success Response (`200 OK`)
```json
{
  "category": "Electricity",
  "priority": "high",
  "recommended_department": "Electricity",
  "confidence": 0.9142,
  "explanation": "Mentions broken streetlights and prolonged outage on a public road."
}
```

### Example Error Response (`422` / `500` / `503`)
```json
{
  "detail": "Classification model is currently unavailable"
}
```

---

## 5. Field Mapping (AI Response → Supabase `complaints`)

| AI Response Field | Backend Validation | Database Column | Fallback on Invalid/Missing |
|---|---|---|---|
| `category` | Non-empty trimmed string | `category` | `null` |
| `priority` | Lowercase in `['low','medium','high','critical']` | `priority` | Keep `'medium'` (DB default) |
| `recommended_department` | Case-insensitive lookup in `public.departments`; fallback to `recommendDepartmentForCategory(category)` | `department_id` | `null` (admin routes manually) |
| `confidence` | Finite number in `[0, 1]`, rounded to 4 decimal places | `ai_confidence` | `null` |
| `explanation` | Trimmed string | `ai_explanation` | `null` |

---

## 6. Backend Processing Workflow

```text
Citizen ──POST /api/complaints──▶ Node.js Express
                                      │
                                      ▼
                        1. Validate input & save complaint
                           (citizen_id = req.user.id, status = 'submitted')
                           + insert initial status_history ('submitted')
                           + notifyCitizen (existing notification module)
                                      │
                                      ▼
                        2. Call Python FastAPI AI service (5s timeout)
                           ├── Success (200) & valid response:
                           │     • Map recommended_department -> department_id
                           │     • Update category, priority, department_id,
                           │       ai_confidence, ai_explanation
                           │     • (Optional, per business rule agreement)
                           │       Transition status 'submitted' -> 'classified'
                           │       & record status_history
                           │     • Never auto-assign an officer
                           │
                           └── Failure / Timeout / Invalid JSON:
                                 • Log error safely on server (no secrets)
                                 • Original complaint remains safely saved
                                   with status = 'submitted'
                                      │
                                      ▼
                        3. Return 201 Created to Citizen
```

> **Important Business Rule Note:** In Phase 1, `POST /api/complaints` returns `201 Created` with `status: "submitted"` and `notifyComplaintSubmitted` notifies the citizen. Whether AI enrichment transitions `status` from `'submitted'` to `'classified'` (recording a `status_history` row and optional notification) or leaves `status` as `'submitted'` until admin review should be confirmed before Phase 6B implementation.

---

## 7. Error Handling & Resilience

- **AI Service Down / Timeout / 5xx:** Catch network/abort/HTTP errors, log `{ status, message }` server-side, and still return the saved complaint (`201 Created`) so citizen submissions are never lost.
- **Malformed AI Response:** Validate `priority` against `['low', 'medium', 'high', 'critical']` and `confidence` within `[0, 1]`. Reject/ignore invalid fields rather than letting a PostgreSQL `CHECK` constraint fail.
- **Unknown Department:** If `recommended_department` does not match any row in `public.departments` (and `recommendDepartmentForCategory(category)` finds no match), leave `department_id = null` for admin routing via `PATCH /api/complaints/:id/department`.

---

## 8. Security Considerations

1. **No PII to AI Service:** Do not send `citizen_id`, `full_name`, `email`, `phone`, or GPS coordinates unless explicitly required later.
2. **Backend-Only Credentials:** `SUPABASE_SERVICE_ROLE_KEY` and any `AI_SERVICE_API_KEY` remain strictly in `backend/.env`.
3. **Strict Response Validation:** Treat AI output as untrusted external input—validate types, enums, and numeric bounds before writing to PostgreSQL.
4. **No Auto-Assignment:** AI recommendations never bypass admin-controlled officer assignment (`POST /api/complaints/:id/assign`).

---

## 9. Questions for Your AI Teammate to Confirm

1. **Exact Endpoint Path:** Is the FastAPI classification endpoint `POST /classify`, `POST /api/v1/classify`, or something else?
2. **Authentication:** Does FastAPI expect an internal API key header (e.g., `X-Internal-API-Key` or `Authorization: Bearer ...`) in local/production environments?
3. **Request Field Names:** Does FastAPI expect `complaint_id`, `title`, `description`, `language`—or different key names (e.g., `text` instead of `title` + `description`)?
4. **Response Field Names & Values:**
   - Are `category`, `priority`, `recommended_department`, `confidence`, and `explanation` the exact JSON keys?
   - Does `priority` strictly return lowercase `'low' | 'medium' | 'high' | 'critical'`?
   - Do `category` / `recommended_department` values match the 6 seeded department names (`Sanitation`, `Water Supply`, `Electricity`, `Roads and Infrastructure`, `Public Health`, `Public Safety`)?
   - Is `confidence` normalized to `[0, 1]` (not `0–100`)?
5. **Latency & Timeout:** What is the expected p95 response time (is a `5000 ms` timeout sufficient, or does cold-start model loading take longer)?
6. **Supported Languages:** Which ISO language codes (e.g., `en`, `hi`) does the model support, and how should unsupported languages be handled?
7. **Error Format:** What JSON shape does FastAPI return on `422`/`500` errors?
