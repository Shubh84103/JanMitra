# JanMitra Authentication API Documentation

Base URL (local): `http://localhost:5000`

All authentication and user-provisioning operations run on the backend using Supabase Auth and PostgreSQL. Secret keys (`SUPABASE_SERVICE_ROLE_KEY`) remain strictly on the backend and are never returned in responses.

---

## Roles

- `citizen` — Default role assigned automatically on public registration.
- `officer` — Created only by an authenticated `admin` via `POST /api/auth/officers`.
- `admin` — Platform administrator (provisioned directly in the database / Supabase).

---

## Endpoints

### 1. Register Citizen (Public)

Creates a new citizen account in Supabase Auth and automatically provisions a `profiles` row with `role: "citizen"`. Passing any other `role` is rejected with `403`.

- **URL:** `POST /api/auth/register`
- **Auth:** None

**Request Body:**
```json
{
  "email": "asha.citizen@example.com",
  "password": "StrongPassword123!",
  "full_name": "Asha Verma",
  "phone": "+91 9876543210"
}
```

**Success Response (`201 Created`):**
```json
{
  "status": "ok",
  "message": "Citizen registered successfully",
  "data": {
    "user": {
      "id": "b7c4c9d2-1f2a-4c3b-9e8f-1234567890ab",
      "email": "asha.citizen@example.com",
      "full_name": "Asha Verma",
      "phone": "+91 9876543210",
      "role": "citizen",
      "created_at": "2026-12-22T07:06:00.000Z"
    }
  }
}
```

**Error Responses:**
- `400 Bad Request` (`VALIDATION_ERROR`) — Invalid email, short password (< 8 chars), or invalid `full_name`/`phone`.
- `403 Forbidden` (`ROLE_FORBIDDEN`) — Client attempted to pass `role: "officer"` or `role: "admin"`.
- `409 Conflict` (`EMAIL_ALREADY_EXISTS`) — Email is already registered.

---

### 2. Login (Public)

Authenticates a user with email and password via Supabase Auth and returns the user's profile and session tokens.

- **URL:** `POST /api/auth/login`
- **Auth:** None

**Request Body:**
```json
{
  "email": "asha.citizen@example.com",
  "password": "StrongPassword123!"
}
```

**Success Response (`200 OK`):**
```json
{
  "status": "ok",
  "message": "Login successful",
  "data": {
    "user": {
      "id": "b7c4c9d2-1f2a-4c3b-9e8f-1234567890ab",
      "email": "asha.citizen@example.com",
      "full_name": "Asha Verma",
      "phone": "+91 9876543210",
      "role": "citizen",
      "created_at": "2026-12-22T07:06:00.000Z"
    },
    "session": {
      "access_token": "<jwt_access_token>",
      "refresh_token": "<refresh_token>",
      "token_type": "bearer",
      "expires_in": 3600,
      "expires_at": 1797926760
    }
  }
}
```

**Error Response (`401 Unauthorized`):**
```json
{
  "status": "error",
  "code": "INVALID_CREDENTIALS",
  "message": "Invalid email or password"
}
```

---

### 3. Get Current Authenticated User's Profile

Verifies the Bearer access token and returns the authenticated user's profile.

- **URL:** `GET /api/auth/me`
- **Auth:** `Authorization: Bearer <access_token>`

**Success Response (`200 OK`):**
```json
{
  "status": "ok",
  "data": {
    "user": {
      "id": "b7c4c9d2-1f2a-4c3b-9e8f-1234567890ab",
      "email": "asha.citizen@example.com",
      "full_name": "Asha Verma",
      "phone": "+91 9876543210",
      "role": "citizen",
      "created_at": "2026-12-22T07:06:00.000Z"
    }
  }
}
```

**Error Response (`401 Unauthorized`):**
```json
{
  "status": "error",
  "code": "INVALID_TOKEN",
  "message": "Invalid or expired access token"
}
```

---

### 4. Logout (Authenticated)

Revokes the current session in Supabase Auth.

- **URL:** `POST /api/auth/logout`
- **Auth:** `Authorization: Bearer <access_token>`

**Success Response (`200 OK`):**
```json
{
  "status": "ok",
  "message": "Logged out successfully"
}
```

---

### 5. Create Officer Account (Admin Only)

Creates a new `officer` account. Protected by `authenticate` and `authorize('admin')`.

- **URL:** `POST /api/auth/officers`
- **Auth:** `Authorization: Bearer <admin_access_token>`

**Request Body:**
```json
{
  "email": "ravi.officer@janmitra.gov.in",
  "password": "OfficerPass123!",
  "full_name": "Ravi Kumar",
  "phone": "+91 9811122233"
}
```

**Success Response (`201 Created`):**
```json
{
  "status": "ok",
  "message": "Officer account created successfully",
  "data": {
    "user": {
      "id": "c9d1a2b3-4e5f-6789-abcd-0987654321ef",
      "email": "ravi.officer@janmitra.gov.in",
      "full_name": "Ravi Kumar",
      "phone": "+91 9811122233",
      "role": "officer",
      "created_at": "2026-12-22T07:10:00.000Z"
    }
  }
}
```

**Error Responses:**
- `401 Unauthorized` (`UNAUTHORIZED` / `INVALID_TOKEN`) — Missing or invalid token.
- `403 Forbidden` (`FORBIDDEN`) — Caller does not have the `admin` role:
  ```json
  {
    "status": "error",
    "code": "FORBIDDEN",
    "message": "Access denied. Required role: admin"
  }
  ```
- `409 Conflict` (`EMAIL_ALREADY_EXISTS`) — Email is already registered.
