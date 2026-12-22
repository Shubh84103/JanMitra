# JanMitra Complaint Management API — Complete Testing Guide & Code Review

Base URL (local): `http://localhost:5000`

### Local Startup & Environment Setup
1. Copy `backend/.env.example` to `backend/.env` and fill in your values (never commit `backend/.env`):
   - `PORT` (default `5000`)
   - `FRONTEND_URL` (e.g., `http://localhost:5173`, supports comma-separated origins)
   - `AI_SERVICE_URL` (default `http://localhost:8000`)
   - `AI_SERVICE_CLASSIFY_PATH` (default `/api/v1/classify`)
   - `AI_SERVICE_TIMEOUT_MS` (default `5000`)
   - `AI_SERVICE_API_KEY` (optional internal shared secret)
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (backend-only secret)
   - `DATABASE_URL`
2. Run database scripts in Supabase SQL Editor in order:
   1. `backend/database/schema.sql`
   2. `backend/database/rls_profiles.sql`
   3. `backend/database/migrations/002_assignments_unique_complaint.sql`
   4. `backend/database/migrations/003_rls_policies_all_tables.sql`
3. Start backend: `cd backend && npm run dev` (or `npm.cmd run dev` on PowerShell). Run tests: `npm.cmd test`.

This guide documents the **actual implemented routes**, headers, request/response schemas, error payloads, role-permission test matrix, and current gaps/security notes in the JanMitra backend.

---

## 1. Implemented Endpoints

### Auth Endpoints (used to obtain tokens & provision test users)
| Method | URL | Auth | Roles |
|---|---|---|---|
| `POST` | `/api/auth/register` | None | Public (forces `citizen`) |
| `POST` | `/api/auth/login` | None | Public |
| `GET` | `/api/auth/me` | Bearer JWT | Any authenticated user |
| `POST` | `/api/auth/logout` | Bearer JWT | Any authenticated user |
| `POST` | `/api/auth/officers` | Bearer JWT | `admin` only |

### Complaint Management Endpoints
All `/api/complaints` routes require `authenticate` middleware (`Authorization: Bearer <access_token>`).

| Method | URL | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/api/complaints` | `citizen` | Submit a new complaint (`status` forced to `submitted`) |
| `GET` | `/api/complaints` | `citizen`, `officer`, `admin` | List complaints (scoped by role, paginated, filterable by `status`) |
| `GET` | `/api/complaints/:id` | `citizen` (owner), `officer` (assigned), `admin` | Get single complaint details |
| `POST` | `/api/complaints/:id/assign` | `admin` | Assign a complaint to an officer (`status` → `assigned`) |
| `POST` | `/api/complaints/:id/reanalyze` | `admin` | Retry AI classification on an existing complaint (`503` if AI down) |
| `PATCH` | `/api/complaints/:id/department` | `admin` | Route a complaint to a department (preserves `category` & `priority`) |
| `PATCH` | `/api/complaints/:id/status` | `officer` (assigned), `admin` | Update complaint status & record `status_history` |
| `GET` | `/api/complaints/:id/history` | `citizen` (owner), `officer` (assigned), `admin` | Get chronological `status_history` |

### Department Management Endpoints (Phase 3)
| Method | URL | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/api/departments` | `citizen`, `officer`, `admin` | List all departments |
| `GET` | `/api/departments/recommend?category=...` | `citizen`, `officer`, `admin` | Recommend a department for a category |
| `GET` | `/api/departments/:id` | `citizen`, `officer`, `admin` | Get single department details |
| `POST` | `/api/departments` | `admin` | Create a new department |
| `PATCH` | `/api/departments/:id` | `admin` | Update department name or description |
| `DELETE` | `/api/departments/:id` | `admin` | Delete department (blocked with `409` if referenced by complaints) |

