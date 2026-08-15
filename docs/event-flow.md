# Event flow

## Contract: `user.created`

Defined and validated by `packages/contracts` — both the publisher and the
consumer import the same Zod schema, so a shape change breaks at compile/test
time rather than in production.

```json
{
  "eventId": "6f1c6b1e-6f1c-4b1e-9f1c-6b1e6f1c6b1e",
  "eventType": "user.created",
  "version": 1,
  "occurredAt": "2026-08-15T10:31:02.417Z",
  "source": "user-service",
  "correlationId": "3f2a9c88-...",
  "data": {
    "userId": "b3d1c1a2-...",
    "name": "Pooja",
    "email": "pooja@example.com"
  }
}
```

| Field | Purpose |
| --- | --- |
| `eventId` | Unique per event. The consumer's idempotency key and the JetStream `msgID`. |
| `eventType` | Subject/type discriminator. |
| `version` | Contract version. A breaking change bumps this and ships as a new schema; consumers are never asked to guess. |
| `occurredAt` | When the fact happened (not when it was delivered). |
| `source` | Publishing service, for provenance in logs. |
| `correlationId` | The originating HTTP request ID, carried into consumer logs. |

Reserved subjects on the same stream: `user.updated`, `user.deleted`. Only
`user.created` is implemented.

## JetStream topology

| Setting | Value | Reason |
| --- | --- | --- |
| Stream | `EVENTS` | One stream for the user domain. |
| Subjects | `user.>` | Room for future user events without re-creating the stream. |
| Storage | File | Events survive a broker restart. |
| Retention / max age | Limits / 7 days | Bounded disk usage; long enough for a consumer to be down. |
| Duplicate window | 2 minutes | Server-side dedupe of retried publishes by `msgID`. |
| Consumer | `notification-service` (durable) | The cursor lives on the server, so a restarted consumer resumes where it left off. |
| Filter subject | `user.created` | Only what this consumer handles. |
| Ack policy | Explicit | Nothing is ever auto-acknowledged. |
| Ack wait | 30s | An unacknowledged message is redelivered — covers a crashed consumer. |
| Max deliver | `maxAttempts + 2` | Safety net behind the handler's own attempt budget. |
| Max ack pending | 50 | Bounded in-flight work per consumer. |

## The complete path

```text
 1. User submits the Create User form.
 2. Frontend POSTs /api/users to the API Gateway with the bearer JWT.
 3. Gateway verifies the JWT, checks the ADMIN role, validates the body,
    assigns X-Request-ID.
 4. Gateway forwards to User Service over REST with x-internal-key.
 5. User Service validates again and checks for a duplicate email.
 6. Password is hashed with bcrypt; the row is inserted into user_db.
 7. User Service publishes user.created to subject user.created,
    msgID = eventId, correlationId = the request ID.
 8. JetStream persists the event to disk and acknowledges the publish.
 9. Gateway returns 201 to the browser.  ← delivery is NOT awaited
10. Notification Service's durable consumer receives the message.
11. The payload is validated against userCreatedEventSchema.
    Invalid → term() (poison message), logged, never retried.
12. Idempotency check: is eventId already in processed_events?
    Yes → ack() and stop. No notification is created twice.
13. A notification row is created (PENDING) with a unique index on event_id.
14. attempt_count is incremented; status becomes PROCESSING.
15. NotificationProvider.sendWelcomeEmail() is called exactly once.
16a. Success  → attempt recorded SUCCESS, status SENT,
                processed_events written, message ack()ed.
16b. Failure  → attempt recorded FAILED, last_error stored.
      attempt_count < max → status back to PENDING, nak(backoff)
                            → JetStream redelivers → back to step 10.
      attempt_count = max → status FAILED, processed_events written,
                            message ack()ed so it is never redelivered.
17. The frontend polls and shows PENDING → PROCESSING → SENT (or FAILED).
```

## Acknowledgement discipline

```text
        WRONG                                RIGHT
   receive → ack → process        receive → validate → idempotency check
                                          → create/update notification
                                          → call provider
                                          → terminal outcome persisted
                                          → ack
```

Acknowledging first would lose the event on any crash between the ack and a
successful send. The ack in `event-consumer.ts` happens only after the handler
reports a terminal outcome (`SENT`, `FAILED`, or `DUPLICATE`).

## Retry strategy

One provider call per delivery; retries are driven by NATS redelivery rather
than an in-process loop, so a crash mid-retry loses nothing. `attempt_count` in
the database — not a local variable — is the source of truth.

```text
Attempt 1 ──fail──► nak(~1–2s)  ──► redeliver
Attempt 2 ──fail──► nak(~2–4s)  ──► redeliver
Attempt 3 ──fail──► status FAILED, ack, no further delivery
```

Backoff is exponential with full jitter (`backoffDelayMs`), capped at 60s. The
jitter prevents every replica from retrying a downstream outage in lockstep.

## Idempotency

Two independent guards:

1. **`processed_events`** — an append-only ledger keyed by `event_id`, written
   when an event reaches a terminal outcome. A redelivered event that is already
   in the ledger is acknowledged and dropped.
2. **`UNIQUE (event_id)` on `notifications`** — even if two consumer replicas
   process the same message concurrently, the database allows exactly one
   notification row.

Belt and braces on purpose: the ledger is fast and explicit, the unique index is
what actually holds under a race.

## Failure scenarios and expected behaviour

| Scenario | Expected |
| --- | --- |
| Notification Service offline during user creation | Creation succeeds; the event waits in JetStream; it is processed on restart. |
| Provider fails once | Attempt 1 FAILED, attempt 2 SUCCESS, status SENT, attempt history shows both. |
| Provider always fails | 3 attempts, status FAILED, `last_error` stored, message acknowledged (no infinite retry). |
| Same event delivered twice | Second delivery detected as a duplicate; one notification only. |
| Malformed event payload | Terminated immediately, logged, never retried. |
| Database down during processing | Message left unacknowledged; redelivered once the database recovers. |
| Duplicate email | `409 USER_ALREADY_EXISTS`; no event published. |
| Invalid or expired JWT | `401 UNAUTHORIZED`. |
