-- Notification Service schema. Owned exclusively by notification-service.
-- This database has no foreign key to `users` and no connection to user_db —
-- `user_id` is a value copied from the event, not a join key.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS notifications (
  id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       UUID          NOT NULL,
  user_id        UUID          NOT NULL,
  user_name      VARCHAR(120)  NOT NULL,
  recipient      VARCHAR(255)  NOT NULL,
  type           VARCHAR(32)   NOT NULL,
  status         VARCHAR(16)   NOT NULL DEFAULT 'PENDING',
  attempt_count  INTEGER       NOT NULL DEFAULT 0,
  last_error     TEXT,
  last_attempt_at TIMESTAMPTZ,
  correlation_id TEXT,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT notifications_status_check CHECK (status IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED')),
  CONSTRAINT notifications_type_check   CHECK (type IN ('WELCOME'))
);

-- The database, not application logic, is what ultimately guarantees that one
-- event produces at most one notification — even under concurrent redelivery.
CREATE UNIQUE INDEX IF NOT EXISTS notifications_event_id_key ON notifications (event_id);
CREATE INDEX IF NOT EXISTS notifications_user_id_idx    ON notifications (user_id);
CREATE INDEX IF NOT EXISTS notifications_status_idx     ON notifications (status);
CREATE INDEX IF NOT EXISTS notifications_created_at_idx ON notifications (created_at DESC);

-- One row per delivery attempt: this is what makes the retry behaviour visible
-- in the UI instead of being buried in logs.
CREATE TABLE IF NOT EXISTS notification_attempts (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID        NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  attempt_number  INTEGER     NOT NULL,
  status          VARCHAR(16) NOT NULL,
  error           TEXT,
  duration_ms     INTEGER,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT notification_attempts_status_check CHECK (status IN ('SUCCESS', 'FAILED')),
  CONSTRAINT notification_attempts_unique UNIQUE (notification_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS notification_attempts_notification_idx
  ON notification_attempts (notification_id, attempt_number);

-- Idempotency ledger. A row here means "this event reached a terminal outcome";
-- redeliveries of an already-recorded event are acknowledged and dropped.
CREATE TABLE IF NOT EXISTS processed_events (
  event_id     UUID        PRIMARY KEY,
  event_type   VARCHAR(64) NOT NULL,
  outcome      VARCHAR(16) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT processed_events_outcome_check CHECK (outcome IN ('SENT', 'FAILED', 'SKIPPED'))
);

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS notifications_set_updated_at ON notifications;
CREATE TRIGGER notifications_set_updated_at
  BEFORE UPDATE ON notifications
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