### Notification Endpoints (Phase 4)
| Method | URL | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/api/notifications` | `citizen`, `officer`, `admin` | List own notifications (`page`, `limit`, `is_read`, newest first) |
| `GET` | `/api/notifications/unread-count` | `citizen`, `officer`, `admin` | Get unread notification count for authenticated user |
| `PATCH` | `/api/notifications/:id/read` | `citizen`, `officer`, `admin` | Mark own notification as read (`404` if missing or not owner) |
| `PATCH` | `/api/notifications/read-all` | `citizen`, `officer`, `admin` | Mark all own unread notifications as read |

### Analytics & Admin Dashboard Endpoints (Phase 5)
| Method | URL | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/api/analytics/overview` | `admin` | Total, per-status, and unresolved complaint counts |
| `GET` | `/api/analytics/status` | `admin` | Complaint counts and percentages by status |
| `GET` | `/api/analytics/categories` | `admin` | Complaint counts and percentages by category |
| `GET` | `/api/analytics/priorities` | `admin` | Complaint counts by priority (`low`, `medium`, `high`, `critical`) |
| `GET` | `/api/analytics/departments` | `admin` | Department-wise total, resolved, pending counts and resolution rate |
| `GET` | `/api/analytics/trends` | `admin` | Time-bucketed complaint counts (`period=daily\|weekly\|monthly`, `from`, `to`) |
| `GET` | `/api/analytics/resolution-time` | `admin` | Average resolution time in hours from `status_history` |

### Assignment & Officer Management Endpoints
| Method | URL | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/api/officers` | `admin` | List all officers (`role = 'officer'`) |
| `GET` | `/api/assignments` | `officer` (own), `admin` (all) | List assignments (paginated) |
| `GET` | `/api/assignments/:id` | `officer` (own), `admin` (any) | Get single assignment details |
| `PATCH` | `/api/assignments/:id/reassign` | `admin` | Reassign complaint to a different officer |

---

## 2. Required Headers

For JSON requests (`POST`, `PATCH`):
```http
Content-Type: application/json
```

For all `/api/complaints` endpoints (and protected `/api/auth` endpoints):
```http
Authorization: Bearer <supabase_access_token>
```
Obtain `<supabase_access_token>` from `data.session.access_token` in the `POST /api/auth/login` response.

---

## 3. End-to-End Testing Sequence

Follow this exact sequence in Postman or Thunder Client:

### Step 1: Register & Login as Citizen (`POST /api/auth/register` → `POST /api/auth/login`)
1. `POST http://localhost:5000/api/auth/register`
   ```json
   {
     "email": "citizen1@example.com",
     "password": "Password123!",
     "full_name": "Asha Verma",
     "phone": "+91 9876543210"
   }
   ```
   - **Expected (`201 Created`):** `data.user.role` is `"citizen"`.
2. `POST http://localhost:5000/api/auth/login`
   ```json
   {
     "email": "citizen1@example.com",
     "password": "Password123!"
   }
   ```
   - **Expected (`200 OK`):** Copy `data.session.access_token` as `CITIZEN_TOKEN`.

### Step 2: Submit Complaint (`POST /api/complaints`)
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{CITIZEN_TOKEN}}`
- **Request Body:**
  ```json
  {
    "title": "Broken streetlight near Ward 4",
    "description": "Three streetlights along Main Market Road have been out for 4 days.",
    "latitude": 28.6139,
    "longitude": 77.2090,
    "language": "en"
  }
  ```
- **Expected Success Response (`201 Created`):**
  ```json
  {
    "status": "ok",
    "message": "Complaint submitted successfully",
    "data": {
      "complaint": {
        "id": "<COMPLAINT_UUID>",
        "citizen_id": "<CITIZEN_UUID>",
        "department_id": null,
        "group_id": null,
        "title": "Broken streetlight near Ward 4",
        "description": "Three streetlights along Main Market Road have been out for 4 days.",
        "category": null,
        "priority": "medium",
        "status": "submitted",
        "language": "en",
        "latitude": 28.6139,
        "longitude": 77.209,
        "ai_confidence": null,
        "ai_explanation": null,
        "created_at": "2026-12-22T07:15:00.000Z",
        "updated_at": "2026-12-22T07:15:00.000Z"
      }
    }
  }
  ```
  Save `data.complaint.id` as `COMPLAINT_ID`.

### Step 3: View Complaints (`GET /api/complaints` and `GET /api/complaints/:id`)
1. `GET http://localhost:5000/api/complaints?page=1&limit=10&status=submitted`
   - **Headers:** `Authorization: Bearer {{CITIZEN_TOKEN}}`
   - **Expected (`200 OK`):**
     ```json
     {
       "status": "ok",
       "data": {
         "complaints": [
           {
             "id": "<COMPLAINT_UUID>",
             "citizen_id": "<CITIZEN_UUID>",
             "title": "Broken streetlight near Ward 4",
             "status": "submitted"
           }
         ],
         "pagination": {
           "page": 1,
           "limit": 10,
           "total": 1,
           "totalPages": 1
         }
       }
     }
     ```
