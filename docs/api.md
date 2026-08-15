# API reference

Base URL: `http://localhost:4000/api` — interactive Swagger UI at
<http://localhost:4000/docs>.

Every response uses the same envelope.

**Success**
```json
{ "success": true, "data": { } }
```

**List (paginated)**
```json
{
  "success": true,
  "data": [],
  "pagination": { "page": 1, "limit": 20, "total": 100, "totalPages": 5 }
}
```

**Error**
```json
{
  "success": false,
  "error": { "code": "USER_ALREADY_EXISTS", "message": "A user with this email already exists." },
  "requestId": "3f2a9c88-..."
}
```

Send `X-Request-ID` to trace a call yourself; otherwise the gateway generates
one and returns it on every response (including errors).

## Status codes

| Code | Meaning |
| --- | --- |
| 200 / 201 | Success |
| 400 `VALIDATION_ERROR` | Malformed or missing fields |
| 401 `UNAUTHORIZED` / `INVALID_CREDENTIALS` | Missing, invalid or expired token; bad login |
| 403 `FORBIDDEN` | Authenticated but the role is insufficient |
| 404 `USER_NOT_FOUND` / `NOTIFICATION_NOT_FOUND` | No such resource |
| 409 `USER_ALREADY_EXISTS` | Email already registered |
| 429 `RATE_LIMIT_EXCEEDED` | Too many requests |
| 500 `INTERNAL_ERROR` | Unexpected failure (stack traces are logged, never returned) |
| 503 `SERVICE_UNAVAILABLE` | A downstream service is unreachable |

---

## Authentication

### `POST /api/auth/login`

Public. Rate limited to `AUTH_RATE_LIMIT_MAX` requests per minute per IP.

**Request**
```json
{ "email": "admin@example.com", "password": "Admin123!" }
```

**200**
```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "expiresIn": "1h",
    "user": { "id": "...", "name": "Platform Admin", "email": "admin@example.com", "role": "ADMIN", "status": "ACTIVE", "createdAt": "...", "updatedAt": "..." }
  }
}
```

**Errors** — `400` invalid email format · `401` invalid credentials (identical
message whether the email is unknown or the password is wrong) · `429` too many
attempts.

### `GET /api/auth/me`

Auth required. Returns the identity encoded in the current token.

---

## Users

All endpoints require `Authorization: Bearer <token>`.

### `POST /api/users`

Requires the `ADMIN` role. Rate limited to 20/minute.

Returns as soon as the user is persisted and `user.created` is published —
notification delivery is **not** awaited.

**Request**
```json
{ "name": "Pooja", "email": "pooja@example.com", "password": "Str0ngPassw0rd!" }
```

| Field | Rules |
| --- | --- |
| `name` | 2–120 characters, trimmed |
| `email` | valid email, ≤255 characters, lower-cased |
| `password` | 8–72 characters, hashed with bcrypt, never returned |

**201** — the created user. **Errors**: `400` validation · `401` no/invalid
token · `403` not an admin · `409` duplicate email · `429` rate limited.

### `GET /api/users`

Query: `page` (≥1, default 1) · `limit` (1–100, default 20) · `search` (name or
email, case-insensitive) · `status` (`ACTIVE` | `INACTIVE`).

**200** — paginated list of users.

### `GET /api/users/:id`

`:id` must be a UUID v4. **200** the user · **404** `USER_NOT_FOUND`.

### `GET /api/users/:userId/notifications`

Notifications delivered to one user. Composed at the gateway from both
services — the two databases are never joined. Query: `page`, `limit`, `status`.

**200** — paginated list · **404** if the user does not exist.

---

## Notifications

Read-only: notifications are created by events, never by an API call.

### `GET /api/notifications`

Query: `page` · `limit` · `status` (`PENDING` | `PROCESSING` | `SENT` |
`FAILED`) · `search` (recipient or name) · `userId`.

**200**
```json
{
  "success": true,
  "data": [{
    "id": "...", "eventId": "...", "userId": "...",
    "recipient": "pooja@example.com", "type": "WELCOME", "status": "SENT",
    "attemptCount": 2, "lastError": null, "lastAttemptAt": "...",
    "createdAt": "...", "updatedAt": "..."
  }],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

### `GET /api/notifications/:id`

Adds the full `attempts[]` history — one entry per delivery attempt with its
status, error and duration. This is what makes the retry behaviour observable.

**404** `NOTIFICATION_NOT_FOUND`.

### `GET /api/notifications/metrics`

Counters for the dashboard: `total`, `pending`, `processing`, `sent`, `failed`,
`messagesProcessed`, `messagesRetried`, `averageProcessingMs`.

---

## System

### `GET /api/system/health`

**Public** so orchestrators can probe it without a token.

### `GET /api/system/services`

Auth required. Status, latency and topology for API Gateway, User Service,
Notification Service, NATS, NATS JetStream, User Database and Notification
Database. Each component is probed through the service that owns it; a component
being down produces an `OFFLINE` row rather than a failed request.

### `GET /api/system/overview`

Auth required. Dashboard counters, notification metrics and the merged recent
activity feed, in one round trip.

---

## Internal service APIs

Not reachable from the browser. Both services require the `x-internal-key`
header and expose their own Swagger UI inside the compose network.

| Service | Endpoints |
| --- | --- |
| User Service (`:4001`) | `POST /users`, `GET /users`, `GET /users/count`, `GET /users/:id`, `POST /users/verify-credentials`, `GET /health`, `GET /health/live` |
| Notification Service (`:4002`) | `GET /notifications`, `GET /notifications/metrics`, `GET /notifications/activity`, `GET /notifications/:id`, `GET /health`, `GET /health/live` |
