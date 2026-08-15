# User & Notification Platform

An event-driven microservices platform: users are registered through an API
Gateway, and welcome notifications are delivered **asynchronously** by a separate
service that consumes domain events from NATS JetStream.

The point of the system is the boundary in the middle:

```text
USER SERVICE  ──user.created──►  NATS JETSTREAM  ──consume──►  NOTIFICATION SERVICE
```

The two services never call each other over REST or WebSocket. Registration
succeeds even when the notification service is offline; the event waits in a
persistent stream and is processed on restart.

---

## Quick start

```bash
git clone <repository>
cd microservices-platform

cp .env.example .env          # Windows: copy .env.example .env
docker compose up --build
```

| Surface | URL |
| --- | --- |
| Frontend console | <http://localhost:3000> |
| API Gateway | <http://localhost:4000/api> |
| Swagger / OpenAPI | <http://localhost:4000/docs> |
| Mailpit — delivered emails | <http://localhost:8025> |
| NATS monitoring | <http://localhost:8222> |
| user_db (host) | `localhost:5433` |
| notification_db (host) | `localhost:5434` |

Sign in with the seeded administrator from your `.env`
(`admin@example.com` / `Admin123!` by default). The account is created by the
User Service on first boot.

Verify the whole flow end to end against the running stack:

```bash
npm install          # once, for the test runner
npm run test:e2e
```

---

## Architecture

```text
                         ┌──────────────────────────┐
                         │      Next.js Frontend    │
                         │  Dashboard · Users ·     │
                         │  Notifications · Status  │
                         └────────────┬─────────────┘
                                      │  REST + JWT
                                      ▼
                         ┌──────────────────────────┐
                         │       API Gateway        │
                         │  JWT auth · RBAC         │
                         │  Validation · Rate limit │
                         │  Routing · Request IDs   │
                         └────────────┬─────────────┘
                                      │  REST + x-internal-key
                         ┌────────────┴─────────────┐
                         ▼                          ▼
                ┌──────────────────┐      ┌──────────────────────┐
                │   User Service   │      │ Notification Service │
                └───┬──────────┬───┘      └────┬─────────────┬───┘
                    │          │               │             │
              ┌─────▼────┐     │ publish       │ subscribe   ┌─────▼──────────┐
              │ user_db  │     │ user.created  │ user.created│ notification_db│
              └──────────┘     ▼               │             └────────────────┘
                       ┌───────────────────────┴──────────┐
                       │          NATS JetStream          │
                       │  stream EVENTS · durable consumer│
                       │  explicit ack · redelivery       │
                       └──────────────────────────────────┘
```

Full detail: [`docs/architecture.md`](docs/architecture.md) ·
[`docs/event-flow.md`](docs/event-flow.md) · [`docs/api.md`](docs/api.md).

---

## Technology stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, shadcn/ui-style Radix primitives, TanStack Query, React Hook Form, Zod, lucide-react, sonner |
| Backend | Node.js 22, TypeScript, NestJS 11 |
| Messaging | NATS 2.10 with JetStream |
| Database | PostgreSQL 16, `pg` with a SQL migration runner |
| Auth | JWT (`@nestjs/jwt`), bcrypt password hashing |
| Docs | Swagger / OpenAPI on every service |
| Infra | Docker, Docker Compose |

Deliberately *not* used: an ORM (raw SQL in a thin repository layer is easier to
review and to reason about at this size), Redis (nothing needs a shared cache
yet), and a WebSocket channel (see "Real-time UI" below).

---

## Services

### API Gateway (`:4000`) — the only public entry point

Authentication (JWT issue + verify), role-based authorization, request
validation, per-IP rate limiting, routing to internal services, correlation-ID
generation, standardised error envelopes, aggregated system status, Swagger.

It stores nothing. The User Service owns password hashes and is the only
component that can verify them.

### User Service (`:4001`, internal) — owns `user_db`