2. `GET http://localhost:5000/api/complaints/{{COMPLAINT_ID}}`
   - **Headers:** `Authorization: Bearer {{CITIZEN_TOKEN}}`
   - **Expected (`200 OK`):** `{ "status": "ok", "data": { "complaint": { ... } } }`

### Step 4: Update Status (`PATCH /api/complaints/:id/status`)
> **Note:** Citizens cannot update status (`403`). Use an `ADMIN_TOKEN` or an assigned `OFFICER_TOKEN`.

- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{ADMIN_TOKEN}}`
- **Request Body:**
  ```json
  {
    "status": "in_progress",
    "remarks": "Electrical maintenance team dispatched to Ward 4"
  }
  ```
- **Expected Success Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "message": "Complaint status updated successfully",
    "data": {
      "complaint": {
        "id": "<COMPLAINT_UUID>",
        "status": "in_progress",
        "updated_at": "2026-12-22T07:20:00.000Z"
      },
      "history_entry": {
        "id": "<HISTORY_UUID>",
        "complaint_id": "<COMPLAINT_UUID>",
        "changed_by": "<ADMIN_OR_OFFICER_UUID>",
        "old_status": "submitted",
        "new_status": "in_progress",
        "remarks": "Electrical maintenance team dispatched to Ward 4",
        "created_at": "2026-12-22T07:20:00.000Z"
      }
    }
  }
  ```

### Step 5: View Status History (`GET /api/complaints/:id/history`)
- **Headers:** `Authorization: Bearer {{CITIZEN_TOKEN}}` (or assigned `OFFICER_TOKEN` / `ADMIN_TOKEN`)
- **Expected Success Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "data": {
      "complaint_id": "<COMPLAINT_UUID>",
      "history": [
        {
          "id": "<HISTORY_1_UUID>",
          "complaint_id": "<COMPLAINT_UUID>",
          "changed_by": "<CITIZEN_UUID>",
          "old_status": null,
          "new_status": "submitted",
          "remarks": "Complaint submitted",
          "created_at": "2026-12-22T07:15:00.000Z"
        },
        {
          "id": "<HISTORY_2_UUID>",
          "complaint_id": "<COMPLAINT_UUID>",
          "changed_by": "<ADMIN_OR_OFFICER_UUID>",
          "old_status": "submitted",
          "new_status": "in_progress",
          "remarks": "Electrical maintenance team dispatched to Ward 4",
          "created_at": "2026-12-22T07:20:00.000Z"
        }
      ]
    }
  }
  ```

---

## 4. Expected Error Responses

| Scenario | HTTP Status | `code` | Example Response |
|---|---|---|---|
| Missing/malformed `Authorization` header | `401` | `UNAUTHORIZED` | `{"status":"error","code":"UNAUTHORIZED","message":"Missing or malformed Authorization header. Expected: Bearer <token>"}` |
| Expired/invalid JWT | `401` | `INVALID_TOKEN` | `{"status":"error","code":"INVALID_TOKEN","message":"Invalid or expired access token"}` |
| Wrong role (e.g., officer calling `POST /api/complaints`) | `403` | `FORBIDDEN` | `{"status":"error","code":"FORBIDDEN","message":"Access denied. Required role: citizen"}` |
| Citizen viewing another citizen's complaint | `403` | `FORBIDDEN` | `{"status":"error","code":"FORBIDDEN","message":"You do not have permission to access this complaint"}` |
| Unassigned officer viewing/updating complaint | `403` | `FORBIDDEN` | `{"status":"error","code":"FORBIDDEN","message":"You are not assigned to this complaint"}` |
| Client passes `citizen_id` or `status` on create | `400` | `FORBIDDEN_FIELDS` | `{"status":"error","code":"FORBIDDEN_FIELDS","message":"citizen_id and status cannot be provided by the client"}` |
| Invalid input fields / query params | `400` | `VALIDATION_ERROR` | `{"status":"error","code":"VALIDATION_ERROR","message":"Validation failed","details":[...]}` |
| Invalid UUID in `:id` | `400` | `INVALID_ID` | `{"status":"error","code":"INVALID_ID","message":"Invalid complaint id: must be a valid UUID"}` |
| Disallowed status transition (e.g., `submitted` → `closed`) | `400` | `INVALID_STATUS_TRANSITION` | `{"status":"error","code":"INVALID_STATUS_TRANSITION","message":"Cannot transition complaint status from 'submitted' to 'closed'"}` |
| Complaint ID does not exist | `404` | `COMPLAINT_NOT_FOUND` | `{"status":"error","code":"COMPLAINT_NOT_FOUND","message":"Complaint not found"}` |

---

## 5. Testing Citizen, Officer, and Admin Permissions

1. **Citizen (`CITIZEN_TOKEN`)**:
   - `POST /api/complaints` → `201`
   - `GET /api/complaints` → `200` (only own complaints)
   - `GET /api/complaints/:ownId` & `/:ownId/history` → `200`
   - `GET /api/complaints/:otherCitizenId` → `403`
   - `PATCH /api/complaints/:ownId/status` → `403`
2. **Admin (`ADMIN_TOKEN`)**:
   - Promote a registered user in Supabase SQL Editor:
     ```sql
     UPDATE public.profiles SET role = 'admin' WHERE id = '<USER_UUID>';
     ```
   - Log in to get `ADMIN_TOKEN`.
   - `POST /api/complaints` → `403` (citizen-only)
   - `GET /api/complaints` → `200` (all complaints)
   - `GET /api/complaints/:anyId`, `PATCH /api/complaints/:anyId/status`, `GET /api/complaints/:anyId/history` → `200`
3. **Officer (`OFFICER_TOKEN`)**:
   - Create officer via `POST /api/auth/officers` using `ADMIN_TOKEN`, then log in as the officer to get `OFFICER_TOKEN`.
   - Assign a complaint to the officer in Supabase SQL Editor (since the assignment endpoint is not implemented yet):
     ```sql
     INSERT INTO public.assignments (complaint_id, officer_id, assigned_by)
     VALUES ('<COMPLAINT_UUID>', '<OFFICER_UUID>', '<ADMIN_UUID>');
     ```
   - `POST /api/complaints` → `403` (citizen-only)
   - `GET /api/complaints` → `200` (only assigned complaints)
   - `GET /api/complaints/:assignedId`, `PATCH /api/complaints/:assignedId/status`, `GET /api/complaints/:assignedId/history` → `200`
   - `GET /api/complaints/:unassignedId` & `PATCH /api/complaints/:unassignedId/status` → `403`

---

## 6. Assignment & Reassignment Endpoints (Phase 2)

### A. List Officers (`GET /api/officers`) — Admin Only
- **Headers:** `Authorization: Bearer {{ADMIN_TOKEN}}`
- **Success Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "data": {
      "officers": [
        {
          "id": "<OFFICER_UUID>",
          "full_name": "Ravi Kumar",
          "phone": "+91 9811122233",
          "role": "officer",
          "created_at": "2026-12-22T07:10:00.000Z"
        }
      ],
      "pagination": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
    }
  }
  ```

