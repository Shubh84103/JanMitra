# JanMitra Complaint Management API Documentation

Base URL (local): `http://localhost:5000`

All endpoints require `Authorization: Bearer <access_token>`. Authorization is enforced on the backend based on the authenticated user's role (`citizen`, `officer`, `admin`), complaint ownership, and officer assignments.

---

## Permitted Status Transitions

Allowed statuses: `submitted`, `classified`, `assigned`, `in_progress`, `resolved`, `closed`, `rejected`

| Current Status | Allowed Next Statuses |
|---|---|
| `submitted` | `classified`, `assigned`, `in_progress`, `rejected` |
| `classified` | `assigned`, `in_progress`, `rejected` |
| `assigned` | `in_progress`, `resolved`, `rejected` |
| `in_progress` | `resolved`, `rejected` |
| `resolved` | `closed`, `in_progress` |
| `closed` | *(terminal)* |
| `rejected` | *(terminal)* |

---

## Endpoints

### 1. Submit a Complaint (Citizen Only)

- **URL:** `POST /api/complaints`
- **Roles:** `citizen`
- **Notes:** `citizen_id` is taken from the authenticated user and `status` is always initialized to `"submitted"`. Sending `citizen_id` or `status` in the body returns `400 FORBIDDEN_FIELDS`.

**Request Body:**
```json
{
  "title": "Broken streetlight near Ward 4",
  "description": "Three streetlights along Main Market Road have been out for 4 days.",
  "latitude": 28.6139,
  "longitude": 77.2090,
  "language": "en"
}
```

**Success Response (`201 Created`):**
```json
{
  "status": "ok",
  "message": "Complaint submitted successfully",
  "data": {
    "complaint": {
      "id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
      "citizen_id": "b7c4c9d2-1f2a-4c3b-9e8f-1234567890ab",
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

---

### 2. List Complaints (Role-Scoped)

- **URL:** `GET /api/complaints?page=1&limit=10&status=submitted`
- **Roles:** `citizen` (own complaints), `officer` (assigned complaints), `admin` (all complaints)
- **Query Parameters:**
  - `page` (optional, default `1`)
  - `limit` (optional, default `10`, max `100`)
  - `status` (optional, one of the 7 valid statuses)

**Success Response (`200 OK`):**
```json
{
  "status": "ok",
  "data": {
    "complaints": [
      {
        "id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
        "citizen_id": "b7c4c9d2-1f2a-4c3b-9e8f-1234567890ab",
        "title": "Broken streetlight near Ward 4",
        "status": "submitted",
        "created_at": "2026-12-22T07:15:00.000Z"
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

---

### 3. Get Complaint Details

- **URL:** `GET /api/complaints/:id`
- **Roles:** `citizen` (owner only), `officer` (assigned officer only), `admin` (any)

**Success Response (`200 OK`):**
```json
{
  "status": "ok",
  "data": {
    "complaint": {
      "id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
      "citizen_id": "b7c4c9d2-1f2a-4c3b-9e8f-1234567890ab",
      "title": "Broken streetlight near Ward 4",
      "description": "Three streetlights along Main Market Road have been out for 4 days.",
      "status": "submitted",
      "language": "en",
      "latitude": 28.6139,
      "longitude": 77.209,
      "created_at": "2026-12-22T07:15:00.000Z",
      "updated_at": "2026-12-22T07:15:00.000Z"
    }
  }
}
```

**Error Response (`403 Forbidden`):**
```json
{
  "status": "error",
  "code": "FORBIDDEN",
  "message": "You do not have permission to access this complaint"
}
```

---

### 4. Update Complaint Status (Assigned Officer or Admin)

- **URL:** `PATCH /api/complaints/:id/status`
- **Roles:** `officer` (must be assigned to `:id`), `admin` (any complaint)

**Request Body:**
```json
{
  "status": "in_progress",
  "remarks": "Electrical maintenance team dispatched to Ward 4"
}
```

**Success Response (`200 OK`):**
```json
{
  "status": "ok",
  "message": "Complaint status updated successfully",
  "data": {
    "complaint": {
      "id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
      "status": "in_progress",
      "updated_at": "2026-12-22T07:20:00.000Z"
    },
    "history_entry": {
      "id": "f9e8d7c6-b5a4-4321-9876-abcdef123456",
      "complaint_id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
      "changed_by": "33333333-3333-4333-8333-333333333333",
      "old_status": "assigned",
      "new_status": "in_progress",
      "remarks": "Electrical maintenance team dispatched to Ward 4",
      "created_at": "2026-12-22T07:20:00.000Z"
    }
  }
}
```

**Error Response (`400 Bad Request`):**
```json
{
  "status": "error",
  "code": "INVALID_STATUS_TRANSITION",
  "message": "Cannot transition complaint status from 'in_progress' to 'closed'"
}
```

---

### 5. Get Complaint Status History

- **URL:** `GET /api/complaints/:id/history`
- **Roles:** `citizen` (owner only), `officer` (assigned officer only), `admin` (any)

**Success Response (`200 OK`):**
```json
{
  "status": "ok",
  "data": {
    "complaint_id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
    "history": [
      {
        "id": "11112222-3333-4444-8555-666677778888",
        "complaint_id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
        "changed_by": "b7c4c9d2-1f2a-4c3b-9e8f-1234567890ab",
        "old_status": null,
        "new_status": "submitted",
        "remarks": "Complaint submitted",
        "created_at": "2026-12-22T07:15:00.000Z"
      },
      {
        "id": "f9e8d7c6-b5a4-4321-9876-abcdef123456",
        "complaint_id": "a1b2c3d4-e5f6-4789-abcd-1234567890ef",
        "changed_by": "33333333-3333-4333-8333-333333333333",
        "old_status": "assigned",
        "new_status": "in_progress",
        "remarks": "Electrical maintenance team dispatched to Ward 4",
        "created_at": "2026-12-22T07:20:00.000Z"
      }
    ]
  }
}
```