User creation, retrieval, listing, validation, bcrypt hashing, credential
verification, and publishing `user.*` domain events. It contains no notification
logic and never connects to `notification_db`.

### Notification Service (`:4002`, internal) — owns `notification_db`

Consumes `user.created` from JetStream, validates each event, enforces
idempotency, creates notification records, calls a `NotificationProvider`,
tracks per-attempt history, retries within a bounded budget, and acknowledges
messages only after a terminal outcome. Its HTTP surface is read-only — a
notification can only come into existence via an event.

---

## Communication

```text
Frontend             → API Gateway            = REST (JWT)
API Gateway          → User Service           = REST (x-internal-key)
API Gateway          → Notification Service   = REST (x-internal-key)
User Service         → Notification Service   = NATS JetStream (asynchronous)
```

The last line is the architectural constraint the system exists to demonstrate.
A synchronous call there would couple registration to email delivery: the
notification service being slow or down would make registration slow or fail,
for a step the user does not care about.

---

## Event flow

`user.created`, version 1, published to the `EVENTS` stream:

```json
{
  "eventId": "uuid",
  "eventType": "user.created",
  "version": 1,
  "occurredAt": "ISO-8601",
  "source": "user-service",
  "correlationId": "request id",
  "data": { "userId": "uuid", "name": "Pooja", "email": "pooja@example.com" }
}
```

Producer and consumer import the same Zod schema from
`packages/contracts`, so the contract cannot drift. Full step-by-step trace in
[`docs/event-flow.md`](docs/event-flow.md).

---

## Reliability

| Property | How |
| --- | --- |
| **Persistence** | JetStream file storage, 7-day retention. Events survive a broker restart and wait for offline consumers. |
| **Acknowledgement** | Explicit ack only, and only *after* the notification reaches `SENT` or `FAILED`. Never ack-then-process. |
| **Retry** | One provider call per delivery; failures `nak` with exponential backoff and full jitter, and NATS redelivers. A crash mid-retry loses nothing because the message was never acknowledged. |
| **Bounded** | `NOTIFICATION_MAX_ATTEMPTS` (default 3) plus `max_deliver` on the consumer. No infinite retries, ever. |
| **Idempotency** | A `processed_events` ledger keyed by `event_id`, *and* a unique index on `notifications.event_id` that holds even under a concurrent race. |
| **Observability** | Per-attempt history stored and surfaced in the UI, so retries are visible rather than implied. |
| **Poison messages** | Schema-invalid payloads are terminated and logged, never redelivered. |
| **Startup ordering** | Every Postgres and NATS connection retries with backoff; container start order does not matter. |