### B. Assign Complaint (`POST /api/complaints/:id/assign`) — Admin Only
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{ADMIN_TOKEN}}`
- **Request Body:**
  ```json
  {
    "officer_id": "<OFFICER_UUID>",
    "remarks": "Assigned to Ward 4 electrical officer"
  }
  ```
- **Success Response (`201 Created`):**
  ```json
  {
    "status": "ok",
    "message": "Complaint assigned successfully",
    "data": {
      "assignment": {
        "id": "<ASSIGNMENT_UUID>",
        "complaint_id": "<COMPLAINT_UUID>",
        "officer_id": "<OFFICER_UUID>",
        "assigned_by": "<ADMIN_UUID>",
        "assigned_at": "2026-12-22T08:00:00.000Z"
      },
      "complaint": {
        "id": "<COMPLAINT_UUID>",
        "status": "assigned"
      }
    }
  }
  ```
- **Error Responses:** `400 INVALID_OFFICER_ROLE`, `403 FORBIDDEN` (citizen/officer), `404 COMPLAINT_NOT_FOUND` / `OFFICER_NOT_FOUND`, `409 ASSIGNMENT_ALREADY_EXISTS`.

### C. List & View Assignments (`GET /api/assignments`, `GET /api/assignments/:id`)
- **Roles:** `officer` (own assignments only), `admin` (all assignments). Citizens receive `403 FORBIDDEN`.
- **Optional Admin Query Params on `GET /api/assignments`:** `page`, `limit`, `officer_id`, `complaint_id`.

### D. Reassign Complaint (`PATCH /api/assignments/:id/reassign`) — Admin Only
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{ADMIN_TOKEN}}`
- **Request Body:**
  ```json
  {
    "officer_id": "<NEW_OFFICER_UUID>",
    "remarks": "Reassigned due to shift change"
  }
  ```
