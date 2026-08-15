# Architecture

## System diagram

```text
                         ┌──────────────────────────┐
                         │      Next.js Frontend    │
                         │  Dashboard · Users ·     │
                         │  Notifications · Status  │
                         └────────────┬─────────────┘
                                      │  REST + JWT (browser → :4000)
                                      ▼
                         ┌──────────────────────────┐
                         │       API Gateway        │
                         │  JWT auth · RBAC         │
                         │  Validation · Rate limit │
                         │  Routing · Request IDs   │
                         │  Standardised errors     │
                         └────────────┬─────────────┘
                                      │
                    REST + x-internal-key (private network)
                         ┌────────────┴─────────────┐
                         ▼                          ▼
                ┌──────────────────┐      ┌──────────────────────┐
                │   User Service   │      │ Notification Service │
                │  users, auth,    │      │  delivery, retries,  │
                │  domain events   │      │  idempotency         │
                └───┬──────────┬───┘      └────┬─────────────┬───┘
                    │          │               │             │
              ┌─────▼────┐     │ publish       │ subscribe   ┌─────▼──────────┐
              │ user_db  │     │ user.created  │ user.created│ notification_db│
              │ (own)    │     │               │             │ (own)          │
              └──────────┘     ▼               │             └────────────────┘
                       ┌───────────────────────┴──────────┐
                       │          NATS JetStream          │
                       │  stream EVENTS · subjects user.> │
                       │  durable consumer · explicit ack │
                       │  file storage · redelivery       │
                       └──────────────────────────────────┘
```

## Communication rules

| Hop | Transport | Why |
| --- | --- | --- |
| Frontend → API Gateway | REST/HTTPS with a bearer JWT | One public entry point; the browser never learns internal hostnames. |
| API Gateway → User Service | REST + `x-internal-key` | Synchronous read/write the caller is waiting on. |
| API Gateway → Notification Service | REST + `x-internal-key` | Read-only queries for the UI. |
| **User Service → Notification Service** | **NATS JetStream (asynchronous)** | **Never REST, never WebSocket.** See below. |

### Why the services never call each other directly

A direct `user-service → HTTP → notification-service` call would make user
registration depend on the availability *and latency* of email delivery. If the
notification service were down, registration would fail — for a step the user
does not care about.

Publishing `user.created` to JetStream instead means:

- **Temporal decoupling.** The consumer can be offline for minutes; the event
  waits in a file-backed stream and is delivered on reconnect.
- **Failure isolation.** A provider outage produces retries and a `FAILED`
  notification, not a failed registration.
- **Independent scaling.** Add consumer replicas without touching the producer.
- **Extensibility.** An analytics or audit service subscribes to the same
  subject with its own durable consumer; the producer is unchanged.

The trade-off is accepted deliberately: the system is *eventually* consistent.
The UI reflects that honestly by showing `PENDING → PROCESSING → SENT` instead
of pretending delivery is instantaneous.

## Database ownership

| Database | Owner | Reachable by |
| --- | --- | --- |
| `user_db` | User Service | User Service only |
| `notification_db` | Notification Service | Notification Service only |

Neither service holds a connection string for the other's database — isolation
is enforced by configuration, not by convention. `notifications.user_id` is a
value copied from the event payload, not a foreign key, so the two schemas can
evolve and be deployed independently. Cross-service reads (for example "this
user's notifications") are composed at the API Gateway, never by joining tables.

The cost is duplication: the notification database stores `user_name` and
`recipient` copied from the event. That is intentional — a notification records
what was true *when it was sent*, which is exactly what an audit trail needs.

## Layering inside each service

```text
src/
├── modules/<domain>/
│   ├── *.controller.ts   HTTP only: parse, delegate, shape the response
│   ├── *.service.ts      business rules and use cases
│   ├── *.repository.ts   all SQL; the only layer that knows the schema
│   ├── dto/              validated request contracts
│   ├── events/           domain → event translation
│   └── providers/        external transports behind an interface
├── infrastructure/
│   ├── database/         pool, migrations, transactions
│   └── messaging/        NATS connection, stream/consumer topology, ack/nak
├── config/               the only place that reads process.env
└── main.ts
```

Controllers hold no business logic, services hold no SQL, and NATS specifics do
not leak past `infrastructure/messaging`. `UserCreatedHandler` — the most
important piece of logic in the system — is a plain class that can be unit
tested without a broker or a database.

## Reliability model

| Concern | Mechanism |
| --- | --- |
| Event durability | JetStream file storage, 7-day retention |
| Delivery guarantee | At-least-once with explicit acknowledgement |
| Duplicate suppression | `processed_events` ledger + unique index on `notifications.event_id` |
| Retry | NATS redelivery driven by `nak(delay)` with exponential backoff and jitter |
| Retry bound | `NOTIFICATION_MAX_ATTEMPTS` in the handler, plus `max_deliver` on the consumer |
| Poison messages | Schema validation failure → `term()`, logged, never retried |
| Infrastructure outage | Message left unacknowledged → redelivered when the dependency recovers |
| Startup ordering | Every Postgres/NATS connection retries with backoff |

### Known limitation

The `user.created` event is published *after* the database insert commits, not
inside the same transaction. If the broker is unreachable at that instant the
user is created and the event is lost (logged at `error` level). The standard
fix is a transactional outbox: write the event to an `outbox` table in the same
transaction and have a relay drain it. It is deliberately out of scope here and
marked in the code with a `ponytail:` comment at
`apps/user-service/src/modules/users/users.service.ts`.