Known limitation — the event is published after the insert commits rather than
in the same transaction, so a broker outage at that exact moment loses the
event. The upgrade path is a transactional outbox; it is marked in the code and
documented in [`docs/architecture.md`](docs/architecture.md#known-limitation).

---

## Database

Database per service, no shared tables, no cross-database queries.

**`user_db` — `users`**
`id` (UUID PK) · `name` · `email` (unique, lower-cased) · `password_hash` ·
`role` · `status` · `created_at` · `updated_at`

**`notification_db`**
- `notifications` — `id` · `event_id` (**unique**) · `user_id` · `user_name` ·
  `recipient` · `type` · `status` · `attempt_count` · `last_error` ·
  `last_attempt_at` · `correlation_id` · timestamps
- `notification_attempts` — one row per delivery attempt, with error and duration
- `processed_events` — `event_id` (PK) · `event_type` · `outcome` · `processed_at`

`notifications.user_id` is a copied value, not a foreign key: the two services
own their schemas and deploy independently.

### Migrations

Forward-only SQL files in `apps/<service>/migrations/`, applied automatically at
boot and recorded in `schema_migrations`, each inside a transaction. Re-running
is a no-op; no table is ever created implicitly by application code.

```bash
# Add a migration
apps/user-service/migrations/002_add_something.sql

# Applied on next start, or explicitly:
docker compose restart user-service

# Inspect what has been applied
docker compose exec user-db psql -U platform -d user_db -c 'SELECT * FROM schema_migrations;'
```

---

## Security

- **JWT** — signed by the gateway (`HS256`, issuer-checked, 1h default). Every
  route is authenticated unless explicitly marked `@Public()`, so a new endpoint
  cannot ship unprotected by accident. `POST /api/users` additionally requires
  the `ADMIN` role.
- **Passwords** — bcrypt, never logged, never returned by any endpoint. Login
  returns the same error for an unknown email and a wrong password, and spends
  comparable time in both cases, so it is not a user-enumeration oracle.
- **NATS authentication** — anonymous access is disabled. Each service has its
  own credentials and only the subject permissions it needs: the user service
  may publish `user.>` but not subscribe to it; the notification service may
  subscribe but can only publish to the JetStream API and ack subjects.
- **Internal API key** — internal services reject any request without a valid
  `x-internal-key`, compared in constant time. The frontend can never reach them.
- **Rate limiting** — global per-IP budget plus a much tighter one on login and
  user creation.
- **CORS** — an explicit origin allow-list from `FRONTEND_URL`; never `*`.
- **Errors** — stack traces are logged server-side and never returned to clients.
- **Logs** — structured JSON with automatic redaction of passwords, tokens,
  secrets and connection strings.
- **Secrets** — all from environment variables. `.env` is git-ignored;
  `.env.example` documents every value. Nothing is hardcoded.
- **Containers** — services run as the non-root `node` user.

Token storage: the frontend keeps the JWT in `sessionStorage`. An httpOnly,
`SameSite=Strict` cookie issued by a Next.js route handler acting as a BFF would
be stronger against XSS; that trade-off is noted in `apps/frontend/lib/api.ts`.

---

## Real-time UI

The dashboard refreshes with React Query polling (`refetchInterval`), not
WebSockets. The requirement to keep the services decoupled applies to
service-to-service communication, and a browser socket would not have violated
it — but polling every few seconds is sufficient here, and it keeps the
asynchronous state transitions (`PENDING → PROCESSING → SENT`) plainly visible.

---

## Demonstrating the failure modes

Real SMTP delivery (`NOTIFICATION_PROVIDER=smtp`, the default) always tries to
send, so it cannot demonstrate the retry path on demand. Switch to the simulated
provider in `.env` and restart the one service:

```bash
NOTIFICATION_PROVIDER=mock

# Always succeed
MOCK_NOTIFICATION_FAILURE_RATE=0

# ~half of all attempts fail → visible retries, eventual SENT
MOCK_NOTIFICATION_FAILURE_RATE=0.5

# Every attempt fails → 3 attempts, then FAILED
MOCK_NOTIFICATION_FAILURE_RATE=1

docker compose up -d --force-recreate notification-service
```

**Retries** — with a failure rate of 0.5, create a user and open the
notification's detail dialog: attempt #1 failed, attempt #2 failed, attempt #3
succeeded, each with its own error and timestamp.

**Permanent failure** — with a failure rate of 1, the notification lands on
`FAILED` after exactly 3 attempts and stops. The message is acknowledged, so it
is never redelivered.

**Offline consumer / event persistence**

```bash
docker compose stop notification-service
# Create a user in the UI — creation succeeds immediately.
# The notification list shows nothing yet; the event is sitting in JetStream:
curl -s http://localhost:8222/jsz?consumers=1 | grep num_pending

docker compose start notification-service
# The durable consumer resumes, the pending event is delivered and processed.
```

**Idempotency** — republish an event with an `eventId` that has already been
processed (or let JetStream redeliver one) and only a single notification exists.
Covered by the unit suite and by `npm run test:e2e`.

**Duplicate email** → `409 USER_ALREADY_EXISTS`.
**Invalid JWT** → `401 UNAUTHORIZED`.

---

## Testing

```bash
npm test              # all unit tests (43 tests across the three services)
npm run test:e2e      # end-to-end against a running docker compose stack
npm run build         # type-check and build every service
```

Unit tests cover user creation and validation, duplicate handling, password
hashing, credential verification, event-contract validation, notification
processing, retry escalation, the attempt ceiling, idempotency, backoff bounds,
JWT verification (valid, forged, expired, role-gated) and gateway error
translation.

The end-to-end script drives the real stack: login → create user → user
persisted → event published → consumed → notification delivered → `SENT`, plus
duplicate-email, invalid-JWT and unauthenticated paths, and asserts that exactly
one notification exists per user.

---

## Project structure

```text
microservices-platform/
├── apps/
│   ├── frontend/               Next.js console
│   ├── api-gateway/            public entry point
│   ├── user-service/           owns user_db, publishes events
│   └── notification-service/   owns notification_db, consumes events
├── packages/
│   ├── contracts/              event schemas + shared DTO types
│   └── common/                 logging, errors, migrations, retry, Nest glue
├── infrastructure/nats/        nats.conf with per-service permissions
├── docs/                       architecture · event-flow · api
├── scripts/e2e.mjs
├── docker-compose.yml
└── .env.example
```

Shared packages contain contracts and cross-cutting utilities only. No database
models are shared between services.

---

## Environment variables

Every value is documented in [`.env.example`](.env.example). The ones that
matter most:

| Variable | Purpose |
| --- | --- |
| `JWT_SECRET` | Signing key. Must be ≥32 characters; the gateway refuses to start otherwise. |
| `JWT_EXPIRES_IN` | Token lifetime (default `1h`). |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Seeded administrator, created on first boot. |
| `INTERNAL_API_KEY` | Shared secret between the gateway and internal services. |
| `USER_DATABASE_URL` / `NOTIFICATION_DATABASE_URL` | Per-service connection strings. Neither service has the other's. |
| `NATS_URL` + per-service user/password | Authenticated broker connections. |
| `NATS_STREAM` / `NATS_DURABLE_CONSUMER` | JetStream topology names. |
| `NOTIFICATION_PROVIDER` | `smtp` sends real email; `mock` simulates delivery. |
| `SMTP_HOST` / `SMTP_PORT` | Defaults to the local Mailpit container (`mailpit:1025`). Point at `smtp.gmail.com:465` to reach a real inbox. |
| `SMTP_USER` / `SMTP_PASSWORD` | Blank for Mailpit. For Gmail, use an App Password. |
| `MOCK_NOTIFICATION_FAILURE_RATE` | 0–1. Drives the retry and failure demos. Only used when `NOTIFICATION_PROVIDER=mock`. |
| `NOTIFICATION_MAX_ATTEMPTS` | Retry ceiling (default 3, hard-capped at 10). |
| `FRONTEND_URL` | CORS allow-list. |
| `NEXT_PUBLIC_API_URL` | Browser-facing gateway URL, inlined at build time. |

Generate a real secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

---

## Local development without Docker

```bash
npm install
npm run build:packages        # shared packages must be built first

# infrastructure only
docker compose up -d user-db notification-db nats

# then, in separate terminals (each reads the root .env)
npm run start:dev -w user-service
npm run start:dev -w notification-service
npm run start:dev -w api-gateway
npm run dev -w frontend
```

Point the database and NATS URLs at `localhost` (ports `5433`, `5434`, `4222`)
when running services outside the compose network.

---

## Useful commands

```bash
docker compose up --build              # start everything
docker compose logs -f notification-service
docker compose down                    # stop
docker compose down -v                 # stop and wipe all data

curl -s http://localhost:8222/jsz?consumers=1   # JetStream stream/consumer state
docker compose exec user-db psql -U platform -d user_db -c '\dt'
```