- **Success Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "message": "Complaint reassigned successfully",
    "data": {
      "assignment": {
        "id": "<ASSIGNMENT_UUID>",
        "complaint_id": "<COMPLAINT_UUID>",
        "officer_id": "<NEW_OFFICER_UUID>",
        "assigned_by": "<ADMIN_UUID>",
        "assigned_at": "2026-12-22T08:05:00.000Z"
      }
    }
  }
  ```
- **Access Effect:** The previous officer immediately loses access to the complaint and assignment, and the new officer gains access.

---

## 7. Notification Endpoints (Phase 4)

All notification endpoints require `Authorization: Bearer <access_token>`. Ownership is derived strictly from `req.user.id`.

### A. List Own Notifications (`GET /api/notifications?page=1&limit=10&is_read=false`)
- **Success Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "data": {
      "notifications": [
        {
          "id": "<NOTIFICATION_UUID>",
          "user_id": "<USER_UUID>",
          "complaint_id": "<COMPLAINT_UUID>",
          "message": "Your complaint \"Broken streetlight near Ward 4\" has been submitted.",
          "is_read": false,
          "created_at": "2026-12-22T08:30:00.000Z"
        }
      ],
      "pagination": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
    }
  }
  ```

### B. Unread Notification Count (`GET /api/notifications/unread-count`)
- **Success Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "data": {
      "unread_count": 2
    }
  }
  ```

### C. Mark One Notification as Read (`PATCH /api/notifications/:id/read`)
- **Success Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "message": "Notification marked as read",
    "data": {
      "notification": {
        "id": "<NOTIFICATION_UUID>",
        "user_id": "<USER_UUID>",
        "complaint_id": "<COMPLAINT_UUID>",
        "message": "Your complaint \"Broken streetlight near Ward 4\" has been submitted.",
        "is_read": true,
        "created_at": "2026-12-22T08:30:00.000Z"
      }
    }
  }
  ```
- **Error Response (`404 Not Found` when missing or owned by another user):**
  ```json
  {
    "status": "error",
    "code": "NOTIFICATION_NOT_FOUND",
    "message": "Notification not found"
  }
  ```

### D. Mark All Notifications as Read (`PATCH /api/notifications/read-all`)
- **Success Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "message": "All unread notifications marked as read",
    "data": {
      "updated_count": 2
    }
  }
  ```

### E. Postman Testing Flow
1. Submit a complaint as **Citizen** → call `GET /api/notifications` and `GET /api/notifications/unread-count` with `CITIZEN_TOKEN` → verify submission notification.
2. Assign the complaint as **Admin** → call `GET /api/notifications` with `OFFICER_TOKEN` → verify officer assignment notification.
3. Reassign to **Officer 2** as **Admin** → verify Officer 2 receives assignment notification and Officer 1 receives reassignment notification.
4. Update status to `in_progress` and `resolved` → verify Citizen receives both notifications, then test `PATCH /api/notifications/:id/read` and `PATCH /api/notifications/read-all`.

---

## 8. Analytics & Admin Dashboard Endpoints (Phase 5)

All `/api/analytics/*` endpoints require `Authorization: Bearer <admin_access_token>`. Citizens and officers receive `403 FORBIDDEN`.

- **`GET /api/analytics/overview`**
  ```json
  {
    "status": "ok",
    "data": {
      "total_complaints": 12,
      "submitted": 3,
      "classified": 1,
      "assigned": 2,
      "in_progress": 2,
      "resolved": 3,
      "closed": 1,
      "rejected": 0,
      "unresolved": 8
    }
  }
  ```
- **`GET /api/analytics/status`** → `{ "status": "ok", "data": { "total_complaints": 12, "distribution": [{ "status": "submitted", "count": 3, "percentage": 25 }] } }`
- **`GET /api/analytics/categories`** → `{ "status": "ok", "data": { "total_complaints": 12, "categories": [{ "category": "unclassified", "count": 12, "percentage": 100 }] } }`
- **`GET /api/analytics/priorities`** → `{ "status": "ok", "data": { "total_complaints": 12, "low": 2, "medium": 6, "high": 3, "critical": 1 } }`
- **`GET /api/analytics/departments`** → `{ "status": "ok", "data": { "departments": [{ "department_id": "...", "department_name": "Sanitation", "total_complaints": 4, "resolved_complaints": 2, "pending_complaints": 2, "resolution_rate": 50 }] } }`
- **`GET /api/analytics/trends?period=daily&from=2026-12-01&to=2026-12-22`**
  - `period`: `daily` (max 366 days), `weekly` (max 730 days), `monthly` (max 1096 days).
  - Invalid `period`, invalid dates, `from > to`, or oversized ranges return `400 VALIDATION_ERROR` / `400 DATE_RANGE_TOO_LARGE`.
- **`GET /api/analytics/resolution-time`**
  ```json
  {
    "status": "ok",
    "data": {
      "average_resolution_hours": 3.5,
      "average_resolution_seconds": 12600,
      "total_resolved_complaints": 4,
      "unit": "hours",
      "calculation_basis": "first_resolved_transition"
    }
  }
  ```

---

## 9. AI Analysis & Retry Endpoint (Phase 6B)

- **Automatic on Submission (`POST /api/complaints`):**
  1. Saves the complaint (`status: "submitted"`), initial `status_history`, and citizen notification.
  2. Calls the Python AI service (`POST ${AI_SERVICE_URL}${AI_SERVICE_CLASSIFY_PATH}`).
  3. On valid response, updates `category`, `priority`, `department_id`, `ai_confidence`, `ai_explanation`, and transitions `status` to `"classified"` (recording `status_history`).
  4. If the AI service is unavailable, times out, or returns invalid data, the complaint remains safely saved with `status: "submitted"`.

- **Manual Admin Retry (`POST /api/complaints/:id/reanalyze`):**
  - **Roles:** `admin` only (`403 FORBIDDEN` for citizens and officers).
  - **Success (`200 OK`):** Returns `{ "status": "ok", "message": "Complaint reanalyzed successfully", "data": { "complaint": { ... } } }`.
  - **AI Down (`503 Service Unavailable`):** `{ "status": "error", "code": "AI_SERVICE_UNAVAILABLE", "message": "AI service is unavailable or returned an invalid classification response" }`.

---

## 10. Code Review Findings: Gaps, Schema Alignment & Security Notes

### Schema Alignment
- `complaints`, `assignments`, and `status_history` column names and status values in `complaint.service.js` and `complaint.validators.js` match `backend/database/schema.sql`.
- `updated_at` on `complaints` is explicitly updated in `updateComplaintStatus` (`new Date().toISOString()`).

### Missing Implementation (Expected Next Modules)
1. **No Assignment API yet**: There is no `POST /api/assignments` or `POST /api/complaints/:id/assign` endpoint yet, so officer assignment must be seeded in SQL to test officer permissions end-to-end.
2. **No Department / Notification / AI endpoints yet**: `departments`, `complaint_groups`, and `notifications` tables are not wired to routes yet (AI classification was explicitly excluded from this module).

### Security Notes
1. **RLS policies on non-profile tables**: `schema.sql` enables RLS on `complaints`, `assignments`, `status_history`, `departments`, `complaint_groups`, and `notifications`, but only `profiles` has RLS policies in `backend/database/rls_profiles.sql`. The Express backend works because it uses `SUPABASE_SERVICE_ROLE_KEY`, but direct client-side Supabase queries using the `anon` key will be denied until RLS policies are added for those tables.
2. **No rate limiting**: Express does not yet have rate-limiting middleware (e.g., on `/api/auth/login` or `POST /api/complaints`).
3. **Secret isolation**: `SUPABASE_SERVICE_ROLE_KEY` is never returned in any response or logged; error responses return sanitized messages only.

---

## AI Grievance Verification & Official Review APIs (`/api/grievances`)

Requires executing [009_grievance_verification.sql](../database/migrations/009_grievance_verification.sql) in Supabase SQL Editor.

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `POST` | `/api/grievances/analyze` | Optional | Proxies AI classification, duplicate screening, and risk assessment to Python AI service (`/api/ai/analyze`) |
| `POST` | `/api/grievances/:id/follow` | `citizen` (`Bearer` token) | Allows a citizen to follow/add a supplementary note to an existing grievance |
| `GET` | `/api/grievances/review-queue` | `officer` or `admin` | Lists AI verification assessments (`?risk=Low|Medium|High`, `?duplicates_only=true`, `?limit=50`) |
| `GET` | `/api/grievances/:id/verification` | `officer` or `admin` | Returns complaint, latest AI assessment, duplicate/related links, decisions, and audit history |
| `POST` | `/api/grievances/:id/decision` | `officer` or `admin` | Records official verification decision (`genuine`, `needs_info`, `confirmed_duplicate`, `suspicious`, `rejected`) in append-only audit logs without deleting complaints |
